#!/usr/bin/env node
// Minimal local stand-in for the Meta Graph API used by the official publisher
// adapter. The e2e backend points GRUPORA_FACEBOOK_GRAPH_URL here, so the suite
// exercises the real adapter code without ever reaching facebook.com.
//
// Behaviour is driven by the Page id the adapter puts in the path, which the
// spec controls through the Page destination URL / account external id:
//   - contains "fail400"   -> HTTP 400 (adapter -> FAILED)
//   - contains "server500" -> HTTP 500 (adapter -> UNKNOWN)
//   - contains "slow"      -> replies after E2E_GRAPH_STUB_DELAY_MS (PROCESSING)
//   - anything else        -> HTTP 200 with a synthetic id
//
// GET /__health, GET /__requests and POST /__reset are test-only endpoints.

import http from "node:http";

const PORT = Number(process.env.E2E_GRAPH_STUB_PORT ?? 8020);
const SLOW_DELAY_MS = Number(process.env.E2E_GRAPH_STUB_DELAY_MS ?? 2500);
const requests = [];

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname === "/__health") return json(res, 200, { ok: true });
  if (url.pathname === "/__requests") return json(res, 200, requests);
  if (url.pathname === "/__reset") {
    requests.length = 0;
    return json(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/me") {
    return json(res, 200, { id: "stub-account", name: "E2E Stub Account" });
  }

  const match = url.pathname.match(/^\/([^/]+)\/(feed|photos)$/);
  if (!match || req.method !== "POST") {
    return json(res, 404, { error: { message: `No stub route for ${req.method} ${url.pathname}` } });
  }
  const [, pageId, edge] = match;
  const record = { pageId, edge, at: new Date().toISOString() };
  requests.push(record);

  // Drain the multipart/form body before replying.
  req.resume();
  req.on("end", () => {
    const respond = () => {
      if (pageId.includes("fail400")) {
        return json(res, 400, { error: { message: "Invalid parameter", code: 100 } });
      }
      if (pageId.includes("server500")) {
        return json(res, 500, { error: { message: "Internal server error" } });
      }
      if (edge === "photos") {
        return json(res, 200, { id: `photo_${requests.length}` });
      }
      return json(res, 200, { id: `${pageId}_${requests.length}` });
    };
    if (pageId.includes("slow")) {
      setTimeout(respond, SLOW_DELAY_MS);
    } else {
      respond();
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Graph API stub listening on http://127.0.0.1:${PORT}`);
});
