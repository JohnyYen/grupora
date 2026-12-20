import { ExtensionApi } from "../shared/api.ts";
import { bytesToBase64 } from "../shared/base64.ts";
import { loadConfig, loadRuntime, saveConfig, saveRuntime } from "../shared/config.ts";
import {
  ALARMS,
  CLAIM_INTERVAL_MS,
  DEFAULT_API_BASE_URL,
  HEARTBEAT_INTERVAL_MS,
  JOB_TIMEOUT_MS,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_TOTAL_BYTES,
} from "../shared/defaults.ts";
import { isUiRequest, type UiRequest } from "../shared/protocol.ts";
import { chromeLocalStore } from "../shared/storage.ts";
import type { ConnectionState, MediaPayload } from "../shared/types.ts";
import { BackgroundController, JobFailure } from "./controller.ts";
import { runJobInTab } from "./tab-runner.ts";

const store = chromeLocalStore();

function log(message: string, data?: unknown): void {
  console.debug("[grupora]", message, data ?? "");
}

const controller = new BackgroundController({
  createApi: (baseUrl, token) => new ExtensionApi({ baseUrl, token }),
  loadConfig: () => loadConfig(store),
  saveConfig: (config) => saveConfig(store, config),
  loadRuntime: () => loadRuntime(store),
  saveRuntime: (runtime) => saveRuntime(store, runtime),
  loadMedia: async (job) => {
    const config = await loadConfig(store);
    if (!config.deviceToken) throw new Error("Extension is not paired");
    const api = new ExtensionApi({
      baseUrl: DEFAULT_API_BASE_URL,
      token: config.deviceToken,
    });
    const payloads: MediaPayload[] = [];
    let total = 0;
    for (const ref of job.post.media) {
      const { bytes, mimeType } = await api.fetchMedia(job.targetId, ref.id);
      if (bytes.byteLength > MAX_MEDIA_BYTES) throw new JobFailure(`media_too_large:${ref.id}`);
      total += bytes.byteLength;
      if (total > MAX_MEDIA_TOTAL_BYTES) throw new JobFailure("media_total_too_large");
      payloads.push({
        fileName: ref.fileName ?? `media-${ref.id}`,
        mimeType: ref.mimeType ?? mimeType,
        base64: bytesToBase64(bytes),
      });
    }
    return payloads;
  },
  executeJob: (job, media) =>
    runJobInTab(
      {
        tabs: {
          create: (props) => chrome.tabs.create(props),
          get: (tabId) => chrome.tabs.get(tabId),
          remove: (tabId) => chrome.tabs.remove(tabId),
          sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message),
        },
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        setTimer: (handler, ms) => {
          const id = setTimeout(handler, ms);
          return () => clearTimeout(id);
        },
        timeoutMs: JOB_TIMEOUT_MS,
        log,
      },
      job,
      media,
    ),
  now: () => Date.now(),
  rng: Math.random,
  log,
});

const BADGE_TEXT: Record<ConnectionState, string> = {
  unpaired: "",
  connected: "●",
  cooldown: "●",
  revoked: "!",
  error: "!",
};

const BADGE_COLOR: Record<ConnectionState, string> = {
  unpaired: "#6b7280",
  connected: "#1a7f37",
  cooldown: "#9a6700",
  revoked: "#c62828",
  error: "#c62828",
};

/** Mirrors the connection state on the toolbar icon; never blocks the claim loop. */
async function refreshActionBadge(): Promise<void> {
  try {
    const status = await controller.status();
    await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR[status.connection] });
    await chrome.action.setBadgeText({ text: BADGE_TEXT[status.connection] });
  } catch (error) {
    log("badge update failed", { error: error instanceof Error ? error.message : String(error) });
  }
}

async function handleUiRequest(request: UiRequest): Promise<unknown> {
  switch (request.type) {
    case "pair": {
      const result = await controller.pair(request.code, request.deviceName);
      void refreshActionBadge();
      return result;
    }
    case "disconnect":
      await controller.disconnect();
      void refreshActionBadge();
      return { ok: true };
    case "getStatus":
      return controller.status();
    case "checkNow":
      await controller.heartbeat();
      await controller.tick();
      void refreshActionBadge();
      return controller.status();
  }
}

chrome.runtime.onMessage.addListener(
  (message: unknown, _sender, sendResponse: (response?: unknown) => void) => {
    if (!isUiRequest(message)) return false;
    handleUiRequest(message)
      .then(sendResponse)
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
      );
    return true;
  },
);

function ensureAlarms(): void {
  chrome.alarms.create(ALARMS.heartbeat, {
    periodInMinutes: HEARTBEAT_INTERVAL_MS / 60_000,
  });
  chrome.alarms.create(ALARMS.claim, {
    periodInMinutes: CLAIM_INTERVAL_MS / 60_000,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarms();
  void controller.heartbeat().then(refreshActionBadge);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  void controller.heartbeat().then(refreshActionBadge);
  void controller.tick().then(refreshActionBadge);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARMS.heartbeat) void controller.heartbeat().then(refreshActionBadge);
  if (alarm.name === ALARMS.claim) void controller.tick().then(refreshActionBadge);
});

ensureAlarms();
void refreshActionBadge();
