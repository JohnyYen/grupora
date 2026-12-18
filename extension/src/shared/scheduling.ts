/** Pure pacing, cap and cooldown arithmetic. No chrome APIs, no timers. */

export interface PacingConfig {
  minDelayS: number;
  maxDelayS: number;
}

export interface Caps {
  maxPerHour: number;
  maxPerDay: number;
}

export type CapReason = "hourly_cap" | "daily_cap";

export interface CapDecision {
  allowed: boolean;
  reason: CapReason | null;
  /** Epoch ms when a slot frees up, when blocked. */
  retryAtMs: number | null;
}

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Randomized delay between groups, inclusive of both bounds. */
export function randomDelayMs(
  pacing: PacingConfig,
  rng: () => number = Math.random,
): number {
  const minMs = Math.max(0, pacing.minDelayS) * 1000;
  const maxMs = Math.max(0, pacing.maxDelayS) * 1000;
  const low = Math.min(minMs, maxMs);
  const high = Math.max(minMs, maxMs);
  if (high === low) return low;
  const sample = clamp(rng(), 0, 1);
  return Math.round(low + sample * (high - low));
}

export function countWithin(
  timestamps: readonly number[],
  now: number,
  windowMs: number,
): number[] {
  return timestamps.filter((at) => at <= now && now - at < windowMs);
}

/** Drops timestamps that no longer matter for the daily cap. */
export function pruneTimestamps(timestamps: readonly number[], now: number): number[] {
  return timestamps.filter((at) => at <= now && now - at < DAY_MS);
}

/**
 * Local mirror of the server-side caps. The server remains authoritative; this
 * only stops the extension from hammering the claim endpoint once it is spent.
 */
export function evaluateCaps(
  timestamps: readonly number[],
  now: number,
  caps: Caps,
): CapDecision {
  const lastDay = countWithin(timestamps, now, DAY_MS);
  const lastHour = countWithin(timestamps, now, HOUR_MS);

  if (lastDay.length >= caps.maxPerDay) {
    const oldestInDay = Math.min(...lastDay);
    return { allowed: false, reason: "daily_cap", retryAtMs: oldestInDay + DAY_MS };
  }
  if (lastHour.length >= caps.maxPerHour) {
    const oldestInHour = Math.min(...lastHour);
    return { allowed: false, reason: "hourly_cap", retryAtMs: oldestInHour + HOUR_MS };
  }
  return { allowed: true, reason: null, retryAtMs: null };
}

export function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isCoolingDown(
  cooldownUntil: string | null | undefined,
  now: number,
): boolean {
  const until = parseTimestamp(cooldownUntil);
  return until !== null && until > now;
}

export function cooldownFromNow(now: number, durationMs: number): string {
  return new Date(now + durationMs).toISOString();
}

/** Keeps the later of two ISO cooldown values. */
export function mergeCooldown(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  const left = parseTimestamp(a);
  const right = parseTimestamp(b);
  if (left === null) return right === null ? null : new Date(right).toISOString();
  if (right === null) return new Date(left).toISOString();
  return new Date(Math.max(left, right)).toISOString();
}

/** Exponential backoff with jitter for transient API/network errors. */
export function backoffMs(
  attempt: number,
  baseMs = 2_000,
  maxMs = 60_000,
  rng: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const exponential = Math.min(maxMs, baseMs * 2 ** safeAttempt);
  const jitter = 0.5 + clamp(rng(), 0, 1) * 0.5;
  return Math.round(exponential * jitter);
}
