import fs from "node:fs";
import path from "node:path";

import { expect, test as setup } from "@playwright/test";

import { API_URL, OWNER } from "../../helpers/app";

const AUTH_FILE = path.join(__dirname, "../../.auth/owner.json");

setup("owner session (setup on a clean database or login)", async ({ page, request }) => {
  const statusResponse = await request.get(`${API_URL}/auth/status`);
  expect(statusResponse.ok()).toBeTruthy();
  const { setup_required } = (await statusResponse.json()) as { setup_required: boolean };

  if (setup_required) {
    await page.goto("/setup");
    await expect(page.getByRole("heading", { name: "Create owner account" })).toBeVisible();
    await page.getByLabel("Email").fill(OWNER.email);
    await page.getByLabel(/^Password/).fill(OWNER.password);
    await page.getByLabel("Confirm password").fill(OWNER.password);
    await page.getByRole("button", { name: "Create account" }).click();
  } else {
    await page.goto("/login");
    await page.getByLabel("Email").fill(OWNER.email);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }

  await expect(page).toHaveURL(/\/overview/);
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Getting started with campaigns" })
  ).toBeVisible();

  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  await page.context().storageState({ path: AUTH_FILE });
});
