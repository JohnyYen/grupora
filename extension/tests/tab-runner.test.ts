import assert from "node:assert/strict";
import test from "node:test";
import {
  runJobInTab,
  type TabInfo,
  type TabRunnerDeps,
  type TabsLike,
} from "../src/background/tab-runner.ts";
import type { Job, MediaPayload } from "../src/shared/types.ts";
import { FakeClock } from "./helpers/clock.ts";
import { ManualTimers } from "./helpers/fakes.ts";

const GROUP_URL = "https://www.facebook.com/groups/123/";

function makeJob(): Job {
  return {
    targetId: "target-1",
    group: { id: "g1", name: "Group", url: GROUP_URL },
    post: { text: "hello", media: [] },
  };
}

const MEDIA: MediaPayload[] = [
  { fileName: "photo.png", mimeType: "image/png", base64: "aGVsbG8=" },
];

class FakeTabs implements TabsLike {
  created: Array<{ url: string; active: boolean }> = [];
  removed: number[] = [];
  sent: unknown[] = [];
  tab: TabInfo = { id: 7, url: GROUP_URL, status: "complete" };
  ping: unknown = { ready: true };
  jobResponse: unknown = { outcome: "published" };
  jobPromise: Promise<unknown> | null = null;
  createError: Error | null = null;
  getError: Error | null = null;

  async create(props: { url: string; active: boolean }): Promise<TabInfo> {
    this.created.push(props);
    if (this.createError) throw this.createError;
    return { id: 7 };
  }

  async get(): Promise<TabInfo> {
    if (this.getError) throw this.getError;
    return this.tab;
  }

  async remove(tabId: number): Promise<void> {
    this.removed.push(tabId);
  }

  async sendMessage(_tabId: number, message: unknown): Promise<unknown> {
    const type = (message as { type?: string }).type;
    if (type === "ping") {
      if (this.ping instanceof Error) throw this.ping;
      return this.ping;
    }
    this.sent.push(message);
    return this.jobPromise ?? this.jobResponse;
  }
}

function makeDeps(overrides: Partial<TabRunnerDeps> = {}): {
  deps: TabRunnerDeps;
  tabs: FakeTabs;
  clock: FakeClock;
  timers: ManualTimers;
} {
  const tabs = new FakeTabs();
  const clock = new FakeClock();
  const timers = new ManualTimers();
  const deps: TabRunnerDeps = {
    tabs,
    now: clock.now,
    sleep: clock.sleep,
    setTimer: timers.setTimer,
    timeoutMs: 10_000,
    ...overrides,
  };
  return { deps, tabs, clock, timers };
}

test("opens the group tab, pings, sends the job and closes the tab", async () => {
  const { deps, tabs } = makeDeps();
  const result = await runJobInTab(deps, makeJob(), MEDIA);

  assert.deepEqual(result, { outcome: "published" });
  assert.deepEqual(tabs.created, [{ url: GROUP_URL, active: false }]);
  assert.equal(tabs.sent.length, 1);
  const message = tabs.sent[0] as Record<string, unknown>;
  assert.equal(message.type, "executeJob");
  assert.deepEqual(message.media, MEDIA);
  assert.deepEqual(tabs.removed, [7]);
});

test("stops on a Facebook login redirect and closes the tab", async () => {
  const { deps, tabs } = makeDeps();
  tabs.tab = { id: 7, url: "https://www.facebook.com/login/?next=x", status: "complete" };
  const result = await runJobInTab(deps, makeJob(), []);
  assert.deepEqual(result, { outcome: "requires_action", reason: "facebook_login_required" });
  assert.deepEqual(tabs.removed, [7]);
});

test("stops on a checkpoint URL", async () => {
  const { deps, tabs } = makeDeps();
  tabs.tab = {
    id: 7,
    url: "https://www.facebook.com/checkpoint/123/",
    status: "complete",
  };
  const result = await runJobInTab(deps, makeJob(), []);
  assert.equal(result.outcome, "requires_action");
  assert.match(result.reason ?? "", /checkpoint/i);
});

test("waits for the content script and reports when it never appears", async () => {
  const { deps, tabs, clock } = makeDeps();
  tabs.ping = new Error("Receiving end does not exist");
  const start = clock.now();
  const result = await runJobInTab(deps, makeJob(), []);
  assert.deepEqual(result, { outcome: "requires_action", reason: "content_script_not_ready" });
  assert.ok(clock.now() - start >= 10_000);
  assert.deepEqual(tabs.removed, [7]);
});

test("reports tab_closed when the tab disappears during readiness", async () => {
  const { deps, tabs } = makeDeps();
  tabs.getError = new Error("No tab with id 7");
  const result = await runJobInTab(deps, makeJob(), []);
  assert.deepEqual(result, { outcome: "requires_action", reason: "tab_closed" });
});

test("times out into requires_action when the content script never answers", async () => {
  const { deps, tabs, timers } = makeDeps();
  tabs.jobPromise = new Promise(() => {});
  const run = runJobInTab(deps, makeJob(), []);
  await new Promise((resolve) => setImmediate(resolve));
  timers.fireAll();
  const result = await run;
  assert.deepEqual(result, { outcome: "requires_action", reason: "job_timeout" });
  assert.deepEqual(tabs.removed, [7]);
});

test("normalizes an invalid content response", async () => {
  const { deps, tabs } = makeDeps();
  tabs.jobResponse = { nope: true };
  const result = await runJobInTab(deps, makeJob(), []);
  assert.deepEqual(result, { outcome: "requires_action", reason: "content_invalid_response" });
});

test("a failure to open the tab is a failed job", async () => {
  const { deps, tabs } = makeDeps();
  tabs.createError = new Error("no");
  const result = await runJobInTab(deps, makeJob(), []);
  assert.deepEqual(result, { outcome: "failed", reason: "tab_open_failed" });
  assert.equal(tabs.removed.length, 0);
});
