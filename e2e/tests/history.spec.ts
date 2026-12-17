import fs from "node:fs";

import { expect, test } from "@playwright/test";

import {
  apiToken,
  resolveTarget,
  seedCampaign,
  seedGroup,
  seedReadyPost,
  waitForTargetStatus,
} from "../helpers/api";
import { unique, uniqueGroupUrl } from "../helpers/app";

test("shows campaign history and exports CSV and JSON", async ({ page, request }) => {
  const token = await apiToken(request);
  const group = await seedGroup(request, token, unique("History Group"), uniqueGroupUrl());
  const post = await seedReadyPost(request, token, unique("History Post"), "History body.");
  const campaign = await seedCampaign(request, token, unique("History Campaign"), post.id, [
    group.id,
  ]);
  const target = await waitForTargetStatus(request, token, campaign.id, "REQUIRES_ACTION");
  await resolveTarget(request, token, target.id, "PUBLISHED", "published for history");

  await page.goto("/history");

  const campaignRow = page.locator("tbody tr").filter({ hasText: campaign.name });
  await expect(campaignRow).toBeVisible();
  await expect(campaignRow.getByText("Completed", { exact: true })).toBeVisible();
  await expect(campaignRow.getByRole("cell").nth(3)).toHaveText("1");
  await expect(campaignRow.getByRole("cell").nth(4)).toHaveText("1");

  await expect(page.getByText("Campaign · scheduled", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Target · resolved", { exact: true }).first()).toBeVisible();

  const csvDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const csv = await csvDownload;
  expect(csv.suggestedFilename()).toBe("grupora-history.csv");
  const csvPath = await csv.path();
  expect(csvPath).toBeTruthy();
  const csvContent = fs.readFileSync(csvPath!, "utf8");
  expect(csvContent.split("\n")[0]).toContain("campaign_id");
  expect(csvContent).toContain(campaign.name);
  expect(csvContent).toContain("PUBLISHED");

  const jsonDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const json = await jsonDownload;
  expect(json.suggestedFilename()).toBe("grupora-history.json");
  const jsonPath = await json.path();
  expect(jsonPath).toBeTruthy();
  const rows = JSON.parse(fs.readFileSync(jsonPath!, "utf8")) as {
    campaign_name: string;
    target_status: string;
  }[];
  const exported = rows.find((row) => row.campaign_name === campaign.name);
  expect(exported?.target_status).toBe("PUBLISHED");
});
