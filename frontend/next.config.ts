import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in src/proxy.ts: it carries a
// fresh nonce that Next reads from the request header to tag its own scripts.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    // When API_ORIGIN is set (Render deployment), the browser talks to this
    // origin and Next proxies /api/* to the FastAPI service. One origin keeps
    // the session cookie first-party (SameSite=Lax). Unset locally, where the
    // frontend calls the API URL directly.
    const apiOrigin = process.env.API_ORIGIN?.replace(/\/+$/, "");
    if (!apiOrigin) return [];
    return [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
