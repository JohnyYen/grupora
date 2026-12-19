import {
  ApiError,
  AuthError,
  normalizeBaseUrl,
  type HeartbeatResult,
} from "../shared/api.ts";
import { COOLDOWN_MS, LEASE_MS } from "../shared/defaults.ts";
import { normalizeSettings } from "../shared/config.ts";
import {
  DAY_MS,
  HOUR_MS,
  cooldownFromNow,
  countWithin,
  evaluateCaps,
  isCoolingDown,
  mergeCooldown,
  pruneTimestamps,
  randomDelayMs,
} from "../shared/scheduling.ts";
import type {
  ExtensionConfig,
  Job,
  JobResult,
  MediaPayload,
  RuntimeState,
  StatusSnapshot,
} from "../shared/types.ts";

/**
 * Service-worker orchestration: pairing, heartbeat, the claim loop, job
 * sequencing and result reporting. All browser capabilities are injected so the
 * loop can be unit-tested with a fake API, memory storage and a fake clock.
 */

/** A deterministic job error that should be reported as `failed`, not `requires_action`. */
export class JobFailure extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "JobFailure";
    this.reason = reason;
  }
}

export interface PairResult {
  ok: boolean;
  error?: string;
}

/** The subset of ExtensionApi the controller needs; tests provide a fake. */
export interface ExtensionApiLike {
  pair(code: string, deviceName: string): Promise<string>;
  heartbeat(): Promise<HeartbeatResult>;
  claimJob(): Promise<Job | null>;
  report(targetId: string, result: JobResult): Promise<void>;
}

export interface ControllerDeps {
  createApi(baseUrl: string, token: string | null): ExtensionApiLike;
  loadConfig(): Promise<ExtensionConfig>;
  saveConfig(config: ExtensionConfig): Promise<void>;
  loadRuntime(): Promise<RuntimeState>;
  saveRuntime(runtime: RuntimeState): Promise<void>;
  loadMedia(job: Job): Promise<MediaPayload[]>;
  executeJob(job: Job, media: MediaPayload[]): Promise<JobResult>;
  now(): number;
  rng(): number;
  log(message: string, data?: unknown): void;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function originOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

/** Errors that retrying can never fix: the pending report must be dropped. */
function isPermanentReportError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  const status = error.status;
  if (status === null) return false;
  return status >= 400 && status < 500 && status !== 429;
}

export class BackgroundController {
  private readonly deps: ControllerDeps;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(deps: ControllerDeps) {
    this.deps = deps;
  }

  /** Serializes state mutations; the long-running job execution stays outside the lock. */
  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async pair(code: string, apiBaseUrl: string, deviceName: string): Promise<PairResult> {
    return this.serialize(async () => {
      const trimmedCode = code.trim();
      if (!trimmedCode) return { ok: false, error: "Pairing code is required" };
      const baseUrl = normalizeBaseUrl(apiBaseUrl);
      const name = deviceName.trim() || "Chrome extension";
      try {
        const token = await this.deps.createApi(baseUrl, null).pair(trimmedCode, name);
        const config = await this.deps.loadConfig();
        await this.deps.saveConfig({
          ...config,
          apiBaseUrl: baseUrl,
          deviceToken: token,
          deviceName: name,
          pairedAt: new Date(this.deps.now()).toISOString(),
        });
        const runtime = await this.deps.loadRuntime();
        await this.deps.saveRuntime({
          ...runtime,
          activeJob: null,
          pendingReport: null,
          connection: "connected",
          lastError: null,
          nextClaimAt: null,
        });
        await this.heartbeatLocked();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    });
  }

  async disconnect(): Promise<void> {
    return this.serialize(async () => {
      const config = await this.deps.loadConfig();
      await this.deps.saveConfig({
        ...config,
        deviceToken: null,
        deviceName: null,
        pairedAt: null,
      });
      const runtime = await this.deps.loadRuntime();
      await this.deps.saveRuntime({
        ...runtime,
        activeJob: null,
        pendingReport: null,
        connection: "unpaired",
        lastError: null,
        nextClaimAt: null,
      });
    });
  }

  async setApiBaseUrl(apiBaseUrl: string): Promise<void> {
    return this.serialize(async () => {
      const config = await this.deps.loadConfig();
      const next = normalizeBaseUrl(apiBaseUrl);
      if (next === config.apiBaseUrl) return;
      // The device token is bound to the server that issued it: never send it
      // to a different origin.
      const sameOrigin = originOf(next) === originOf(config.apiBaseUrl);
      await this.deps.saveConfig({
        ...config,
        apiBaseUrl: next,
        deviceToken: sameOrigin ? config.deviceToken : null,
        deviceName: sameOrigin ? config.deviceName : null,
        pairedAt: sameOrigin ? config.pairedAt : null,
      });
      if (!sameOrigin) {
        const runtime = await this.deps.loadRuntime();
        // The active claim and its pending report belong to the old origin.
        await this.deps.saveRuntime({
          ...runtime,
          activeJob: null,
          pendingReport: null,
          connection: "unpaired",
          lastError: null,
          nextClaimAt: null,
        });
      }
    });
  }

  async status(): Promise<StatusSnapshot> {
    return this.serialize(async () => {
      const config = await this.deps.loadConfig();
      const runtime = await this.deps.loadRuntime();
      const now = this.deps.now();
      let connection = runtime.connection;
      if (!config.deviceToken) connection = "unpaired";
      else if (connection === "unpaired") connection = "connected";
      if (connection !== "revoked" && isCoolingDown(runtime.cooldownUntil, now)) {
        connection = "cooldown";
      }
      return {
        paired: Boolean(config.deviceToken),
        deviceName: config.deviceName,
        apiBaseUrl: config.apiBaseUrl,
        connection,
        lastHeartbeatAt: runtime.lastHeartbeatAt,
        lastError: runtime.lastError,
        cooldownUntil: runtime.cooldownUntil,
        settings: config.settings,
        usage: {
          lastHour: countWithin(runtime.recentExecutions, now, HOUR_MS).length,
          lastDay: countWithin(runtime.recentExecutions, now, DAY_MS).length,
          nextClaimAt: runtime.nextClaimAt,
        },
        activeTargetId: runtime.activeJob?.targetId ?? null,
      };
    });
  }

  async heartbeat(): Promise<void> {
    return this.serialize(() => this.heartbeatLocked());
  }

  private async heartbeatLocked(): Promise<void> {
    const config = await this.deps.loadConfig();
    if (!config.deviceToken) {
      const runtime = await this.deps.loadRuntime();
      await this.deps.saveRuntime({ ...runtime, connection: "unpaired" });
      return;
    }
    const runtime = await this.deps.loadRuntime();
    const now = this.deps.now();
    try {
      const result = await this.deps
        .createApi(config.apiBaseUrl, config.deviceToken)
        .heartbeat();
      const settings = normalizeSettings({ ...config.settings, ...result.settings });
      const cooldownUntil = mergeCooldown(runtime.cooldownUntil, result.cooldownUntil);
      await this.deps.saveConfig({ ...config, settings });
      await this.deps.saveRuntime({
        ...runtime,
        lastHeartbeatAt: now,
        cooldownUntil,
        connection: isCoolingDown(cooldownUntil, now) ? "cooldown" : "connected",
        lastError: null,
      });
      this.deps.log("heartbeat ok", { settings, cooldownUntil });
    } catch (error) {
      const connection = error instanceof AuthError ? "revoked" : "error";
      await this.deps.saveRuntime({
        ...runtime,
        connection,
        lastError: errorMessage(error),
      });
      this.deps.log("heartbeat failed", { error: errorMessage(error) });
    }
  }

  /** One claim-loop iteration: claim at most one job, run it, report it. */
  async tick(): Promise<void> {
    const claimed = await this.serialize(() => this.claimNext());
    if (!claimed) return;
    const { job, config, startedAt } = claimed;

    let result: JobResult;
    try {
      const media = await this.deps.loadMedia(job);
      result = await this.deps.executeJob(job, media);
    } catch (error) {
      result =
        error instanceof JobFailure
          ? { outcome: "failed", reason: error.reason }
          : { outcome: "requires_action", reason: `execution_error: ${errorMessage(error)}` };
    }

    await this.serialize(() => this.completeJob(job, config, result, startedAt));
  }

  private async claimNext(): Promise<{
    job: Job;
    config: ExtensionConfig;
    startedAt: number;
  } | null> {
    const config = await this.deps.loadConfig();
    let runtime = await this.deps.loadRuntime();
    const now = this.deps.now();

    if (!config.deviceToken) {
      if (runtime.connection !== "unpaired") {
        await this.deps.saveRuntime({ ...runtime, connection: "unpaired" });
      }
      return null;
    }
    if (runtime.connection === "revoked") return null;

    // A pending report blocks new claims: the target it refers to was already
    // executed, and claiming again would re-deliver and re-publish it.
    if (runtime.pendingReport) {
      const pending = runtime.pendingReport;
      try {
        await this.deps
          .createApi(config.apiBaseUrl, config.deviceToken)
          .report(pending.targetId, pending.result);
        await this.deps.saveRuntime({
          ...runtime,
          pendingReport: null,
          activeJob: null,
          lastError: null,
        });
        runtime = await this.deps.loadRuntime();
      } catch (error) {
        const unauthorized = error instanceof AuthError;
        const permanent = !unauthorized && isPermanentReportError(error);
        await this.deps.saveRuntime({
          ...runtime,
          pendingReport: unauthorized || permanent ? null : pending,
          activeJob: unauthorized || permanent ? null : runtime.activeJob,
          connection: unauthorized ? "revoked" : runtime.connection,
          lastError: errorMessage(error),
        });
        this.deps.log("pending report retry failed", {
          error: errorMessage(error),
          permanent,
        });
        return null;
      }
    }

    if (runtime.activeJob) {
      // A previous worker died mid-job. The job may already be published, so it is
      // never retried automatically; the report below is best-effort once the
      // lease has expired (the server usually swept it to UNKNOWN already).
      if (now - runtime.activeJob.startedAt >= LEASE_MS) {
        const targetId = runtime.activeJob.targetId;
        await this.deps.saveRuntime({
          ...runtime,
          activeJob: null,
          connection: "cooldown",
          cooldownUntil: mergeCooldown(
            runtime.cooldownUntil,
            cooldownFromNow(now, COOLDOWN_MS),
          ),
          lastError: `interrupted job ${targetId}`,
        });
        try {
          await this.deps.createApi(config.apiBaseUrl, config.deviceToken).report(targetId, {
            outcome: "requires_action",
            reason: "extension_interrupted",
          });
        } catch (error) {
          this.deps.log("interrupted report failed", { error: errorMessage(error) });
        }
      }
      return null;
    }

    if (runtime.nextClaimAt !== null && now < runtime.nextClaimAt) return null;

    if (isCoolingDown(runtime.cooldownUntil, now)) {
      if (runtime.connection !== "cooldown") {
        await this.deps.saveRuntime({ ...runtime, connection: "cooldown" });
      }
      return null;
    }

    if (!config.settings.enabled) return null;

    const caps = evaluateCaps(runtime.recentExecutions, now, config.settings);
    if (!caps.allowed) {
      await this.deps.saveRuntime({ ...runtime, nextClaimAt: caps.retryAtMs });
      this.deps.log("caps reached", { reason: caps.reason, retryAtMs: caps.retryAtMs });
      return null;
    }

    let job: Job | null;
    try {
      job = await this.deps.createApi(config.apiBaseUrl, config.deviceToken).claimJob();
    } catch (error) {
      const connection = error instanceof AuthError ? "revoked" : "error";
      await this.deps.saveRuntime({
        ...runtime,
        connection,
        lastError: errorMessage(error),
      });
      this.deps.log("claim failed", { error: errorMessage(error) });
      return null;
    }

    if (!job) {
      if (runtime.connection !== "connected") {
        await this.deps.saveRuntime({ ...runtime, connection: "connected", lastError: null });
      }
      return null;
    }

    await this.deps.saveRuntime({
      ...runtime,
      activeJob: { targetId: job.targetId, startedAt: now },
      recentExecutions: pruneTimestamps([...runtime.recentExecutions, now], now),
      connection: "connected",
      lastError: null,
    });
    this.deps.log("claimed job", { targetId: job.targetId, group: job.group.name });
    return { job, config, startedAt: now };
  }

  private async completeJob(
    job: Job,
    claimedConfig: ExtensionConfig,
    result: JobResult,
    startedAt: number,
  ): Promise<void> {
    const config = await this.deps.loadConfig();
    const runtime = await this.deps.loadRuntime();
    const now = this.deps.now();
    // A superseded job (interrupted, re-claimed, re-paired, lost) must never
    // report: its outcome could be applied to a different attempt of the same
    // target. The claim identity is target + claim time.
    if (
      runtime.activeJob?.targetId !== job.targetId ||
      runtime.activeJob.startedAt !== startedAt
    ) {
      this.deps.log("job report skipped: superseded", { targetId: job.targetId });
      return;
    }
    // Report to the origin that issued the claim: a URL change mid-job must
    // never send this token to a different server.
    const token = claimedConfig.deviceToken;

    let reportError: string | null = null;
    let reportUnauthorized = false;
    if (token) {
      try {
        await this.deps
          .createApi(claimedConfig.apiBaseUrl, token)
          .report(job.targetId, result);
      } catch (error) {
        reportError = errorMessage(error);
        reportUnauthorized = error instanceof AuthError;
      }
    } else {
      reportError = "device token was removed while the job was running";
      reportUnauthorized = true;
    }

    if (reportError !== null && !reportUnauthorized) {
      // Keep the active job and retry the report before any new claim: the post
      // may already exist, and a fresh claim would deliver the same target again.
      await this.deps.saveRuntime({
        ...runtime,
        pendingReport: { targetId: job.targetId, result },
        lastError: reportError,
        nextClaimAt: now + randomDelayMs(config.settings, this.deps.rng),
      });
      this.deps.log("job report pending retry", { targetId: job.targetId, error: reportError });
      return;
    }

    const requiresAction = result.outcome === "requires_action";
    await this.deps.saveRuntime({
      ...runtime,
      activeJob: null,
      pendingReport: null,
      connection: reportUnauthorized ? "revoked" : requiresAction ? "cooldown" : "connected",
      cooldownUntil: requiresAction
        ? mergeCooldown(runtime.cooldownUntil, cooldownFromNow(now, COOLDOWN_MS))
        : runtime.cooldownUntil,
      nextClaimAt: requiresAction
        ? null
        : now + randomDelayMs(config.settings, this.deps.rng),
      lastError: reportError,
    });
    this.deps.log("job finished", {
      targetId: job.targetId,
      outcome: result.outcome,
      reason: result.reason ?? null,
      reportError,
    });
  }
}
