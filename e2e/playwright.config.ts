import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3010);
const API_PORT = Number(process.env.E2E_API_PORT ?? 8010);
const GRAPH_STUB_PORT = Number(process.env.E2E_GRAPH_STUB_PORT ?? 8020);

export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}/api`;
export const GRAPH_STUB_URL = `http://127.0.0.1:${GRAPH_STUB_PORT}`;

const AUTH_FILE = path.join(__dirname, ".auth", "owner.json");

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    timezoneId: "UTC",
    locale: "en-US",
    // Uses the full Chromium build instead of the separate headless shell.
    channel: "chromium",
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: AUTH_FILE,
      },
      dependencies: ["setup"],
      testMatch: /.*\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: "node scripts/graph-stub.mjs",
      url: `${GRAPH_STUB_URL}/__health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { E2E_GRAPH_STUB_PORT: String(GRAPH_STUB_PORT) },
    },
    {
      command: "bash scripts/start-backend.sh",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { E2E_GRAPH_URL: GRAPH_STUB_URL },
    },
    {
      command: "bash scripts/start-frontend.sh",
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { NEXT_PUBLIC_API_URL: API_URL },
    },
  ],
});
