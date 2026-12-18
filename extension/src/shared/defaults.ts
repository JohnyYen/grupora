import type { ExtensionSettings } from "./types.ts";

export const DEFAULT_API_BASE_URL = "http://localhost:8000/api";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  maxPerHour: 10,
  maxPerDay: 30,
  minDelayS: 30,
  maxDelayS: 120,
};

/** Presence window from the spec: the backend considers the extension online for 60 s after a heartbeat. */
export const HEARTBEAT_INTERVAL_MS = 30_000;
export const PRESENCE_WINDOW_MS = 60_000;
export const CLAIM_INTERVAL_MS = 30_000;
/** Per-job ceiling; deliberately shorter than the 15-minute claim lease. */
export const JOB_TIMEOUT_MS = 180_000;
/** How long the queue pauses after a checkpoint, warning, timeout or interrupted job. */
export const COOLDOWN_MS = 30 * 60_000;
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
