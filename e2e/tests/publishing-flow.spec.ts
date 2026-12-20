import path from "node:path";

import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  apiToken,
  findCampaignByName,
  seedAccount,
  seedCampaign,
  seedGroup,
  seedReadyPost,
  waitForTargetStatus,
  waitForTargetStatusByName,
} from "../helpers/api";
import { GRAPH_STUB_URL, unique, uniqueGroupUrl } from "../helpers/app";

const IMAGE = path.join(__dirname, "../fixtures/tiny.png");

/** A unique Page URL whose slug drives the Graph API stub behaviour. */
function uniquePageUrl(marker: string): string {
  return `https://www.facebook.com/e2e-page-${marker}-${Date.now()}`;
}

function pageSlug(url: string): string {
  return new URL(url).pathname.replace(/^\//, "");
}

interface StubRequest {
  pageId: string;
  edge: "feed" | "photos";
}

async function stubRequests(request: APIRequestContext): Promise<StubRequest[]> {
  const response = await request.get(`${GRAPH_STUB_URL}/__requests`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as StubRequest[];
}

test("publishes a campaign end-to-end through the official Graph and manual-assist adapters", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const token = await apiToken(request);

  const pageUrl = uniquePageUrl("ok");
  const pageSlugValue = pageSlug(pageUrl);
  const pageDestination = unique("E2E Page Destination");
  const groupDestination = unique("E2E Group Destination");
  const postTitle = unique("E2E Publishing Post");
  const postContent = "Approved text published by the e2e suite.";
  const campaignName = unique("E2E Publishing Campaign");
  const accountName = unique("E2E Page Account");

  // 1. Page destination through the Groups UI.
  await page.goto("/groups");
  await page.getByRole("button", { name: "New group" }).click();
  let dialog = page.getByRole("dialog", { name: "Register group" });
  await dialog.getByLabel("Name").fill(pageDestination);
  await dialog.getByLabel("Facebook URL").fill(pageUrl);
  await dialog.getByLabel("Destination kind").selectOption("PAGE");
  await dialog.getByRole("button", { name: "Register" }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Search groups").fill(pageDestination);
  const pageRow = page.locator("tbody tr").filter({ hasText: pageDestination });
  await expect(pageRow).toBeVisible();
  await expect(pageRow.getByText("Facebook Page", { exact: true })).toBeVisible();

  // 2. Group destination through the Groups UI.
  await page.getByRole("button", { name: "New group" }).click();
  dialog = page.getByRole("dialog", { name: "Register group" });
  await dialog.getByLabel("Name").fill(groupDestination);
  await dialog.getByLabel("Facebook URL").fill(uniqueGroupUrl());
  await dialog.getByRole("button", { name: "Register" }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Search groups").fill(groupDestination);
  const groupRow = page.locator("tbody tr").filter({ hasText: groupDestination });
  await expect(groupRow).toBeVisible();
  await expect(groupRow.getByText("Facebook Group", { exact: true })).toBeVisible();

  // 3. Post with text and an image through the Posts UI, marked Ready.
  await page.goto("/posts");
  await page.getByRole("button", { name: "New post" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(postTitle);
  await dialog.getByLabel("Content").fill(postContent);
  await dialog.locator('input[type="file"]').setInputFiles(IMAGE);
  await expect(dialog.locator('img[alt="tiny.png"]').first()).toBeVisible();
  await dialog.getByLabel("Status").selectOption("READY");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // 4. Page access token account through the Settings UI.
  await page.goto("/settings");
  await page.getByText("Advanced: add an account manually").click();
  await page.getByLabel("Account name").fill(accountName);
  await page.getByLabel("Connection type").selectOption("PAGE_TOKEN");
  await page.getByRole("textbox", { name: /^Access token/ }).fill("e2e-page-access-token");
  await page.getByRole("textbox", { name: /^Page \/ account ID/ }).fill(pageSlugValue);
  await page.getByRole("button", { name: "Add account" }).click();
  const accountRow = page.locator("tbody tr").filter({ hasText: accountName });
  await expect(accountRow).toBeVisible();
  await expect(accountRow.getByText("Connected", { exact: true })).toBeVisible();

  // 5. Campaign targeting both destinations, scheduled one minute ahead.
  await page.goto("/campaigns");
  await page.getByRole("button", { name: "New campaign" }).click();
  dialog = page.getByRole("dialog", { name: "New campaign" });
  await dialog.getByLabel("Campaign name").fill(campaignName);
  const postOption = dialog.getByLabel("Post").locator("option").filter({ hasText: postTitle });
  await dialog.getByLabel("Post").selectOption((await postOption.getAttribute("value"))!);

  const search = dialog.getByLabel("Search active destination groups");
  await search.fill(pageDestination);
  await dialog.getByRole("checkbox", { name: new RegExp(pageDestination) }).check();
  await search.fill(groupDestination);
  await dialog.getByRole("checkbox", { name: new RegExp(groupDestination) }).check();

  const dateInput = dialog.getByLabel("Date and time");
  const review = dialog.getByRole("button", { name: "Review schedule" });
  for (let offset = 1; offset <= 3; offset += 1) {
    await dateInput.fill(new Date(Date.now() + offset * 60_000).toISOString().slice(0, 16));
    if (await review.isEnabled()) break;
  }
  await expect(dialog.getByLabel("Timezone")).toHaveValue("UTC");
  await review.click();
  await expect(
    dialog.getByText("Review the exact approved content and destinations.")
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm schedule" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("tbody tr").filter({ hasText: campaignName })).toBeVisible();

  // While waiting for the schedule, the monitor shows both targets as SCHEDULED.
  await page.goto("/executions");
  const filter = page.locator("select").first();
  await filter.selectOption("SCHEDULED");
  const scheduledRows = page.locator("tbody tr").filter({ hasText: campaignName });
  await expect(scheduledRows).toHaveCount(2);
  await expect(scheduledRows.first().getByText("Scheduled", { exact: true })).toBeVisible();

  // 6. The scheduler runs both adapters: official Graph for the Page, manual assist for the Group.
  const campaign = await findCampaignByName(request, token, campaignName);
  await waitForTargetStatusByName(request, token, campaign.id, pageDestination, "PUBLISHED", 150_000);
  await waitForTargetStatusByName(
    request,
    token,
    campaign.id,
    groupDestination,
    "REQUIRES_ACTION",
    150_000
  );

  const calls = await stubRequests(request);
  const pageCalls = calls.filter((call) => call.pageId === pageSlugValue);
  expect(pageCalls.map((call) => call.edge).sort()).toEqual(["feed", "photos"]);

  // 7. Executions monitor: PUBLISHED for the Page, REQUIRES_ACTION for the Group.
  await page.reload();
  await filter.selectOption("PUBLISHED");
  const publishedRow = page.locator("tbody tr").filter({ hasText: campaignName });
  await expect(publishedRow).toHaveCount(1);
  await expect(publishedRow.getByText("Published", { exact: true })).toBeVisible();
  await publishedRow.getByRole("button", { name: "Details" }).click();
  const details = page.getByRole("dialog", { name: "Target details" });
  await expect(
    details.getByRole("cell", { name: "Official Graph API", exact: true })
  ).toBeVisible();
  await expect(details.getByText("Attempt history")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();

  await filter.selectOption("REQUIRES_ACTION");
  const actionRow = page.locator("tbody tr").filter({ hasText: campaignName });
  await expect(actionRow).toBeVisible();
  await expect(actionRow.getByText("Requires action", { exact: true })).toBeVisible();
  await actionRow.getByRole("button", { name: "Details" }).click();
  await expect(details.getByRole("cell", { name: "Manual assist", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();

  await actionRow.getByRole("button", { name: "Package" }).click();
  const packageDialog = page.getByRole("dialog", { name: "Publication package" });
  await expect(packageDialog.getByText(groupDestination)).toBeVisible();
  await expect(packageDialog.getByText(postContent)).toBeVisible();
  await expect(packageDialog.locator('img[alt="tiny.png"]')).toBeVisible();
  await packageDialog.getByLabel("Resolution note").fill("Published manually in the e2e suite.");
  await packageDialog.getByRole("button", { name: "Mark published" }).click();
  await page
    .getByRole("dialog", { name: "Confirm published outcome" })
    .getByRole("button", { name: "Confirm published" })
    .click();
  await expect(packageDialog).toBeHidden();

  await filter.selectOption("PUBLISHED");
  await expect(page.locator("tbody tr").filter({ hasText: campaignName })).toHaveCount(2);

  // 8. History reflects the completed campaign and its activity log.
  await page.goto("/history");
  const historyRow = page.locator("tbody tr").filter({ hasText: campaignName });
  await expect(historyRow).toBeVisible();
  await expect(historyRow.getByText("Completed", { exact: true })).toBeVisible();
  await expect(historyRow.getByRole("cell").nth(3)).toHaveText("2");
  await expect(historyRow.getByRole("cell").nth(4)).toHaveText("2");
  await expect(historyRow.getByRole("cell").nth(5)).toHaveText("0");
  await expect(historyRow.getByRole("cell").nth(6)).toHaveText("0");
  await expect(page.getByText("Target · executed", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Target · resolved", { exact: true }).first()).toBeVisible();
});

test("records failed and unknown Graph outcomes and observes processing", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const token = await apiToken(request);

  const failedUrl = uniquePageUrl("fail400");
  const unknownUrl = uniquePageUrl("server500");
  const slowUrl = uniquePageUrl("slow");

  const failedGroup = await seedGroup(
    request,
    token,
    unique("E2E Failed Page"),
    failedUrl,
    "PAGE"
  );
  const unknownGroup = await seedGroup(
    request,
    token,
    unique("E2E Unknown Page"),
    unknownUrl,
    "PAGE"
  );
  const slowGroup = await seedGroup(request, token, unique("E2E Slow Page"), slowUrl, "PAGE");

  for (const [group, url] of [
    [failedGroup, failedUrl],
    [unknownGroup, unknownUrl],
    [slowGroup, slowUrl],
  ] as const) {
    await seedAccount(request, token, unique(`Account for ${group.name}`), {
      connectionType: "PAGE_TOKEN",
      accessToken: "e2e-page-access-token",
      externalId: pageSlug(url),
    });
  }

  const post = await seedReadyPost(
    request,
    token,
    unique("E2E Outcome Post"),
    "Outcome body text."
  );
  const failedCampaign = await seedCampaign(
    request,
    token,
    unique("E2E Failed Campaign"),
    post.id,
    [failedGroup.id]
  );
  const unknownCampaign = await seedCampaign(
    request,
    token,
    unique("E2E Unknown Campaign"),
    post.id,
    [unknownGroup.id]
  );
  const slowCampaign = await seedCampaign(
    request,
    token,
    unique("E2E Slow Campaign"),
    post.id,
    [slowGroup.id]
  );

  // The slow stub keeps the adapter in flight long enough to observe PROCESSING.
  await waitForTargetStatus(request, token, slowCampaign.id, "PROCESSING");
  await waitForTargetStatus(request, token, failedCampaign.id, "FAILED");
  await waitForTargetStatus(request, token, unknownCampaign.id, "UNKNOWN");
  await waitForTargetStatus(request, token, slowCampaign.id, "PUBLISHED");

  const calls = await stubRequests(request);
  for (const url of [failedUrl, unknownUrl, slowUrl]) {
    expect(calls.some((call) => call.pageId === pageSlug(url) && call.edge === "feed")).toBeTruthy();
  }

  await page.goto("/executions");
  const filter = page.locator("select").first();

  await filter.selectOption("FAILED");
  const failedRow = page.locator("tbody tr").filter({ hasText: failedCampaign.name });
  await expect(failedRow).toBeVisible();
  await expect(failedRow.getByText("Failed", { exact: true })).toBeVisible();
  await expect(failedRow.getByText(/HTTP 400/)).toBeVisible();

  await filter.selectOption("UNKNOWN");
  const unknownRow = page.locator("tbody tr").filter({ hasText: unknownCampaign.name });
  await expect(unknownRow).toBeVisible();
  await expect(unknownRow.getByText("Unknown", { exact: true })).toBeVisible();

  await unknownRow.getByRole("button", { name: "Package" }).click();
  const packageDialog = page.getByRole("dialog", { name: "Publication package" });
  await expect(
    packageDialog.getByText(/Publication outcome is unknown/)
  ).toBeVisible();
  await packageDialog.getByLabel("Resolution note").fill("Checked the stub; nothing was published.");
  await packageDialog.getByRole("button", { name: "Mark failed" }).click();
  await page
    .getByRole("dialog", { name: "Confirm failed outcome" })
    .getByRole("button", { name: "Confirm failed" })
    .click();
  await expect(packageDialog).toBeHidden();

  await filter.selectOption("PUBLISHED");
  await expect(
    page.locator("tbody tr").filter({ hasText: slowCampaign.name })
  ).toBeVisible();
});
