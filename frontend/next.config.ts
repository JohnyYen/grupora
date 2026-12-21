import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in src/proxy.ts: it carries a
// fresh nonce that Next reads from the request header to tag its own scripts.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const isVercel = Boolean(process.env.VERCEL);

// Vercel inlines NEXT_PUBLIC_* at build time. Failing the build is better than
// silently shipping the localhost default to production.
if (isVercel && !process.env.NEXT_PUBLIC_API_URL) {
  throw new Error(
    "NEXT_PUBLIC_API_URL is required on Vercel: use /api with API_ORIGIN for same-origin proxying, or the absolute API URL.",
  );
}

const nextConfig: NextConfig = {
  // Docker/Render self-hosting runs the standalone server. Vercel builds its
  // own output, so standalone mode is only requested outside Vercel.
  ...(isVercel ? {} : { output: "standalone" as const }),
  async rewrites() {
    // When API_ORIGIN is set, the browser talks to this origin and Next
    // proxies /api/* to the FastAPI service. One origin keeps the session
    // cookie first-party (SameSite=Lax), which matters on Vercel too because
    // each vercel.app subdomain is its own site. Unset locally, where the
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
