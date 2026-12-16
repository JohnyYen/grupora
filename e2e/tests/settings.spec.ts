import { expect, test } from "@playwright/test";

import { unique } from "../helpers/app";

test("persists general settings", async ({ page }) => {
  await page.goto("/settings");

  const timezone = page.getByLabel("Timezone");
  await expect(timezone).toHaveValue("UTC");

  await timezone.fill("America/Argentina/Buenos_Aires");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Timezone")).toHaveValue("America/Argentina/Buenos_Aires");

  await page.getByLabel("Timezone").fill("UTC");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
});

test("adds a session account, checks it and deletes it", async ({ page }) => {
  const accountName = unique("E2E Session");

  await page.goto("/settings");
  await page.getByLabel("Account name").fill(accountName);
  await page.getByLabel("Connection type").selectOption("SESSION");
  await page.getByRole("button", { name: "Add account" }).click();

  const row = page.locator("tbody tr").filter({ hasText: accountName });
  await expect(row).toBeVisible();
  await expect(row.getByText("Disconnected", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText(/Session-based connections are validated/)).toBeVisible();
  await expect(row.getByText("Unavailable", { exact: true })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toBeHidden();
});
