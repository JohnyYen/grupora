import { apiErrorMessage, readStoredLocale, resolveLocale } from "@/lib/i18n";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";
export const UNAUTHORIZED_EVENT = "grupora:unauthorized";

// The web session lives in an httpOnly cookie set by the API, so it survives
// reloads without ever being readable from JavaScript. This in-memory copy
// only keeps the current tab working between calls.
let memoryToken: string | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getToken(): string | null {
  return memoryToken;
}

export function setToken(token: string | null): void {
  memoryToken = token;
}

async function toApiError(response: Response): Promise<ApiError> {
  let code: string | undefined;
  try {
    const data = (await response.json()) as { detail?: unknown; code?: unknown };
    if (typeof data.code === "string") code = data.code;
  } catch {
    // non JSON error body
  }
  if (response.status === 401) {
    setToken(null);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  const locale = resolveLocale({
    stored: typeof window === "undefined" ? null : readStoredLocale(window.localStorage),
    navigator: typeof window === "undefined" ? null : window.navigator.language,
  });
  return new ApiError(response.status, apiErrorMessage(locale, code, response.status), code);
}

interface ApiOptions extends Omit<RequestInit, "body"> {
  json?: unknown;
  body?: BodyInit;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let body = options.body;
  if (options.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    // Cookies ride along on cross-origin calls to the API (localhost ports
    // share a site). With SameSite=Lax and JSON-only request bodies, a
    // cross-site page can neither send the cookie on a POST nor forge the
    // content type, which is the CSRF mitigation for the session cookie.
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers,
      body,
      credentials: "include",
    });
  } catch {
    const locale = resolveLocale({
      stored: typeof window === "undefined" ? null : readStoredLocale(window.localStorage),
      navigator: typeof window === "undefined" ? null : window.navigator.language,
    });
    throw new ApiError(0, apiErrorMessage(locale, "NETWORK_ERROR", 0), "NETWORK_ERROR");
  }

  if (!response.ok) throw await toApiError(response);

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) return (await response.json()) as T;
  return (await response.text()) as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { headers, credentials: "include" });
  } catch {
    const locale = resolveLocale({
      stored: typeof window === "undefined" ? null : readStoredLocale(window.localStorage),
      navigator: typeof window === "undefined" ? null : window.navigator.language,
    });
    throw new ApiError(0, apiErrorMessage(locale, "NETWORK_ERROR", 0), "NETWORK_ERROR");
  }
  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}
