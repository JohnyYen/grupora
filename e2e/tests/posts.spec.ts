import path from "node:path";

import { expect, test } from "@playwright/test";

import { unique } from "../helpers/app";

const IMAGE = path.join(__dirname, "../fixtures/tiny.png");

test("creates a post, attaches an image, marks it ready and duplicates it", async ({ page }) => {
  const title = unique("E2E Post");
  const content = "Approved text for the e2e suite.";

  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Content").fill(content);
  await dialog.getByRole("button", { name: "Create draft" }).click();

  // Saving the draft switches the modal into edit mode and enables media upload.
  await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(dialog.getByText("Save the draft first to attach images.")).toBeHidden();

  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  await expect(dialog.locator('img[alt="tiny.png"]')).toBeVisible();

  await dialog.getByLabel("Status").selectOption("READY");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByText("Ready", { exact: true })).toBeVisible();
  await expect(row.getByText("TEXT IMAGE")).toBeVisible();
  await expect(row.getByRole("cell").nth(2)).toHaveText("1");

  await row.getByRole("button", { name: "Duplicate" }).click();

  const copyRow = page.locator("tbody tr").filter({ hasText: `${title} (copy)` });
  await expect(copyRow).toBeVisible();
  await expect(copyRow.getByText("Draft", { exact: true })).toBeVisible();
  await expect(copyRow.getByRole("cell").nth(2)).toHaveText("1");
});
