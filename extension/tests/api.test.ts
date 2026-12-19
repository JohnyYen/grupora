import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  AuthError,
  ExtensionApi,
  normalizeBaseUrl,
  parseHeartbeat,
  parseJob,
} from "../src/shared/api.ts";
import { jsonResponse, scriptedFetch } from "./helpers/fakes.ts";

const BASE = "http://localhost:8000/api";

function makeApi(
  steps: Parameters<typeof scriptedFetch>[0],
  options: { token?: string | null; sleeps?: number[]; maxAttempts?: number } = {},
): { api: ExtensionApi; calls: ReturnType<typeof scriptedFetch>["calls"]; sleeps: number[] } {
  const scripted = scriptedFetch(steps);
  const sleeps = options.sleeps ?? [];
  const api = new ExtensionApi({
    baseUrl: BASE,
    token: options.token === undefined ? "device-token" : options.token,
    fetchImpl: scripted.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    rng: () => 0.5,
    maxAttempts: options.maxAttempts,
  });
  return { api, calls: scripted.calls, sleeps };
}

test("normalizeBaseUrl trims slashes and falls back to the default", () => {
  assert.equal(normalizeBaseUrl("http://localhost:8000/api/"), "http://localhost:8000/api");
  assert.equal(normalizeBaseUrl("  https://example.test/api///  "), "https://example.test/api");
  assert.equal(normalizeBaseUrl(""), "http://localhost:8000/api");
  assert.equal(normalizeBaseUrl(null), "http://localhost:8000/api");
});

test("pair posts the one-time code without a bearer token and returns the device token", async () => {
  const { api, calls } = makeApi([jsonResponse({ device_token: "secret-token" })], {
    token: null,
  });
  assert.equal(await api.pair(" ABC123 ", "Chrome on Linux"), "secret-token");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, `${BASE}/extension/pair`);
  assert.equal(calls[0]?.init?.method, "POST");
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), {
    code: "ABC123",
    device_name: "Chrome on Linux",
  });
  const headers = calls[0]?.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, undefined);
});

test("pair rejects a response without a token", async () => {
  const { api } = makeApi([jsonResponse({ detail: "nope" })], { token: null });
  await assert.rejects(api.pair("code", "device"), /did not include a device token/);
});

test("heartbeat sends the device bearer token and parses snake_case caps", async () => {
  const { api, calls } = makeApi([
    jsonResponse({
      ok: true,
      caps: { max_per_hour: 4, max_per_day: 12, min_delay_s: 45, max_delay_s: 90 },
      cooldown_until: "2026-12-18T13:00:00Z",
    }),
  ]);
  const result = await api.heartbeat();
  assert.deepEqual(result.settings, {
    maxPerHour: 4,
    maxPerDay: 12,
    minDelayS: 45,
    maxDelayS: 90,
  });
  assert.equal(result.cooldownUntil, "2026-12-18T13:00:00Z");
  const headers = calls[0]?.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer device-token");
  assert.equal(calls[0]?.url, `${BASE}/extension/heartbeat`);
});

test("parseHeartbeat accepts flat and camelCase payloads", () => {
  const result = parseHeartbeat({
    enabled: false,
    maxPerHour: 2,
    max_per_day: "not-a-number",
    cooldownUntil: "2026-12-18T13:00:00Z",
  });
  assert.deepEqual(result.settings, { enabled: false, maxPerHour: 2 });
  assert.equal(result.cooldownUntil, "2026-12-18T13:00:00Z");
});

test("claim returns null on HTTP 204", async () => {
  const { api } = makeApi([new Response(null, { status: 204 })]);
  assert.equal(await api.claimJob(), null);
});

test("claim parses the job contract, including media as ids or objects", async () => {
  const { api, calls } = makeApi([
    jsonResponse({
      target_id: "target-1",
      group: { id: "g1", name: "Group one", url: "https://facebook.com/groups/1" },
      post: {
        text: "Hello group",
        media: [
          "media-id-1",
          { id: "media-id-2", file_name: "photo.png", mime_type: "image/png" },
          { nonsense: true },
        ],
      },
    }),
  ]);
  const job = await api.claimJob();
  assert.ok(job);
  assert.equal(job.targetId, "target-1");
  assert.equal(job.group.url, "https://facebook.com/groups/1");
  assert.equal(job.post.text, "Hello group");
  assert.deepEqual(job.post.media, [
    { id: "media-id-1", fileName: null, mimeType: null },
    { id: "media-id-2", fileName: "photo.png", mimeType: "image/png" },
  ]);
  assert.equal(calls[0]?.init?.method, "POST");
  assert.equal(calls[0]?.url, `${BASE}/extension/jobs/claim`);
});

test("parseJob tolerates missing text and an empty media list", () => {
  const job = parseJob({
    target_id: "t",
    group: { url: "https://facebook.com/groups/2" },
    post: {},
  });
  assert.ok(job);
  assert.equal(job.post.text, "");
  assert.deepEqual(job.post.media, []);
  assert.equal(parseJob({ group: {} }), null);
});

test("fetchMedia returns bytes and the response content type", async () => {
  const { api, calls } = makeApi([
    new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "image/png" },
    }),
  ]);
  const media = await api.fetchMedia("target/with space", "media-id");
  assert.deepEqual([...media.bytes], [1, 2, 3]);
  assert.equal(media.mimeType, "image/png");
  assert.equal(
    calls[0]?.url,
    `${BASE}/extension/jobs/target%2Fwith%20space/media/media-id`,
  );
});

test("report sends the outcome and optional reason", async () => {
  const { api, calls } = makeApi([
    new Response(null, { status: 200 }),
    new Response(null, { status: 200 }),
  ]);
  await api.report("target-1", { outcome: "published" });
  await api.report("target-1", { outcome: "requires_action", reason: "checkpoint" });
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), { outcome: "published" });
  assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
    outcome: "requires_action",
    reason: "checkpoint",
  });
  assert.equal(calls[0]?.url, `${BASE}/extension/jobs/target-1/report`);
});

test("transient 500s are retried with backoff", async () => {
  const { api, calls, sleeps } = makeApi([
    new Response("boom", { status: 500 }),
    new Response("still down", { status: 503 }),
    jsonResponse({ device_token: "token-after-retry" }),
  ], { token: null });
  assert.equal(await api.pair("code", "device"), "token-after-retry");
  assert.equal(calls.length, 3);
  assert.equal(sleeps.length, 2);
  assert.ok(sleeps[0]! > 0);
});

test("429 honors Retry-After", async () => {
  const { api, sleeps } = makeApi([
    new Response("slow down", { status: 429, headers: { "Retry-After": "3" } }),
    jsonResponse({ device_token: "token" }),
  ], { token: null });
  assert.equal(await api.pair("code", "device"), "token");
  assert.deepEqual(sleeps, [3_000]);
});

test("401 is an AuthError and is not retried", async () => {
  const { api, calls } = makeApi([new Response("no", { status: 401 })]);
  await assert.rejects(api.heartbeat(), (error: unknown) => error instanceof AuthError);
  assert.equal(calls.length, 1);
});

test("a non-retryable 400 is an ApiError and is not retried", async () => {
  const { api, calls } = makeApi([new Response("bad code", { status: 400 })], { token: null });
  await assert.rejects(
    api.pair("code", "device"),
    (error: unknown) => error instanceof ApiError && error.status === 400,
  );
  assert.equal(calls.length, 1);
});

test("network errors are retried and then surfaced", async () => {
  const { api, calls } = makeApi(
    [new TypeError("boom"), new TypeError("boom"), new TypeError("boom")],
    { token: null, maxAttempts: 3 },
  );
  await assert.rejects(api.pair("code", "device"), /Network error calling \/extension\/pair/);
  assert.equal(calls.length, 3);
});

test("calls without a token fail fast instead of hitting the network", async () => {
  const { api, calls } = makeApi([], { token: null });
  await assert.rejects(api.claimJob(), (error: unknown) => error instanceof AuthError);
  assert.equal(calls.length, 0);
});

test("403 is a policy answer, not a revoked device", async () => {
  const { api } = makeApi([new Response("disabled", { status: 403 })]);
  await assert.rejects(
    api.heartbeat(),
    (error: unknown) =>
      error instanceof ApiError && !(error instanceof AuthError) && error.status === 403,
  );
});

test("the default fetch is invoked with the global receiver, not the API instance", async () => {
  // Regression: `this.fetchImpl(...)` used to call fetch with the ExtensionApi
  // instance as `this`, which Chrome rejects with "Illegal invocation" in a
  // service worker and breaks pairing.
  const original = globalThis.fetch;
  let receiver: unknown = null;
  globalThis.fetch = function (this: unknown) {
    receiver = this;
    return Promise.resolve(jsonResponse({ ok: true }));
  } as typeof fetch;
  try {
    const api = new ExtensionApi({ baseUrl: BASE, token: "device-token", maxAttempts: 1 });
    await api.heartbeat();
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(receiver, globalThis);
});
