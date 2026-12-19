import { DEFAULT_API_BASE_URL } from "./defaults.ts";
import type { ExtensionSettings, Job, JobResult, MediaRef } from "./types.ts";

export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** 401: the device token was invalid or revoked. The loop must stop. */
export class AuthError extends ApiError {
  constructor(message: string, status: number) {
    super(message, status);
    this.name = "AuthError";
  }
}

export interface HeartbeatResult {
  settings: Partial<ExtensionSettings>;
  cooldownUntil: string | null;
}

export interface MediaBytes {
  bytes: Uint8Array;
  mimeType: string;
}

export interface ApiClientOptions {
  baseUrl: string;
  token?: string | null;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  rng?: () => number;
  maxAttempts?: number;
}

export function normalizeBaseUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim() || DEFAULT_API_BASE_URL;
  return trimmed.replace(/\/+$/, "");
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Ids may arrive as UUID strings or as numbers depending on the backend field. */
function asId(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function parseMediaRef(raw: unknown): MediaRef | null {
  if (typeof raw === "string" && raw) return { id: raw, fileName: null, mimeType: null };
  const record = asRecord(raw);
  const id = asId(record.id) ?? asId(record.media_id);
  if (!id) return null;
  return {
    id,
    fileName: asString(record.file_name) ?? asString(record.filename) ?? asString(record.name),
    mimeType: asString(record.mime_type) ?? asString(record.content_type),
  };
}

/** Normalizes the claim payload from the backend contract into the internal Job shape. */
export function parseJob(raw: unknown): Job | null {
  const record = asRecord(raw);
  const targetId = asId(record.target_id) ?? asId(record.targetId);
  if (!targetId) return null;
  const group = asRecord(record.group);
  const post = asRecord(record.post);
  const mediaRaw = Array.isArray(post.media) ? post.media : [];
  const media = mediaRaw
    .map(parseMediaRef)
    .filter((item): item is MediaRef => item !== null);
  return {
    targetId,
    group: {
      id: asString(group.id) ?? "",
      name: asString(group.name) ?? "",
      url: asString(group.url) ?? "",
    },
    post: {
      text: typeof post.text === "string" ? post.text : "",
      media,
    },
  };
}

export function parseHeartbeat(raw: unknown): HeartbeatResult {
  const record = asRecord(raw);
  const nested = {
    ...asRecord(record.settings),
    ...asRecord(record.caps),
  };
  const pick = (key: string): unknown => record[key] ?? nested[key];
  const settings: Partial<ExtensionSettings> = {};
  if (pick("enabled") !== undefined) settings.enabled = Boolean(pick("enabled"));
  const numeric: Array<[keyof ExtensionSettings, string[]]> = [
    ["maxPerHour", ["max_per_hour", "maxPerHour"]],
    ["maxPerDay", ["max_per_day", "maxPerDay"]],
    ["minDelayS", ["min_delay_s", "minDelayS"]],
    ["maxDelayS", ["max_delay_s", "maxDelayS"]],
  ];
  for (const [key, aliases] of numeric) {
    for (const alias of aliases) {
      const value = pick(alias);
      if (typeof value === "number" && Number.isFinite(value)) {
        (settings as Record<string, unknown>)[key] = value;
        break;
      }
    }
  }
  return {
    settings,
    cooldownUntil: asString(pick("cooldown_until")) ?? asString(pick("cooldownUntil")),
  };
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const REQUEST_TIMEOUT_MS = 30_000;

export class ExtensionApi {
  private readonly options: ApiClientOptions;

  constructor(options: ApiClientOptions) {
    this.options = options;
  }

  get baseUrl(): string {
    return normalizeBaseUrl(this.options.baseUrl);
  }

  private get fetchImpl(): typeof fetch {
    // fetch must run with the worker/page global as its receiver: calling it as
    // a method of this instance throws "Illegal invocation" in a service worker.
    return this.options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async sleep(ms: number): Promise<void> {
    if (this.options.sleep) return this.options.sleep(ms);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private backoff(attempt: number): number {
    const rng = this.options.rng ?? Math.random;
    const exponential = Math.min(30_000, 1_000 * 2 ** attempt);
    return Math.round(exponential * (0.5 + rng() * 0.5));
  }

  private async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.auth !== false) {
      if (!this.options.token) throw new AuthError("Extension is not paired", 401);
      headers.Authorization = `Bearer ${this.options.token}`;
    }
    const maxAttempts = Math.max(1, this.options.maxAttempts ?? 3);

    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: options.method ?? "GET",
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          // A hung request must never outlive the claim lease.
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        if (attempt + 1 >= maxAttempts) {
          throw new ApiError(
            `Network error calling ${path}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        await this.sleep(this.backoff(attempt));
        continue;
      }

      if (response.ok) return response;

      // Only 401 means the device token is invalid or revoked. A 403 is a
      // policy answer (e.g. the owner disabled extension publishing), which
      // must not be presented as a revoked device.
      if (response.status === 401) {
        throw new AuthError(
          `Extension device is not authorized (HTTP ${response.status})`,
          response.status,
        );
      }

      if (RETRYABLE_STATUS.has(response.status) && attempt + 1 < maxAttempts) {
        const retryAfter = Number(response.headers.get("Retry-After"));
        const wait =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(60_000, retryAfter * 1000)
            : this.backoff(attempt);
        await this.sleep(wait);
        continue;
      }

      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new ApiError(
        `HTTP ${response.status} calling ${path}${detail ? `: ${detail}` : ""}`,
        response.status,
      );
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ApiError("Backend returned a non-JSON response");
    }
  }

  /** POST /extension/pair - exchanges a one-time code for a device token. */
  async pair(code: string, deviceName: string): Promise<string> {
    const response = await this.request("/extension/pair", {
      method: "POST",
      auth: false,
      body: { code: code.trim(), device_name: deviceName },
    });
    const payload = asRecord(await this.readJson(response));
    const token = asString(payload.device_token) ?? asString(payload.token);
    if (!token) throw new ApiError("Pairing response did not include a device token");
    return token;
  }

  /** POST /extension/heartbeat - presence plus effective caps. */
  async heartbeat(): Promise<HeartbeatResult> {
    const response = await this.request("/extension/heartbeat", { method: "POST" });
    return parseHeartbeat(await this.readJson(response));
  }

  /** POST /extension/jobs/claim - one job or null (HTTP 204) when the queue is empty. */
  async claimJob(): Promise<Job | null> {
    const response = await this.request("/extension/jobs/claim", { method: "POST" });
    if (response.status === 204) return null;
    const job = parseJob(await this.readJson(response));
    if (!job) throw new ApiError("Claim response did not contain a valid job");
    return job;
  }

  /** GET /extension/jobs/{target_id}/media/{media_id} - raw media bytes. */
  async fetchMedia(targetId: string, mediaId: string): Promise<MediaBytes> {
    const response = await this.request(
      `/extension/jobs/${encodeURIComponent(targetId)}/media/${encodeURIComponent(mediaId)}`,
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      bytes,
      mimeType: response.headers.get("Content-Type") ?? "application/octet-stream",
    };
  }

  /** POST /extension/jobs/{target_id}/report - published / failed / requires_action / timeout. */
  async report(targetId: string, result: JobResult): Promise<void> {
    const body: Record<string, unknown> = { outcome: result.outcome };
    if (result.reason) body.reason = result.reason;
    await this.request(`/extension/jobs/${encodeURIComponent(targetId)}/report`, {
      method: "POST",
      body,
    });
  }
}
