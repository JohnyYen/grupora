import path from "node:path";

import { chromium, expect, test } from "@playwright/test";

import { api, apiToken } from "../helpers/api";
import { API_URL } from "../helpers/app";

/**
 * Pairs the real Chrome extension against a running Grupora instance.
 *
 * Preconditions:
 * - The backend must listen on the URL baked into `extension/dist`
 *   (`GRUPORA_API_URL`, default http://localhost:8000/api): the extension no
 *   longer lets the user type an API address, and its host permissions only
 *   cover localhost:8000. Run the suite with `E2E_API_PORT=8000`.
 * - `extension/dist` must be built (`npm run build` in `extension/`).
 */

const EXTENSION_DIR = path.join(__dirname, "../../extension/dist");

interface ExtensionDevice {
  name: string;
  online: boolean;
  revoked_at: string | null;
}

test("the extension pairs with the app and shows up as a connected device", async ({
  request,
}) => {
  test.setTimeout(120_000);
  const token = await apiToken(request);
  const pairing = await api<{ code: string; expires_at: string }>(
    request,
    token,
    "POST",
    "/settings/extension/pairing-codes"
  );

  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
    ],
  });

  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 20_000 });
    const extensionId = new URL(worker.url()).host;

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/ui.html`);
    await popup.getByLabel("Pairing code").fill(pairing.code);
    await popup.getByLabel("Device name").fill("E2E extension");
    await popup.getByRole("button", { name: "Pair", exact: true }).click();

    await expect(popup.locator("#pairing-feedback")).toContainText("Paired", {
      timeout: 20_000,
    });
    await expect(popup.locator("#connection-badge")).toHaveText("Connected");
    await popup.screenshot({ path: test.info().outputPath("extension-paired.png") });

    const devices = await api<ExtensionDevice[]>(request, token, "GET", "/extension/devices");
    const device = devices.find((item) => item.name === "E2E extension");
    expect(device, "the paired device must be listed for the tenant").toBeTruthy();
    expect(device?.revoked_at).toBeNull();
    expect(device?.online, "pairing sends a heartbeat right away").toBeTruthy();
  } finally {
    await context.close();
  }
});
