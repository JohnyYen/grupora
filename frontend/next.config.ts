import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// CSP source expressions must be origins, not URLs with paths, so strip the
// path from NEXT_PUBLIC_API_URL (e.g. http://localhost:8000/api).
function resolveApiOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (!raw) return "http://localhost:8000";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:8000";
  }
}

const apiOrigin = resolveApiOrigin();

const contentSecurityPolicy = [
  "default-src 'self'",
  // In development Next injects inline bootstrap scripts and React needs eval
  // for enhanced debugging, so script-src is relaxed there only. Production
  // keeps the strict policy: App Router still emits inline RSC bootstrap
  // scripts, which need a nonce (proxy-based CSP) or experimental SRI before
  // this policy can be enforced without breaking hydration.
  `script-src 'self'${isDev ? " 'unsafe-inline' 'unsafe-eval'" : ""}`,
  // The app relies heavily on inline styles.
  "style-src 'self' 'unsafe-inline'",
  // Media is served by the API origin; blob: covers images fetched with auth.
  `img-src 'self' data: blob: ${apiOrigin}`,
  `connect-src 'self' ${apiOrigin}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
