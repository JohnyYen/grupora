import { expect, test } from "@playwright/test";

import {
  api,
  apiToken,
  seedGroup,
  seedPost,
  setCampaignOnboardingDismissed,
} from "../helpers/api";
import { loginViaUi, unique, uniqueGroupUrl, WEB_URL } from "../helpers/app";

test("shows the campaign guide on overview for a fresh workspace", async ({ page, request }) => {
  const token = await apiToken(request);
  await setCampaignOnboardingDismissed(request, token, false);

  await page.goto("/overview");
  const guideTitle = page.getByRole("heading", { name: "Getting started with campaigns" });
  await expect(guideTitle).toBeVisible();

  await page.evaluate(() =>
    localStorage.setItem("grupora.onboarding.campaigns.v1", "{malformed-json")
  );
  await page.reload();
  await expect(guideTitle).toBeVisible();

  await page.addInitScript(() => {
    const originalGetItem = Storage.prototype.getItem;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) {
      if (key === "grupora.onboarding.campaigns.v1") {
        throw new DOMException("Storage access denied", "SecurityError");
      }
      return originalGetItem.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === "grupora.onboarding.campaigns.v1") {
        throw new DOMException("Storage access denied", "SecurityError");
      }
      return originalSetItem.call(this, key, value);
    };
  });
  await page.reload();
  await expect(guideTitle).toBeVisible();
});

test("dismisses the guide and makes it replayable across browser sessions", async ({
  page,
  request,
  browser,
}) => {
  const token = await apiToken(request);
  await setCampaignOnboardingDismissed(request, token, false);

  await page.goto("/overview");
  const guideTitle = page.getByRole("heading", { name: "Getting started with campaigns" });
  await expect(guideTitle).toBeVisible();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(guideTitle).toBeHidden();

  await page.reload();
  await expect(guideTitle).toBeHidden();
  await page.getByRole("button", { name: "Show campaign guide" }).click();
  const guideModal = page.getByRole("dialog", { name: "How campaigns work" });
  await expect(guideModal).toBeVisible();
  await expect(guideModal.getByText("Register your groups")).toBeVisible();
  await guideModal.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(guideTitle).toBeHidden();

  await page.getByRole("button", { name: "Sign out" }).click();
  await loginViaUi(page);
  await expect(guideTitle).toBeHidden();

  const otherContext = await browser.newContext({
    storageState: await page.context().storageState(),
  });
  try {
    const otherPage = await otherContext.newPage();
    await otherPage.goto(`${WEB_URL}/overview`);
    await expect(
      otherPage.getByRole("heading", { name: "Getting started with campaigns" })
    ).toBeHidden();
  } finally {
    await otherContext.close();
  }
});

test("existing campaigns do not implicitly dismiss the guide", async ({ page, request }) => {
  const token = await apiToken(request);
  await setCampaignOnboardingDismissed(request, token, false);
  const group = await seedGroup(request, token, unique("Onboarding Group"), uniqueGroupUrl());
  const post = await seedPost(request, token, unique("Onboarding Post"), "Guide test content.");
  await api(request, token, "PATCH", `/posts/${post.id}`, { status: "READY" });
  await api(request, token, "POST", "/campaigns", {
    name: unique("Existing Onboarding Campaign"),
    post_id: post.id,
    group_ids: [group.id],
    scheduled_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    timezone: "UTC",
  });

  await page.goto("/campaigns");
  await expect(page.getByRole("heading", { name: "Getting started with campaigns" })).toBeVisible();
});
