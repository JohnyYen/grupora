import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { unique } from "../helpers/app";

const IMAGE = path.join(__dirname, "../fixtures/tiny.png");

test("attaches an image during new post creation, marks it ready and duplicates it", async ({
  page,
}) => {
  const title = unique("E2E Post");
  const content = "Approved text for the e2e suite.";

  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Content").fill(content);

  // Upload before creating the draft: this auto-creates a draft and enters edit mode.
  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  // The thumbnail is rendered twice: once in the Images field, once in the
  // content Preview. Both are expected; the first is enough to prove it loaded.
  await expect(dialog.locator('img[alt="tiny.png"]').first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save changes" })).toBeVisible();

  await dialog.getByLabel("Status").selectOption("READY");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.locator(".badge")).toHaveText("Ready");
  await expect(row.getByText("TEXT IMAGE")).toBeVisible();
  await expect(row.getByRole("cell").nth(2)).toHaveText("1");

  await row.getByRole("button", { name: "Duplicate", exact: true }).click();

  const copyRow = page.locator("tbody tr").filter({ hasText: `${title} (copy)` });
  await expect(copyRow).toBeVisible();
  await expect(copyRow.locator(".badge")).toHaveText("Draft");
  await expect(copyRow.getByRole("cell").nth(2)).toHaveText("1");
});

test("changes a post status from the list and persists it after reload", async ({ page }) => {
  const title = unique("E2E Status");
  const content = "Status change via the list control.";

  await page.goto("/posts");

  // The status legend explains what each status means.
  await expect(page.getByText("Ready = approved for scheduling")).toBeVisible();

  await page.getByRole("button", { name: "New post" }).click();
  const dialog = page.getByRole("dialog");

  // Creation communicates that new posts start as Draft.
  await expect(dialog.getByText("New posts start as Draft")).toBeVisible();

  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Content").fill(content);
  await dialog.getByRole("button", { name: "Create draft" }).click();
  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.locator(".badge")).toHaveText("Draft");

  const statusSelect = row.getByLabel(`Change status for "${title}"`);
  await expect(statusSelect).toHaveValue("DRAFT");
  await statusSelect.selectOption("READY");

  await expect(row.locator(".badge")).toHaveText("Ready");

  // The change persists across a full reload.
  await page.reload();
  const reloadedRow = page.locator("tbody tr").filter({ hasText: title });
  await expect(reloadedRow).toBeVisible();
  await expect(reloadedRow.locator(".badge")).toHaveText("Ready");
  await expect(reloadedRow.getByLabel(`Change status for "${title}"`)).toHaveValue("READY");
});

test("preserves title and content when attaching an image during new post creation", async ({
  page,
}) => {
  const title = unique("E2E Preserve");
  const content = "Text that must survive the image upload.";

  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Content").fill(content);

  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  await expect(dialog.locator('img[alt="tiny.png"]').first()).toBeVisible();

  // The entered values stay in the form after the auto-created draft.
  await expect(dialog.getByLabel("Title")).toHaveValue(title);
  await expect(dialog.getByLabel("Content")).toHaveValue(content);

  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // The draft persists with its image.
  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByRole("cell").nth(2)).toHaveText("1");

  await row.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog");
  await expect(editDialog.getByLabel("Title")).toHaveValue(title);
  await expect(editDialog.getByLabel("Content")).toHaveValue(content);
  await expect(editDialog.locator('img[alt="tiny.png"]').first()).toBeVisible();
});

test("a failed image upload does not create duplicate drafts on retry", async ({ page }) => {
  const title = unique("E2E Retry");
  const content = "Content for the retry flow.";

  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Content").fill(content);

  let failed = false;
  await page.route("**/api/posts/*/media", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (!failed) {
      failed = true;
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  // The upload fails, but the draft has already been created (edit mode is active).
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save changes" })).toBeVisible();

  // Retrying reuses the same draft rather than creating another one.
  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  await expect(dialog.locator('img[alt="tiny.png"]').first()).toBeVisible();

  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  const rows = page.locator("tbody tr").filter({ hasText: title });
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("cell").nth(2)).toHaveText("1");
});

test("supports multiple image selection and rejects more than 10 images", async ({ page }) => {
  const png = fs.readFileSync(IMAGE);

  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(unique("E2E Multi"));

  await dialog.locator('input[type="file"]').setInputFiles([
    { name: "a.png", mimeType: "image/png", buffer: png },
    { name: "b.png", mimeType: "image/png", buffer: png },
  ]);
  await expect(dialog.getByText("2 images uploaded.")).toBeVisible();
  await expect(dialog.locator('img[alt="a.png"]').first()).toBeVisible();
  await expect(dialog.locator('img[alt="b.png"]').first()).toBeVisible();

  // Over the limit: selecting more than 10 files is rejected up front.
  const tooMany = Array.from({ length: 11 }, (_, i) => ({
    name: `img${i}.png`,
    mimeType: "image/png",
    buffer: png,
  }));
  await dialog.locator('input[type="file"]').setInputFiles(tooMany);
  await expect(dialog.getByText("A post can have at most 10 images.")).toBeVisible();
});
