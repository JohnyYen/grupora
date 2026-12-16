import { expect, test } from "@playwright/test";

import { OWNER, TOKEN_KEY, loginViaUi } from "../helpers/app";

test.use({ storageState: { cookies: [], origins: [] } });

test("guards the dashboard and rejects invalid credentials", async ({ page }) => {
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password", { exact: true }).fill("definitely-wrong");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("reports that the one-time setup is already complete", async ({ page }) => {
  await page.goto("/setup");
  await expect(page.getByText("Setup is already complete.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
});

test("logs in and signs out", async ({ page }) => {
  await loginViaUi(page);
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY)).toBeNull();
});
