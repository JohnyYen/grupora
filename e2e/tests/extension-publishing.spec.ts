import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";

import { chromium, expect, test } from "@playwright/test";

import {
  api,
  apiToken,
  seedCampaign,
  seedGroup,
  seedReadyPost,
  waitForTargetStatusByName,
} from "../helpers/api";
import { unique } from "../helpers/app";

/**
 * Publishes a scheduled group target end-to-end through the real extension:
 * backend scheduler -> extension_assist adapter -> the extension claims the job,
 * opens the group tab, fills the composer, submits, detects the success toast and
 * reports PUBLISHED -> the target is marked PUBLISHED in the app.
 *
 * Facebook is faked locally: facebook.com resolves to a local HTTPS server that
 * serves the extension's own group fixture, so no real account or network is
 * involved. The extension's tab is opened by its service worker, where Playwright
 * route interception does not cover the first navigation, hence the DNS mapping
 * (`--host-resolver-rules`) instead of `context.route`.
 *
 * Run the suite with `E2E_API_PORT=8000`: the extension's API address is baked at
 * build time and its host permissions only cover localhost:8000.
 */

const EXTENSION_DIR = path.join(__dirname, "../../extension/dist");
const GROUP_FIXTURE = fs.readFileSync(
  path.join(__dirname, "../../extension/tests/fixtures/fake-group-page.html"),
  "utf8"
);
const FAKE_GROUP_URL = "https://www.facebook.com/groups/grupora-e2e-group";
const TLS_DIR = path.join(__dirname, "../.tmp/tls");

function ensureCertificate(): { key: string; cert: string } {
  const keyPath = path.join(TLS_DIR, "key.pem");
  const certPath = path.join(TLS_DIR, "cert.pem");
  fs.mkdirSync(TLS_DIR, { recursive: true });
  if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    // Throwaway self-signed certificate for the intercepted facebook.com host.
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "2",
        "-subj",
        "/CN=facebook.com",
        "-addext",
        "subjectAltName=DNS:facebook.com,DNS:*.facebook.com",
      ],
      { stdio: "ignore" }
    );
  }
  return { key: fs.readFileSync(keyPath, "utf8"), cert: fs.readFileSync(certPath, "utf8") };
}

async function startFakeFacebook(): Promise<{ port: number; close: () => Promise<void> }> {
  const { key, cert } = ensureCertificate();
  const server = https.createServer({ key, cert }, (request, response) => {
    const host = request.headers.host ?? "";
    // Real Facebook redirects the bare host to www, and the content script
    // match pattern (https://*.facebook.com/groups/*) relies on that.
    if (!host.startsWith("www.")) {
      response.writeHead(301, { location: `https://www.facebook.com${request.url ?? "/"}` });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(GROUP_FIXTURE);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("the extension publishes a scheduled group target end-to-end", async ({ request }) => {
  test.setTimeout(240_000);
  const token = await apiToken(request);

  // The extension is opt-in: enable it before pairing so the heartbeat carries it.
  await api(request, token, "PATCH", "/settings/extension", { enabled: true });

  const group = await seedGroup(request, token, unique("E2E Extension Group"), FAKE_GROUP_URL);
  const post = await seedReadyPost(
    request,
    token,
    unique("E2E Extension Post"),
    "Text published by the e2e extension run."
  );
  const campaign = await seedCampaign(
    request,
    token,
    unique("E2E Extension Campaign"),
    post.id,
    [group.id]
  );

  const fakeFacebook = await startFakeFacebook();
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      `--host-resolver-rules=MAP facebook.com 127.0.0.1:${fakeFacebook.port}, MAP www.facebook.com 127.0.0.1:${fakeFacebook.port}`,
    ],
  });

  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 20_000 });
    const extensionId = new URL(worker.url()).host;

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/ui.html`);

    const pairing = await api<{ code: string }>(
      request,
      token,
      "POST",
      "/settings/extension/pairing-codes"
    );
    await popup.getByLabel("Pairing code").fill(pairing.code);
    await popup.getByLabel("Device name").fill("E2E publishing extension");
    await popup.getByRole("button", { name: "Pair", exact: true }).click();
    await expect(popup.locator("#pairing-feedback")).toContainText("Paired", {
      timeout: 20_000,
    });

    // The scheduler must dispatch the due target before the extension can claim it.
    await waitForTargetStatusByName(
      request,
      token,
      campaign.id,
      group.name,
      "REQUIRES_ACTION",
      60_000
    );

    // Kicks a heartbeat + claim iteration without waiting for the 30 s alarm.
    await popup.getByRole("button", { name: "Check now" }).click();

    const target = await waitForTargetStatusByName(
      request,
      token,
      campaign.id,
      group.name,
      "PUBLISHED",
      180_000
    );
    expect(target.attempt_count).toBeGreaterThanOrEqual(1);
  } finally {
    await context.close();
    await fakeFacebook.close();
  }
});
