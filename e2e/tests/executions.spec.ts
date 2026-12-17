import { expect, test } from "@playwright/test";

import {
  apiToken,
  seedCampaign,
  seedGroup,
  seedPost,
  waitForTargetStatus,
} from "../helpers/api";
import { unique, uniqueGroupUrl } from "../helpers/app";

test("follows a target to requires action and resolves it as published", async ({ page, request }) => {
  const token = await apiToken(request);
  const group = await seedGroup(request, token, unique("Execution Group"), uniqueGroupUrl());
  const post = await seedPost(request, token, unique("Execution Post"), "Exact approved text.");
  const campaign = await seedCampaign(request, token, unique("Execution Campaign"), post.id, [
    group.id,
  ]);

  // The scheduler ticks every ~2s in the e2e backend; wait for the manual-assist hand-off.
  await waitForTargetStatus(request, token, campaign.id, "REQUIRES_ACTION");

  await page.goto("/executions");
  await page.locator("select").first().selectOption("REQUIRES_ACTION");

  const row = page.locator("tbody tr").filter({ hasText: campaign.name });
  await expect(row).toBeVisible();
  await expect(row.getByText("Requires action", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Package" }).click();
  const dialog = page.getByRole("dialog", { name: "Publication package" });
  await expect(dialog.getByText(group.name)).toBeVisible();
  await expect(dialog.getByText("Exact approved text.")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Open group/ })).toHaveAttribute(
    "href",
    group.normalized_url
  );

  await dialog.getByLabel("Resolution note").fill("Published manually in the e2e suite.");
  await dialog.getByRole("button", { name: "Mark published" }).click();
  const confirmation = page.getByRole("dialog", { name: "Confirm published outcome" });
  await confirmation.getByRole("button", { name: "Confirm published" }).click();
  await expect(dialog).toBeHidden();

  await page.locator("select").first().selectOption("PUBLISHED");
  const publishedRow = page.locator("tbody tr").filter({ hasText: campaign.name });
  await expect(publishedRow).toBeVisible();
  await expect(publishedRow.getByText("Published", { exact: true })).toBeVisible();

  await publishedRow.getByRole("button", { name: "Details" }).click();
  const details = page.getByRole("dialog", { name: "Target details" });
  await expect(details.getByRole("cell", { name: "Manual assist" })).toBeVisible();
  await expect(details.getByText("Attempt history")).toBeVisible();
});
