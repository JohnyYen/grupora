/** Domain types shared by the service worker, content script and popup. */

/**
 * What the content flow observed. `timeout` means submit may already have
 * happened: the backend maps it to UNKNOWN and never retries it automatically.
 */
export type ReportOutcome = "published" | "failed" | "requires_action" | "timeout";

export interface MediaRef {
  /** Positional index of the media item in the approved snapshot. */
  id: string;
  fileName: string | null;
  mimeType: string | null;
}

export interface JobGroup {
  id: string;
  name: string;
  url: string;
}

export interface JobPost {
  text: string;
  media: MediaRef[];
}

export interface Job {
  targetId: string;
  group: JobGroup;
  post: JobPost;
}

/** One media file transferred from the service worker to the content script. */
export interface MediaPayload {
  fileName: string;
  mimeType: string;
  /** Base64 of the raw bytes; chrome message passing is JSON, not binary. */
  base64: string;
}

export interface JobResult {
  outcome: ReportOutcome;
  reason?: string;
}

export interface ExtensionSettings {
  enabled: boolean;
  maxPerHour: number;
  maxPerDay: number;
  minDelayS: number;
  maxDelayS: number;
}

export type ConnectionState =
  | "unpaired"
  | "connected"
  | "cooldown"
  | "revoked"
  | "error";

export interface ActiveJob {
  targetId: string;
  startedAt: number;
}

export interface RuntimeState {
  activeJob: ActiveJob | null;
  /**
   * A finished job whose report was not acknowledged yet. It is retried before
   * any new claim: re-claiming the same target would publish it twice.
   */
  pendingReport?: { targetId: string; result: JobResult } | null;
  /** Timestamps (epoch ms) of claimed jobs, used for the local per-hour/per-day caps. */
  recentExecutions: number[];
  /** Epoch ms before which the claim loop must not ask for more work. */
  nextClaimAt: number | null;
  lastHeartbeatAt: number | null;
  lastError: string | null;
  connection: ConnectionState;
  /** ISO timestamp of the effective cooldown (local guardrail or server setting). */
  cooldownUntil: string | null;
}

export interface ExtensionConfig {
  apiBaseUrl: string;
  deviceToken: string | null;
  deviceName: string | null;
  pairedAt: string | null;
  settings: ExtensionSettings;
}

export interface StatusSnapshot {
  paired: boolean;
  deviceName: string | null;
  apiBaseUrl: string;
  connection: ConnectionState;
  lastHeartbeatAt: number | null;
  lastError: string | null;
  cooldownUntil: string | null;
  settings: ExtensionSettings;
  usage: {
    lastHour: number;
    lastDay: number;
    nextClaimAt: number | null;
  };
  activeTargetId: string | null;
}
