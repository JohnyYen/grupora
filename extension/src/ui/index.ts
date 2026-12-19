import type { PairResponse, UiRequest } from "../shared/protocol.ts";
import type { StatusSnapshot } from "../shared/types.ts";

/** Popup/options glue: reads the form, talks to the service worker, renders status. */

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const pairingCodeInput = byId<HTMLInputElement>("pairing-code");
const deviceNameInput = byId<HTMLInputElement>("device-name");
const pairButton = byId<HTMLButtonElement>("pair");
const disconnectButton = byId<HTMLButtonElement>("disconnect");
const checkNowButton = byId<HTMLButtonElement>("check-now");
const feedback = byId<HTMLParagraphElement>("pairing-feedback");
const badge = byId<HTMLSpanElement>("connection-badge");
const deviceNameValue = byId<HTMLElement>("device-name-value");
const lastHeartbeat = byId<HTMLElement>("last-heartbeat");
const cooldownUntil = byId<HTMLElement>("cooldown-until");
const capsUsage = byId<HTMLElement>("caps-usage");
const nextClaim = byId<HTMLElement>("next-claim");
const activeJob = byId<HTMLElement>("active-job");
const lastError = byId<HTMLElement>("last-error");

let prefilled = false;
let refreshing = false;

function send<T>(message: UiRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

function formatTimestamp(value: number | string | null): string {
  if (value === null) return "-";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function renderStatus(status: StatusSnapshot): void {
  const labels: Record<StatusSnapshot["connection"], string> = {
    unpaired: "Unpaired",
    connected: "Connected",
    cooldown: "Cooldown",
    revoked: "Revoked",
    error: "Error",
  };
  badge.textContent = labels[status.connection];
  badge.className = `badge badge-${status.connection}`;

  deviceNameValue.textContent = status.deviceName ?? "-";
  lastHeartbeat.textContent = formatTimestamp(status.lastHeartbeatAt);
  cooldownUntil.textContent = formatTimestamp(status.cooldownUntil);
  capsUsage.textContent = `${status.usage.lastHour}/${status.settings.maxPerHour} this hour · ${status.usage.lastDay}/${status.settings.maxPerDay} today`;
  nextClaim.textContent = formatTimestamp(status.usage.nextClaimAt);
  activeJob.textContent = status.activeTargetId ?? "-";
  lastError.textContent = status.lastError ?? "-";

  if (!prefilled) {
    prefilled = true;
    if (status.deviceName) deviceNameInput.value = status.deviceName;
  }
}

async function refresh(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const status = await send<StatusSnapshot>({ type: "getStatus" });
    if (status && typeof status === "object" && "connection" in status) {
      renderStatus(status);
    }
  } catch {
    badge.textContent = "Worker offline";
    badge.className = "badge badge-error";
  } finally {
    refreshing = false;
  }
}

function showFeedback(message: string, kind: "ok" | "error" | null): void {
  feedback.textContent = message;
  feedback.className = kind ? `feedback ${kind}` : "feedback";
}

pairButton.addEventListener("click", async () => {
  pairButton.disabled = true;
  showFeedback("Pairing…", null);
  try {
    const result = await send<PairResponse>({
      type: "pair",
      code: pairingCodeInput.value,
      deviceName: deviceNameInput.value,
    });
    if (result?.ok) {
      pairingCodeInput.value = "";
      showFeedback("Paired. The extension is now waiting for jobs.", "ok");
    } else {
      showFeedback(result?.error ?? "Pairing failed", "error");
    }
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : String(error), "error");
  } finally {
    pairButton.disabled = false;
    await refresh();
  }
});

disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  try {
    await send({ type: "disconnect" });
    showFeedback("Disconnected. The device token was removed from this browser.", "ok");
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : String(error), "error");
  } finally {
    disconnectButton.disabled = false;
    await refresh();
  }
});

checkNowButton.addEventListener("click", async () => {
  checkNowButton.disabled = true;
  try {
    await send({ type: "checkNow" });
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : String(error), "error");
  } finally {
    checkNowButton.disabled = false;
    await refresh();
  }
});

void refresh();
setInterval(() => {
  void refresh();
}, 2_000);
