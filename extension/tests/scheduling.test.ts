import assert from "node:assert/strict";
import test from "node:test";
import {
  HOUR_MS,
  DAY_MS,
  backoffMs,
  cooldownFromNow,
  countWithin,
  evaluateCaps,
  isCoolingDown,
  mergeCooldown,
  pruneTimestamps,
  randomDelayMs,
} from "../src/shared/scheduling.ts";

const NOW = Date.parse("2026-12-18T12:00:00Z");

test("randomDelayMs spans the configured window deterministically", () => {
  const pacing = { minDelayS: 30, maxDelayS: 120 };
  assert.equal(randomDelayMs(pacing, () => 0), 30_000);
  assert.equal(randomDelayMs(pacing, () => 0.5), 75_000);
  assert.equal(randomDelayMs(pacing, () => 1), 120_000);
});

test("randomDelayMs clamps a misbehaving rng and tolerates inverted bounds", () => {
  assert.equal(randomDelayMs({ minDelayS: 10, maxDelayS: 20 }, () => 7), 20_000);
  assert.equal(randomDelayMs({ minDelayS: 20, maxDelayS: 10 }, () => 0), 10_000);
  assert.equal(randomDelayMs({ minDelayS: 5, maxDelayS: 5 }, () => 0.3), 5_000);
});

test("randomDelayMs stays within bounds for many samples", () => {
  for (let index = 0; index <= 100; index += 1) {
    const value = randomDelayMs({ minDelayS: 30, maxDelayS: 120 }, () => index / 100);
    assert.ok(value >= 30_000 && value <= 120_000, `sample ${index} was ${value}`);
  }
});

test("evaluateCaps allows work below both caps", () => {
  assert.deepEqual(evaluateCaps([], NOW, { maxPerHour: 3, maxPerDay: 5 }), {
    allowed: true,
    reason: null,
    retryAtMs: null,
  });
});

test("evaluateCaps blocks at the hourly cap and says when a slot frees up", () => {
  const stamps = [NOW - 10 * 60_000, NOW - 5 * 60_000, NOW - 1 * 60_000];
  const decision = evaluateCaps(stamps, NOW, { maxPerHour: 3, maxPerDay: 10 });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "hourly_cap");
  assert.equal(decision.retryAtMs, NOW - 10 * 60_000 + HOUR_MS);
});

test("evaluateCaps blocks at the daily cap", () => {
  const stamps = [NOW - 2 * HOUR_MS, NOW - 3 * HOUR_MS, NOW - 4 * HOUR_MS];
  const decision = evaluateCaps(stamps, NOW, { maxPerHour: 100, maxPerDay: 3 });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "daily_cap");
  assert.equal(decision.retryAtMs, NOW - 4 * HOUR_MS + DAY_MS);
});

test("evaluateCaps ignores executions older than a day", () => {
  const stamps = [NOW - DAY_MS - 1000, NOW - DAY_MS - 5000];
  const decision = evaluateCaps(stamps, NOW, { maxPerHour: 1, maxPerDay: 1 });
  assert.equal(decision.allowed, true);
});

test("countWithin keeps the window half-open", () => {
  const stamps = [NOW - HOUR_MS, NOW - HOUR_MS + 1, NOW];
  assert.equal(countWithin(stamps, NOW, HOUR_MS).length, 2);
});

test("pruneTimestamps keeps only the last 24 hours", () => {
  const kept = pruneTimestamps([NOW - DAY_MS - 1, NOW - HOUR_MS, NOW], NOW);
  assert.deepEqual(kept, [NOW - HOUR_MS, NOW]);
});

test("cooldown helpers parse, compare and keep the later deadline", () => {
  const early = new Date(NOW + 60_000).toISOString();
  const late = new Date(NOW + 600_000).toISOString();
  assert.equal(isCoolingDown(early, NOW), true);
  assert.equal(isCoolingDown(late, NOW + 120_000), true);
  assert.equal(isCoolingDown(null, NOW), false);
  assert.equal(isCoolingDown("not-a-date", NOW), false);
  assert.equal(mergeCooldown(early, late), late);
  assert.equal(mergeCooldown(late, early), late);
  assert.equal(mergeCooldown(null, early), early);
  assert.equal(mergeCooldown(null, null), null);
  assert.equal(cooldownFromNow(NOW, 30 * 60_000), new Date(NOW + 1_800_000).toISOString());
});

test("backoffMs grows exponentially, stays jittered and is capped", () => {
  const noJitter = () => 1;
  assert.equal(backoffMs(0, 1000, 60_000, noJitter), 1000);
  assert.equal(backoffMs(1, 1000, 60_000, noJitter), 2000);
  assert.equal(backoffMs(2, 1000, 60_000, noJitter), 4000);
  assert.equal(backoffMs(10, 1000, 60_000, noJitter), 60_000);
  assert.equal(backoffMs(1, 1000, 60_000, () => 0), 1000);
});
