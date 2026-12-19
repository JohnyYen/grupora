import type { ExtensionSettings } from "./types.ts";

/**
 * The API origin is fixed when the extension is built (GRUPORA_API_URL), never
 * typed by the end user: a paired device token can only ever talk to the server
 * that issued it. The `typeof` guard keeps unit tests (plain Node, no bundler)
 * working when the build-time constant is not defined.
 */
declare const __GRUPORA_API_BASE_URL__: string | undefined;

export const DEFAULT_API_BASE_URL =
  (typeof __GRUPORA_API_BASE_URL__ === "string" ? __GRUPORA_API_BASE_URL__ : "") ||
  "http://localhost:8000/api";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  // Opt-in: the backend starts disabled and the owner must enable it in Settings.
  enabled: false,
  maxPerHour: 10,
  maxPerDay: 50,
  minDelayS: 30,
  maxDelayS: 120,
};

/** Heartbeat cadence: the backend considers the extension online for 60 s after one. */
export const HEARTBEAT_INTERVAL_MS = 30_000;
export const CLAIM_INTERVAL_MS = 30_000;
/** Per-job ceiling; deliberately shorter than the 15-minute claim lease. */
export const JOB_TIMEOUT_MS = 180_000;
/** Queue pause after a checkpoint, warning, timeout or interrupted job (backend default). */
export const COOLDOWN_MS = 15 * 60_000;
export const LEASE_MS = 15 * 60_000;
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
export const MAX_MEDIA_TOTAL_BYTES = 25 * 1024 * 1024;

export const STORAGE_KEYS = {
  config: "grupora.config",
  runtime: "grupora.runtime",
} as const;

export const ALARMS = {
  heartbeat: "grupora.heartbeat",
  claim: "grupora.claim",
} as const;
