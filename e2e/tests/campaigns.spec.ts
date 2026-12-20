import { expect, test } from "@playwright/test";

import {
  apiToken,
  seedGroup,
  seedReadyPost,
} from "../helpers/api";
import { nowAsDateTimeLocal, unique, uniqueGroupUrl } from "../helpers/app";

test("schedules a campaign for a post and one destination group", async ({ page, request }) => {
  const token = await apiToken(request);
  const group = await seedGroup(request, token, unique("Campaign Group"), uniqueGroupUrl());
  const post = await seedReadyPost(request, token, unique("Campaign Post"), "Campaign body text.");
  const name = unique("E2E Campaign");

  await page.goto("/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();

  const dialog = page.getByRole("dialog", { name: "New campaign" });
  await dialog.getByLabel("Campaign name").fill(name);
  await expect(dialog.getByLabel("Post").locator(`option[value="${post.id}"]`)).toBeAttached();
  await dialog.getByLabel("Post").selectOption(post.id);

  const checkbox = dialog.getByRole("checkbox", { name: new RegExp(group.name) });
  await expect(checkbox).toBeVisible();
  await checkbox.check();

  await dialog.getByLabel("Date and time").fill(nowAsDateTimeLocal());
  await expect(dialog.getByLabel("Timezone")).toHaveValue("UTC");

  await dialog.getByRole("button", { name: "Review schedule" }).click();
  await expect(
    dialog.getByText("Review the exact approved content and destinations.")
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm schedule" }).click();
  await expect(dialog).toBeHidden();

  // Scheduling opens the new campaign's detail dialog automatically.
  const detail = page.getByRole("dialog", { name: `Campaign · ${name}` });
  await expect(detail.getByRole("link", { name: group.name })).toBeVisible();
  await expect(detail.getByText("Scheduled", { exact: true }).first()).toBeVisible();
  await detail.getByRole("button", { name: "Close" }).first().click();
  await expect(detail).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row.getByText("1 destination")).toBeVisible();
  await expect(row.getByText("UTC")).toBeVisible();

  await row.getByRole("button", { name: "Details" }).click();
  await expect(detail.getByRole("link", { name: group.name })).toBeVisible();
  await expect(detail.getByText("Scheduled", { exact: true }).first()).toBeVisible();
});
