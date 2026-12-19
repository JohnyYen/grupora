import assert from "node:assert/strict";
import test from "node:test";
import {
  BackgroundController,
  JobFailure,
  type ExtensionApiLike,
} from "../src/background/controller.ts";
import { AuthError, type HeartbeatResult } from "../src/shared/api.ts";
import {
  defaultConfig,
  defaultRuntime,
  loadConfig,
  loadRuntime,
  saveConfig,
  saveRuntime,
} from "../src/shared/config.ts";
import { COOLDOWN_MS, LEASE_MS } from "../src/shared/defaults.ts";
import { MemoryStore } from "../src/shared/storage.ts";
import type {
  ExtensionSettings,
  Job,
  JobResult,
  MediaPayload,
  RuntimeState,
} from "../src/shared/types.ts";
import { FakeClock } from "./helpers/clock.ts";

class FakeApi implements ExtensionApiLike {
  jobs: Array<Job | null> = [];
  claims = 0;
  heartbeats = 0;
  reported: Array<{ targetId: string; result: JobResult }> = [];
  heartbeatResult: HeartbeatResult = { settings: {}, cooldownUntil: null };
  heartbeatError: Error | null = null;
  claimError: Error | null = null;
  reportError: Error | null = null;
  pairToken = "paired-token";
  pairError: Error | null = null;
  pairCalls: Array<{ code: string; deviceName: string }> = [];

  async pair(code: string, deviceName: string): Promise<string> {
    this.pairCalls.push({ code, deviceName });
    if (this.pairError) throw this.pairError;
    return this.pairToken;
  }

  async heartbeat(): Promise<HeartbeatResult> {
    this.heartbeats += 1;
    if (this.heartbeatError) throw this.heartbeatError;
    return this.heartbeatResult;
  }

  async claimJob(): Promise<Job | null> {
    this.claims += 1;
    if (this.claimError) throw this.claimError;
    return this.jobs.shift() ?? null;
  }

  async report(targetId: string, result: JobResult): Promise<void> {
    if (this.reportError) throw this.reportError;
    this.reported.push({ targetId, result });
  }
}

function makeJob(id = "target-1"): Job {
  return {
    targetId: id,
    group: { id: "g1", name: "Group", url: "https://facebook.com/groups/1" },
    post: { text: "hello", media: [] },
  };
}

interface HarnessOptions {
  paired?: boolean;
  settings?: Partial<ExtensionSettings>;
  runtime?: Partial<RuntimeState>;
  executeJob?: (job: Job, media: MediaPayload[]) => Promise<JobResult>;
  loadMedia?: (job: Job) => Promise<MediaPayload[]>;
  clock?: FakeClock;
}

async function createHarness(options: HarnessOptions = {}) {
  const clock = options.clock ?? new FakeClock();
  const api = new FakeApi();
  const store = new MemoryStore();
  const paired = options.paired !== false;
  await saveConfig(store, {
    ...defaultConfig(),
    ...(paired
      ? {
          apiBaseUrl: "http://api.test/api",
          deviceToken: "token-1",
          deviceName: "test device",
        }
      : {}),
    settings: { ...defaultConfig().settings, enabled: true, ...options.settings },
  });
  await saveRuntime(store, {
    ...defaultRuntime(),
    ...(paired ? { connection: "connected" } : {}),
    ...options.runtime,
  });

  const executed: Job[] = [];
  const controller = new BackgroundController({
    createApi: () => api,
    loadConfig: () => loadConfig(store),
    saveConfig: (config) => saveConfig(store, config),
    loadRuntime: () => loadRuntime(store),
    saveRuntime: (runtime) => saveRuntime(store, runtime),
    loadMedia: options.loadMedia ?? (async () => []),
    executeJob: async (job, media) => {
      executed.push(job);
      return options.executeJob ? options.executeJob(job, media) : { outcome: "published" };
    },
    now: clock.now,
    rng: () => 0.5,
    log: () => {},
  });

  return { api, clock, store, controller, executed };
}

test("does not claim anything while unpaired", async () => {
  const { api, controller } = await createHarness({ paired: false });
  await controller.tick();
  assert.equal(api.claims, 0);
});

test("claims one job, executes it, reports published and sets a paced delay", async () => {
  const { api, clock, controller, executed, store } = await createHarness();
  api.jobs.push(makeJob());
  const now = clock.now();

  await controller.tick();

  assert.equal(api.claims, 1);
  assert.equal(executed.length, 1);
  assert.deepEqual(api.reported, [
    { targetId: "target-1", result: { outcome: "published" } },
  ]);
  const runtime = await loadRuntime(store);
  assert.equal(runtime.activeJob, null);
  assert.equal(runtime.nextClaimAt, now + 75_000); // 0.5 across the 30-120 s window
  assert.deepEqual(runtime.recentExecutions, [now]);
});

test("a claim that returns no work leaves the loop idle", async () => {
  const { api, controller } = await createHarness();
  await controller.tick();
  assert.equal(api.claims, 1);
  assert.equal(api.reported.length, 0);
});

test("requires_action sets a cooldown and pauses further claims", async () => {
  const { api, clock, controller, store } = await createHarness({
    executeJob: async () => ({ outcome: "requires_action", reason: "checkpoint" }),
  });
  api.jobs.push(makeJob());
  await controller.tick();

  const runtime = await loadRuntime(store);
  assert.equal(runtime.connection, "cooldown");
  assert.equal(runtime.nextClaimAt, null);
  assert.equal(Date.parse(runtime.cooldownUntil ?? ""), clock.now() + COOLDOWN_MS);

  clock.advance(1_000);
  await controller.tick();
  assert.equal(api.claims, 1, "the queue must stay paused during the cooldown");
});

test("caps block new claims and schedule a retry", async () => {
  const clock = new FakeClock();
  const now = clock.now();
  const { api, controller, store } = await createHarness({
    clock,
    settings: { maxPerHour: 1, maxPerDay: 10 },
    runtime: { recentExecutions: [now - 1_000] },
  });
  api.jobs.push(makeJob());

  await controller.tick();

  assert.equal(api.claims, 0);
  const runtime = await loadRuntime(store);
  assert.equal(runtime.nextClaimAt, now - 1_000 + 60 * 60_000);
});

test("heartbeat merges server caps and cooldown into local state", async () => {
  const { api, clock, controller, store } = await createHarness();
  const until = new Date(clock.now() + 10 * 60_000).toISOString();
  api.heartbeatResult = {
    settings: { maxPerHour: 3, maxPerDay: 7, minDelayS: 10, maxDelayS: 20 },
    cooldownUntil: until,
  };

  await controller.heartbeat();

  const config = await loadConfig(store);
  assert.deepEqual(config.settings, {
    enabled: true,
    maxPerHour: 3,
    maxPerDay: 7,
    minDelayS: 10,
    maxDelayS: 20,
  });
  const runtime = await loadRuntime(store);
  assert.equal(runtime.connection, "cooldown");
  assert.equal(runtime.cooldownUntil, until);
  assert.equal(runtime.lastHeartbeatAt, clock.now());
});

test("a revoked device stops the loop", async () => {
  const { api, controller, store } = await createHarness();
  api.heartbeatError = new AuthError("revoked", 401);
  await controller.heartbeat();
  assert.equal((await loadRuntime(store)).connection, "revoked");

  await controller.tick();
  assert.equal(api.claims, 0);
});

test("an execution exception is reported as requires_action, never retried silently", async () => {
  const { api, controller } = await createHarness({
    executeJob: async () => {
      throw new Error("tab exploded");
    },
  });
  api.jobs.push(makeJob());
  await controller.tick();

  assert.equal(api.reported[0]?.result.outcome, "requires_action");
  assert.match(api.reported[0]?.result.reason ?? "", /execution_error: tab exploded/);
});

test("deterministic job errors are reported as failed", async () => {
  const { api, controller } = await createHarness({
    executeJob: async () => {
      throw new JobFailure("media_too_large:123");
    },
  });
  api.jobs.push(makeJob());
  await controller.tick();

  assert.deepEqual(api.reported[0]?.result, {
    outcome: "failed",
    reason: "media_too_large:123",
  });
});

test("pair exchanges the code, stores the token and normalizes the API URL", async () => {
  const { api, controller, store } = await createHarness({ paired: false });
  const result = await controller.pair(" CODE-1 ", "http://api.test/api///", "Chrome on Linux");

  assert.deepEqual(result, { ok: true });
  const config = await loadConfig(store);
  assert.equal(config.deviceToken, "paired-token");
  assert.equal(config.apiBaseUrl, "http://api.test/api");
  assert.equal(config.deviceName, "Chrome on Linux");
  assert.deepEqual(api.pairCalls, [{ code: "CODE-1", deviceName: "Chrome on Linux" }]);
  assert.equal(api.heartbeats, 1, "pairing refreshes the caps right away");
});

test("pair surfaces backend errors without storing a token", async () => {
  const { api, controller, store } = await createHarness({ paired: false });
  api.pairError = new Error("invalid or expired code");
  const result = await controller.pair("bad", "http://api.test/api", "device");
  assert.deepEqual(result, { ok: false, error: "invalid or expired code" });
  assert.equal((await loadConfig(store)).deviceToken, null);
});

test("a stale active job is reported as requires_action instead of retried", async () => {
  const clock = new FakeClock();
  const { api, controller, store } = await createHarness({
    clock,
    runtime: {
      activeJob: { targetId: "stuck-target", startedAt: clock.now() - LEASE_MS - 1_000 },
    },
  });

  await controller.tick();

  assert.equal(api.claims, 0);
  assert.deepEqual(api.reported, [
    {
      targetId: "stuck-target",
      result: { outcome: "requires_action", reason: "extension_interrupted" },
    },
  ]);
  const runtime = await loadRuntime(store);
  assert.equal(runtime.activeJob, null);
  assert.equal(runtime.connection, "cooldown");
  assert.ok(Date.parse(runtime.cooldownUntil ?? "") > clock.now());
});

test("a fresh active job blocks a second claim", async () => {
  const clock = new FakeClock();
  const { api, controller } = await createHarness({
    clock,
    runtime: { activeJob: { targetId: "running", startedAt: clock.now() - 1_000 } },
  });
  api.jobs.push(makeJob());
  await controller.tick();
  assert.equal(api.claims, 0);
});

test("never runs two jobs at once", async () => {
  let release: () => void = () => {};
  const gated = await createHarness({
    executeJob: async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { outcome: "published" };
    },
  });
  gated.api.jobs.push(makeJob("first"), makeJob("second"));

  const firstRun = gated.controller.tick();
  await new Promise((resolve) => setImmediate(resolve));
  await gated.controller.tick(); // must observe the active job and do nothing
  release();
  await firstRun;

  assert.equal(gated.api.claims, 1);
  assert.equal(gated.api.reported.length, 1);
});

test("a failed report is retried before any new claim (no duplicate execution)", async () => {
  const clock = new FakeClock();
  const executed: string[] = [];
  const { api, controller, store } = await createHarness({
    clock,
    executeJob: async (job) => {
      executed.push(job.targetId);
      return { outcome: "published" };
    },
  });
  api.jobs.push(makeJob("t1"));
  api.reportError = new Error("network down");

  await controller.tick(); // executes once, the report fails
  let runtime = await loadRuntime(store);
  assert.deepEqual(executed, ["t1"]);
  assert.equal(runtime.pendingReport?.targetId, "t1");
  assert.notEqual(runtime.activeJob, null);

  await controller.tick(); // retries the report, must not claim again
  assert.equal(api.claims, 1);
  assert.deepEqual(executed, ["t1"]);

  api.reportError = null;
  await controller.tick(); // acknowledged: state clears, nothing else to claim
  runtime = await loadRuntime(store);
  assert.equal(runtime.pendingReport, null);
  assert.equal(runtime.activeJob, null);
  assert.deepEqual(executed, ["t1"]);
});

test("changing the API origin clears the device token", async () => {
  const { controller, store } = await createHarness();
  await controller.setApiBaseUrl("http://other.test/api");
  const config = await loadConfig(store);
  assert.equal(config.deviceToken, null);
  assert.equal(config.apiBaseUrl, "http://other.test/api");
});

test("a same-origin URL change keeps the device token", async () => {
  const { controller, store } = await createHarness();
  await controller.setApiBaseUrl("http://api.test/other-path");
  const config = await loadConfig(store);
  assert.equal(config.deviceToken, "token-1");
});
