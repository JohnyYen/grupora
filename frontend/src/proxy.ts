import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const isDev = process.env.NODE_ENV !== "production";

// CSP source expressions must be origins, not URLs with paths, so strip the
// path from NEXT_PUBLIC_API_URL (e.g. http://localhost:8000/api).
function resolveApiOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (!raw) return "http://localhost:8000";
  try {
    return new URL(raw).origin;
  } catch {
    // Relative API URL (e.g. "/api"): same-origin, already covered by 'self'.
    return null;
  }
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const apiOrigin = resolveApiOrigin();
  const apiSource = apiOrigin ? ` ${apiOrigin}` : "";

  const contentSecurityPolicy = [
    "default-src 'self'",
    // Next reads the nonce from this header and tags its own scripts, so
    // 'strict-dynamic' trusts those tags instead of enumerating hosts. In
    // development React also needs eval for enhanced debugging stack traces.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // The app relies heavily on inline styles.
    "style-src 'self' 'unsafe-inline'",
    // Media is served by the API origin; blob: covers images fetched with auth.
    `img-src 'self' data: blob:${apiSource}`,
    `connect-src 'self'${apiSource}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", contentSecurityPolicy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", contentSecurityPolicy);
  return response;
}

export const config = {
  // Documents only: skip static assets, image optimization and the favicon.
  matcher: ["/((?!_next|favicon.ico).*)"],
};
