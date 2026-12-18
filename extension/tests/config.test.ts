import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultConfig,
  defaultRuntime,
  loadConfig,
  loadRuntime,
  normalizeConfig,
  normalizeRuntime,
  normalizeSettings,
  saveConfig,
  saveRuntime,
} from "../src/shared/config.ts";
import { STORAGE_KEYS } from "../src/shared/defaults.ts";
import { MemoryStore, chromeLocalStore } from "../src/shared/storage.ts";
import { FakeStorageArea } from "./helpers/fakes.ts";

test("chromeLocalStore round-trips through a chrome.storage.local stub", async () => {
  const area = new FakeStorageArea();
  const store = chromeLocalStore(area);
  assert.equal(await store.get("missing"), undefined);
  await store.set("key", { a: 1 });
  assert.deepEqual(await store.get("key"), { a: 1 });
  await store.remove("key");
  assert.equal(await store.get("key"), undefined);
});

test("MemoryStore isolates stored values from later mutation", async () => {
  const store = new MemoryStore();
  const value = { nested: [1] };
  await store.set("k", value);
  value.nested.push(2);
  assert.deepEqual(await store.get("k"), { nested: [1] });
});

test("config and runtime default when storage is empty", async () => {
  const store = new MemoryStore();
  assert.deepEqual(await loadConfig(store), defaultConfig());
  assert.deepEqual(await loadRuntime(store), defaultRuntime());
});

test("config round-trips through storage", async () => {
  const store = new MemoryStore();
  const config = { ...defaultConfig(), deviceToken: "token", apiBaseUrl: "http://x/api" };
  await saveConfig(store, config);
  assert.deepEqual(await loadConfig(store), config);
});

test("normalizeConfig repairs partial or hostile stored values", () => {
  const config = normalizeConfig({
    apiBaseUrl: "  ",
    deviceToken: "",
    deviceName: 42,
    settings: { maxPerHour: 0, minDelayS: 90, maxDelayS: 10 },
  });
  assert.equal(config.apiBaseUrl, "http://localhost:8000/api");
  assert.equal(config.deviceToken, null);
  assert.equal(config.deviceName, null);
  assert.equal(config.settings.maxPerHour, 1);
  assert.equal(config.settings.minDelayS, 10);
  assert.equal(config.settings.maxDelayS, 90);
});

test("normalizeSettings accepts snake_case and clamps numbers", () => {
  const settings = normalizeSettings({
    enabled: "yes",
    max_per_hour: "4",
    max_per_day: 0,
    min_delay_s: -5,
    max_delay_s: 30,
  });
  assert.equal(settings.enabled, true);
  assert.equal(settings.maxPerHour, 4);
  assert.equal(settings.maxPerDay, 1);
  assert.equal(settings.minDelayS, 0);
  assert.equal(settings.maxDelayS, 30);
});

test("normalizeRuntime drops malformed fields but keeps valid ones", () => {
  const runtime = normalizeRuntime({
    activeJob: { targetId: "t1", startedAt: 5 },
    recentExecutions: [1, "2", 3],
    nextClaimAt: 10,
    lastHeartbeatAt: "soon",
    lastError: "boom",
    connection: "cooldown",
    cooldownUntil: "2026-12-18T13:00:00Z",
  });
  assert.deepEqual(runtime.activeJob, { targetId: "t1", startedAt: 5 });
  assert.deepEqual(runtime.recentExecutions, [1, 3]);
  assert.equal(runtime.nextClaimAt, 10);
  assert.equal(runtime.lastHeartbeatAt, null);
  assert.equal(runtime.lastError, "boom");
  assert.equal(runtime.connection, "cooldown");
  assert.equal(runtime.cooldownUntil, "2026-12-18T13:00:00Z");
});

test("runtime round-trips under the documented storage key", async () => {
  const store = new MemoryStore();
  const runtime = { ...defaultRuntime(), connection: "cooldown" as const };
  await saveRuntime(store, runtime);
  assert.deepEqual(await loadRuntime(store), runtime);
  assert.ok(STORAGE_KEYS.runtime in store.snapshot());
});
