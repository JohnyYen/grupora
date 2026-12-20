import type { PairResponse, UiRequest } from "../shared/protocol.ts";
import type { ConnectionState, StatusSnapshot } from "../shared/types.ts";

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
const connectionMeaning = byId<HTMLParagraphElement>("connection-meaning");
const deviceNameValue = byId<HTMLElement>("device-name-value");
const lastHeartbeat = byId<HTMLElement>("last-heartbeat");
const cooldownUntil = byId<HTMLElement>("cooldown-until");
const capsUsage = byId<HTMLElement>("caps-usage");
const nextClaim = byId<HTMLElement>("next-claim");
const activeJob = byId<HTMLElement>("active-job");
const lastError = byId<HTMLElement>("last-error");

let prefilled = false;
let refreshing = false;
let pairingBusy = false;
let disconnectArmed = false;
let disarmTimer: number | null = null;

function send<T>(message: UiRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatTimestamp(value: number | string | null): string {
  if (value === null) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTime(value: number | string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
}

/** Turns the raw API error into a short Spanish sentence, keeping the raw text for details. */
function humanizeError(raw: string | null): string {
  if (!raw) return "Ninguno";
  const lower = raw.toLowerCase();
  if (lower.includes("not paired")) return "La extensión no está emparejada.";
  if (lower.includes("token was removed")) {
    return "Se quitó el token del dispositivo mientras se publicaba.";
  }
  if (lower.includes("interrupted job")) {
    return "Se interrumpió una publicación. Revisa el grupo antes de reintentar.";
  }
  if (lower.includes("network error") || lower.includes("failed to fetch")) {
    return "No se pudo conectar con el servidor. Revisa tu conexión.";
  }
  if (lower.includes("http 401") || lower.includes("unauthorized")) {
    return "El servidor rechazó el token del dispositivo. Vuelve a emparejar.";
  }
  if (lower.includes("http 403")) return "El servidor rechazó la solicitud (permiso denegado).";
  if (lower.includes("http 404")) return "El recurso solicitado ya no existe en el servidor.";
  if (lower.includes("http 429")) return "Demasiadas solicitudes. Espera unos minutos.";
  if (/http 5\d\d/.test(lower)) {
    return "El servidor de Grupora falló. Se reintentará automáticamente.";
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("aborted")) {
    return "El servidor tardó demasiado en responder.";
  }
  return raw;
}

function humanizePairError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("required")) return "Ingresa el código de emparejamiento.";
  if (lower.includes("http 429")) {
    return "Demasiados intentos. Espera unos minutos y vuelve a probar.";
  }
  if (/http 5\d\d/.test(lower)) {
    return "El servidor de Grupora falló. Intenta de nuevo en unos minutos.";
  }
  if (lower.includes("invalid") || lower.includes("expired") || lower.includes("http 4")) {
    return "El código no es válido o ya expiró. Genera uno nuevo en Configuración de Grupora.";
  }
  if (lower.includes("network") || lower.includes("failed to fetch")) {
    return "No se pudo conectar con el servidor. Revisa tu conexión.";
  }
  return raw;
}

type DisplayState = ConnectionState | "waiting";

const STATE_LABELS: Record<DisplayState, string> = {
  unpaired: "Sin emparejar",
  connected: "Conectada",
  waiting: "En espera",
  cooldown: "Cooldown",
  revoked: "Revocada",
  error: "Error",
};

function displayState(status: StatusSnapshot): DisplayState {
  if (status.connection === "connected" && status.activeTargetId === null) return "waiting";
  return status.connection;
}

function describeState(status: StatusSnapshot, state: DisplayState): string {
  switch (state) {
    case "unpaired":
      return "Abre Configuración de Grupora, genera un código y pégalo abajo para conectar este navegador.";
    case "connected":
      return "Publicando en el grupo ahora mismo.";
    case "waiting": {
      const next = formatTime(status.usage.nextClaimAt);
      return next
        ? `Conectada y en espera. La próxima consulta al servidor será a las ${next}.`
        : "Conectada y en espera del próximo trabajo.";
    }
    case "cooldown": {
      const until = formatTime(status.cooldownUntil);
      return until
        ? `La cola está en pausa hasta las ${until}.`
        : "La cola está en pausa un momento para evitar bloqueos.";
    }
    case "revoked":
      return "El servidor rechazó este dispositivo. Genera un código nuevo y vuelve a emparejar.";
    case "error":
      return "No se pudo contactar al servidor. Se reintentará automáticamente.";
  }
}

function renderStatus(status: StatusSnapshot): void {
  const state = displayState(status);
  badge.textContent = STATE_LABELS[state];
  badge.className = `badge badge-${status.connection}`;
  const meaning = describeState(status, state);
  if (connectionMeaning.textContent !== meaning) connectionMeaning.textContent = meaning;

  deviceNameValue.textContent = status.deviceName ?? "Sin emparejar";
  lastHeartbeat.textContent =
    status.lastHeartbeatAt === null ? "Todavía no" : formatTimestamp(status.lastHeartbeatAt);
  cooldownUntil.textContent =
    status.cooldownUntil === null ? "Sin pausa" : formatTimestamp(status.cooldownUntil);
  capsUsage.textContent = `${status.usage.lastHour} de ${status.settings.maxPerHour} por hora · ${status.usage.lastDay} de ${status.settings.maxPerDay} por día`;
  nextClaim.textContent =
    status.usage.nextClaimAt === null ? "Sin espera" : formatTimestamp(status.usage.nextClaimAt);
  activeJob.textContent = status.activeTargetId ?? "Ninguna";
  lastError.textContent = humanizeError(status.lastError);
  if (status.lastError) lastError.title = status.lastError;
  else lastError.removeAttribute("title");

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
    badge.textContent = "Sin conexión";
    badge.className = "badge badge-error";
    connectionMeaning.textContent =
      "No se pudo hablar con el proceso de la extensión. Recarga la extensión desde chrome://extensions.";
  } finally {
    refreshing = false;
  }
}

function showFeedback(message: string, kind: "ok" | "error" | null): void {
  feedback.textContent = message;
  feedback.className = kind ? `feedback ${kind}` : "feedback";
}

function updatePairButton(): void {
  pairButton.disabled = pairingBusy || pairingCodeInput.value.trim() === "";
}

function disarmDisconnect(): void {
  disconnectArmed = false;
  disconnectButton.textContent = "Desconectar";
  if (disarmTimer !== null) {
    window.clearTimeout(disarmTimer);
    disarmTimer = null;
  }
}

pairingCodeInput.addEventListener("input", updatePairButton);

pairButton.addEventListener("click", async () => {
  const code = pairingCodeInput.value.trim().toUpperCase();
  if (!code || pairingBusy) return;
  pairingCodeInput.value = code;
  pairingBusy = true;
  updatePairButton();
  showFeedback("Emparejando…", null);
  try {
    const result = await send<PairResponse>({
      type: "pair",
      code,
      deviceName: deviceNameInput.value.trim(),
    });
    if (result?.ok) {
      pairingCodeInput.value = "";
      showFeedback("Emparejado. La extensión ya está esperando trabajos.", "ok");
    } else {
      showFeedback(
        humanizePairError(result?.error ?? "No se pudo emparejar"),
        "error",
      );
    }
  } catch (error) {
    showFeedback(humanizePairError(errorText(error)), "error");
  } finally {
    pairingBusy = false;
    updatePairButton();
    await refresh();
  }
});

disconnectButton.addEventListener("click", async () => {
  if (!disconnectArmed) {
    disconnectArmed = true;
    disconnectButton.textContent = "Confirmar desconexión";
    showFeedback("Vuelve a presionar para desconectar este dispositivo.", null);
    disarmTimer = window.setTimeout(disarmDisconnect, 5_000);
    return;
  }
  disarmDisconnect();
  disconnectButton.disabled = true;
  try {
    await send({ type: "disconnect" });
    showFeedback("Desconectado. El token del dispositivo se eliminó de este navegador.", "ok");
  } catch (error) {
    showFeedback(errorText(error), "error");
  } finally {
    disconnectButton.disabled = false;
    await refresh();
  }
});

checkNowButton.addEventListener("click", async () => {
  checkNowButton.disabled = true;
  showFeedback("Consultando el servidor…", null);
  try {
    await send({ type: "checkNow" });
    showFeedback("Consulta completada.", "ok");
  } catch (error) {
    showFeedback(errorText(error), "error");
  } finally {
    checkNowButton.disabled = false;
    await refresh();
  }
});

void refresh();
setInterval(() => {
  void refresh();
}, 2_000);
