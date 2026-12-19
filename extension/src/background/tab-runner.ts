import type { Job, JobResult, MediaPayload, ReportOutcome } from "../shared/types.ts";

/**
 * Opens the group in a tab, hands the job to the content script and closes the
 * tab. Chrome is injected so the sequencing can be tested with a fake browser.
 */

export interface TabInfo {
  id?: number;
  url?: string;
  status?: string;
}

export interface TabsLike {
  create(props: { url: string; active: boolean }): Promise<TabInfo>;
  get(tabId: number): Promise<TabInfo>;
  remove(tabId: number): Promise<void>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

export interface TabRunnerDeps {
  tabs: TabsLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Schedules a callback; returns its cancel function. */
  setTimer(handler: () => void, ms: number): () => void;
  timeoutMs: number;
  pollMs?: number;
  log?(message: string, data?: unknown): void;
}

const TIMEOUT = Symbol("timeout");
const VALID_OUTCOMES: readonly ReportOutcome[] = [
  "published",
  "failed",
  "requires_action",
  "timeout",
];

export function isLoginUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("facebook.com")) return false;
    return parsed.pathname.startsWith("/login") || parsed.pathname === "/";
  } catch {
    return false;
  }
}

function normalizeResult(raw: unknown): JobResult {
  if (typeof raw !== "object" || raw === null) {
    return { outcome: "requires_action", reason: "content_no_response" };
  }
  const record = raw as Record<string, unknown>;
  const outcome = record.outcome;
  if (typeof outcome !== "string" || !VALID_OUTCOMES.includes(outcome as ReportOutcome)) {
    return { outcome: "requires_action", reason: "content_invalid_response" };
  }
  return {
    outcome: outcome as ReportOutcome,
    ...(typeof record.reason === "string" && record.reason ? { reason: record.reason } : {}),
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  setTimer: (handler: () => void, ms: number) => () => void,
): Promise<T | typeof TIMEOUT> {
  return new Promise((resolve) => {
    const cancel = setTimer(() => resolve(TIMEOUT), timeoutMs);
    promise.then(
      (value) => {
        cancel();
        resolve(value);
      },
      () => {
        cancel();
        resolve(TIMEOUT);
      },
    );
  });
}

export async function runJobInTab(
  deps: TabRunnerDeps,
  job: Job,
  media: MediaPayload[],
): Promise<JobResult> {
  const pollMs = deps.pollMs ?? 500;
  let tab: TabInfo;
  try {
    tab = await deps.tabs.create({ url: job.group.url, active: false });
  } catch {
    return { outcome: "failed", reason: "tab_open_failed" };
  }
  const tabId = tab.id;
  if (tabId === undefined) return { outcome: "failed", reason: "tab_open_failed" };

  try {
    const deadline = deps.now() + deps.timeoutMs;
    let ready = false;
    while (deps.now() < deadline) {
      let current: TabInfo | null = null;
      try {
        current = await deps.tabs.get(tabId);
      } catch {
        return { outcome: "requires_action", reason: "tab_closed" };
      }
      const url = current.url ?? "";
      if (url && isLoginUrl(url)) {
        return { outcome: "requires_action", reason: "facebook_login_required" };
      }
      if (url.includes("/checkpoint") || url.includes("/suspended")) {
        return { outcome: "requires_action", reason: "facebook_checkpoint" };
      }
      if (current.status === "complete" && url.includes("facebook.com")) {
        try {
          const pong = (await deps.tabs.sendMessage(tabId, { type: "ping" })) as
            | { ready?: boolean }
            | undefined;
          if (pong?.ready) {
            ready = true;
            break;
          }
        } catch {
          // Content script not injected yet; keep polling.
        }
      }
      await deps.sleep(pollMs);
    }
    if (!ready) {
      return { outcome: "requires_action", reason: "content_script_not_ready" };
    }

    deps.log?.("tab-runner: sending job", { targetId: job.targetId, tabId });
    const raw = await withTimeout(
      deps.tabs.sendMessage(tabId, {
        type: "executeJob",
        job,
        media,
        timeoutMs: deps.timeoutMs,
      }),
      deps.timeoutMs + 15_000,
      deps.setTimer,
    );
    if (raw === TIMEOUT) {
      return { outcome: "timeout", reason: "job_timeout" };
    }
    return normalizeResult(raw);
  } finally {
    try {
      await deps.tabs.remove(tabId);
    } catch {
      // The tab may already be gone.
    }
  }
}
