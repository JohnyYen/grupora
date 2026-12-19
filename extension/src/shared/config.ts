import { DEFAULT_API_BASE_URL, DEFAULT_SETTINGS, STORAGE_KEYS } from "./defaults.ts";
import type { KeyValueStore } from "./storage.ts";
import type {
  ConnectionState,
  ExtensionConfig,
  ExtensionSettings,
  JobResult,
  RuntimeState,
} from "./types.ts";

export function defaultConfig(): ExtensionConfig {
  return {
    apiBaseUrl: DEFAULT_API_BASE_URL,
    deviceToken: null,
    deviceName: null,
    pairedAt: null,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function defaultRuntime(): RuntimeState {
  return {
    activeJob: null,
    pendingReport: null,
    recentExecutions: [],
    nextClaimAt: null,
    lastHeartbeatAt: null,
    lastError: null,
    connection: "unpaired",
    cooldownUntil: null,
  };
}

function finiteNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : fallback;
}

function positiveInt(value: unknown, fallback: number): number {
  return Math.max(1, Math.floor(finiteNumber(value, fallback)));
}

function nonNegativeNumber(value: unknown, fallback: number): number {
  return Math.max(0, finiteNumber(value, fallback));
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1) return true;
  if (value === "false" || value === 0) return false;
  return fallback;
}

/** Defensive normalization: stored or server-provided values can be partial or stale. */
export function normalizeSettings(raw: unknown): ExtensionSettings {
  const source = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const minDelayS = nonNegativeNumber(source.minDelayS ?? source.min_delay_s, DEFAULT_SETTINGS.minDelayS);
  const maxDelayS = nonNegativeNumber(source.maxDelayS ?? source.max_delay_s, DEFAULT_SETTINGS.maxDelayS);
  return {
    enabled: booleanValue(source.enabled, DEFAULT_SETTINGS.enabled),
    maxPerHour: positiveInt(source.maxPerHour ?? source.max_per_hour, DEFAULT_SETTINGS.maxPerHour),
    maxPerDay: positiveInt(source.maxPerDay ?? source.max_per_day, DEFAULT_SETTINGS.maxPerDay),
    minDelayS: Math.min(minDelayS, maxDelayS),
    maxDelayS: Math.max(minDelayS, maxDelayS),
  };
}

export function normalizeConfig(raw: unknown): ExtensionConfig {
  const source = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const token = typeof source.deviceToken === "string" && source.deviceToken ? source.deviceToken : null;
  return {
    apiBaseUrl:
      typeof source.apiBaseUrl === "string" && source.apiBaseUrl.trim()
        ? source.apiBaseUrl.trim()
        : DEFAULT_API_BASE_URL,
    deviceToken: token,
    deviceName: typeof source.deviceName === "string" ? source.deviceName : null,
    pairedAt: typeof source.pairedAt === "string" ? source.pairedAt : null,
    settings: normalizeSettings(source.settings),
  };
}

const CONNECTION_STATES: readonly ConnectionState[] = [
  "unpaired",
  "connected",
  "cooldown",
  "revoked",
  "error",
];

const REPORT_OUTCOMES: readonly JobResult["outcome"][] = [
  "published",
  "failed",
  "requires_action",
  "timeout",
];

function normalizePendingReport(raw: unknown): RuntimeState["pendingReport"] {
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  const result = (
    typeof source.result === "object" && source.result !== null ? source.result : {}
  ) as Record<string, unknown>;
  const outcome = REPORT_OUTCOMES.find((value) => value === result.outcome);
  if (typeof source.targetId !== "string" || !outcome) return null;
  return {
    targetId: source.targetId,
    result: {
      outcome,
      ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
    },
  };
}

export function normalizeRuntime(raw: unknown): RuntimeState {
  const source = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const active = source.activeJob as Record<string, unknown> | null | undefined;
  const connection = CONNECTION_STATES.includes(source.connection as ConnectionState)
    ? (source.connection as ConnectionState)
    : "unpaired";
  return {
    activeJob:
      active && typeof active.targetId === "string" && typeof active.startedAt === "number"
        ? { targetId: active.targetId, startedAt: active.startedAt }
        : null,
    pendingReport: normalizePendingReport(source.pendingReport),
    recentExecutions: Array.isArray(source.recentExecutions)
      ? source.recentExecutions.filter((value): value is number => typeof value === "number")
      : [],
    nextClaimAt: typeof source.nextClaimAt === "number" ? source.nextClaimAt : null,
    lastHeartbeatAt: typeof source.lastHeartbeatAt === "number" ? source.lastHeartbeatAt : null,
    lastError: typeof source.lastError === "string" ? source.lastError : null,
    connection,
    cooldownUntil: typeof source.cooldownUntil === "string" ? source.cooldownUntil : null,
  };
}

export async function loadConfig(store: KeyValueStore): Promise<ExtensionConfig> {
  return normalizeConfig(await store.get(STORAGE_KEYS.config));
}

export async function saveConfig(store: KeyValueStore, config: ExtensionConfig): Promise<void> {
  await store.set(STORAGE_KEYS.config, config);
}

export async function loadRuntime(store: KeyValueStore): Promise<RuntimeState> {
  return normalizeRuntime(await store.get(STORAGE_KEYS.runtime));
}

export async function saveRuntime(store: KeyValueStore, runtime: RuntimeState): Promise<void> {
  await store.set(STORAGE_KEYS.runtime, runtime);
}
