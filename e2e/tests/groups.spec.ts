import { expect, test } from "@playwright/test";

import { unique, uniqueGroupUrl } from "../helpers/app";

test("registers a group and toggles its status", async ({ page }) => {
  const name = unique("E2E Group");
  const url = uniqueGroupUrl();

  await page.goto("/groups");
  await page.getByRole("button", { name: "New group" }).click();

  const dialog = page.getByRole("dialog", { name: "Register group" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Facebook URL").fill(`${url}?ref=bookmarks`);
  await dialog.getByLabel("Tags").fill("e2e, local");
  await dialog.getByRole("button", { name: "Register" }).click();

  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row.getByText("Active", { exact: true })).toBeVisible();
  await expect(row.getByText("e2e", { exact: true })).toBeVisible();
  await expect(row.getByText(new URL(url).pathname)).toBeVisible();

  await row.getByRole("button", { name: "Deactivate" }).click();
  await expect(row.getByText("Inactive", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Activate" })).toBeVisible();

  await row.getByRole("button", { name: "Activate" }).click();
  await expect(row.getByText("Active", { exact: true })).toBeVisible();
});

test("filters groups by status", async ({ page }) => {
  await page.goto("/groups");
  await page.locator("select").first().selectOption("INACTIVE");
  await expect(page.getByText("No groups match your filters")).toBeVisible();
});

test("deletes a group after an accessible confirmation", async ({ page }) => {
  const name = unique("E2E Delete Group");
  const url = uniqueGroupUrl();

  await page.goto("/groups");
  await page.getByRole("button", { name: "New group" }).click();

  const dialog = page.getByRole("dialog", { name: "Register group" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Facebook URL").fill(url);
  await dialog.getByRole("button", { name: "Register" }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: name });
  await row.getByRole("button", { name: "Delete" }).click();

  const confirmDialog = page.getByRole("dialog", { name: "Delete group" });
  await expect(confirmDialog.getByText(new RegExp(name))).toBeVisible();

  // Escape cancels and leaves the group intact.
  await page.keyboard.press("Escape");
  await expect(confirmDialog).toBeHidden();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog", { name: "Delete group" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(row).toBeHidden();
});
