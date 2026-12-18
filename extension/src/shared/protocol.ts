import type { Job, JobResult, MediaPayload } from "./types.ts";

/** Messages sent by the popup/options UI to the service worker. */
export type UiRequest =
  | { type: "pair"; code: string; apiBaseUrl: string; deviceName: string }
  | { type: "disconnect" }
  | { type: "getStatus" }
  | { type: "setApiBaseUrl"; apiBaseUrl: string }
  | { type: "checkNow" };

export interface PairResponse {
  ok: boolean;
  error?: string;
}

/** Messages exchanged between the service worker and the content script. */
export type ContentRequest =
  | { type: "ping" }
  | {
      type: "executeJob";
      job: Job;
      media: MediaPayload[];
      timeoutMs: number;
    };

export interface PingResponse {
  ready: true;
}

export type ExecuteJobResponse = JobResult;

export function isUiRequest(value: unknown): value is UiRequest {
  if (typeof value !== "object" || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return (
    type === "pair" ||
    type === "disconnect" ||
    type === "getStatus" ||
    type === "setApiBaseUrl" ||
    type === "checkNow"
  );
}
