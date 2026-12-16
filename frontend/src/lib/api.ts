import { formatApiDetail } from "@/lib/format";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";
const TOKEN_KEY = "grupora.token";
export const UNAUTHORIZED_EVENT = "grupora:unauthorized";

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
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

async function toApiError(response: Response): Promise<ApiError> {
  let detail = response.statusText || `HTTP ${response.status}`;
  let code: string | undefined;
  try {
    const data = (await response.json()) as { detail?: unknown; code?: unknown };
    const formatted = formatApiDetail(data.detail);
    if (formatted) detail = formatted;
    if (typeof data.code === "string") code = data.code;
  } catch {
    // non JSON error body
  }
  if (response.status === 401) {
    setToken(null);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return new ApiError(response.status, detail, code);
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
    response = await fetch(`${API_URL}${path}`, { ...options, headers, body });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "request failed";
    throw new ApiError(
      0,
      `Cannot reach the API server (${reason}). Check your connection and that the backend is running.`,
      "NETWORK_ERROR"
    );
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
    response = await fetch(`${API_URL}${path}`, { headers });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "request failed";
    throw new ApiError(0, `Cannot reach the API server (${reason}).`, "NETWORK_ERROR");
  }
  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}
