import { expect, test } from "@playwright/test";

import { apiToken, seedGroup } from "../helpers/api";
import { unique, uniqueGroupUrl } from "../helpers/app";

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

test("switches to Spanish immediately, persists it, and preserves authored group names", async ({ page, request }) => {
  const token = await apiToken(request);
  const groupName = unique("E2E User-authored group");
  await seedGroup(request, token, groupName, uniqueGroupUrl());

  await page.goto("/settings");
  await page.getByLabel("Language").selectOption("es");
  await expect(page.getByRole("link", { name: "Grupos" })).toBeVisible();
  await page.getByRole("button", { name: "Guardar configuración", exact: true }).click();
  await expect(page.getByText("Configuración guardada.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Idioma")).toHaveValue("es");
  await expect(page.getByRole("link", { name: "Resumen" })).toBeVisible();

  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Resumen" })).toBeVisible();

  await page.goto("/campaigns");
  await page.getByRole("button", { name: "Mostrar guía de campañas" }).click();
  const guide = page.getByRole("dialog", { name: "Cómo funcionan las campañas" });
  await expect(guide.getByText("Registra tus grupos", { exact: true })).toBeVisible();
  await expect(guide.getByRole("link", { name: "Grupos" })).toBeVisible();

  await page.goto("/groups");
  await expect(page.getByRole("heading", { name: "Grupos" })).toBeVisible();
  await expect(page.getByText(groupName, { exact: true })).toBeVisible();

  await page.goto("/settings");
  await page.getByLabel("Idioma").selectOption("en");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
});

test("adds a session account, checks it and deletes it", async ({ page }) => {
  const accountName = unique("E2E Session");

  await page.goto("/settings");
  await page.getByText("Advanced: add an account manually").click();
  await page.getByLabel("Account name").fill(accountName);
  await page.getByLabel("Connection type").selectOption("SESSION");
  await page.getByRole("button", { name: "Add account" }).click();

  const row = page.locator("tbody tr").filter({ hasText: accountName });
  await expect(row).toBeVisible();
  await expect(row.getByText("Disconnected", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText(/Session-based connections are validated/)).toBeVisible();
  await expect(row.getByText("Unavailable", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Delete" }).click();
  const confirmDialog = page.getByRole("dialog", { name: "Delete account" });
  await expect(confirmDialog.getByText(new RegExp(accountName))).toBeVisible();
  await confirmDialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toBeHidden();
});

test("starts Facebook OAuth without exposing provider credentials", async ({ page }) => {
  const authorizationUrl =
    "https://www.facebook.com/v27.0/dialog/oauth?client_id=public-app-id&redirect_uri=https%3A%2F%2Fapi.example.test%2Fcallback&response_type=code&scope=pages_show_list%2Cpages_read_engagement%2Cpages_manage_posts&state=one-time-state";
  await page.route(/\/accounts\/facebook\/oauth\/authorize$/, async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ authorization_url: authorizationUrl }),
    });
  });
  await page.route("https://www.facebook.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: "Facebook Login mock" });
  });

  await page.goto("/settings");
  await page.getByRole("button", { name: "Connect with Facebook" }).click();
  await expect(page).toHaveURL(/facebook\.com\/v27\.0\/dialog\/oauth/);
  await expect(page).not.toHaveURL(/app-secret|access_token/);
});

test("chooses one Page from multiple OAuth results", async ({ page }) => {
  const sessionId = "123e4567-e89b-42d3-a456-426614174000";
  let selectedPageId: string | undefined;
  await page.route(new RegExp(`/accounts/facebook/oauth/sessions/${sessionId}/pages$`), async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { id: "page-1", name: "First Page" },
        { id: "page-2", name: "Second Page" },
      ]),
    });
  });
  await page.route(
    new RegExp(`/accounts/facebook/oauth/sessions/${sessionId}/connect$`),
    async (route) => {
      selectedPageId = route.request().postDataJSON().page_id as string;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "account-1",
          account_name: "Second Page",
          connection_status: "CONNECTED",
          connection_type: "PAGE_TOKEN",
          external_account_id: "page-2",
          last_checked_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
    }
  );

  await page.goto(`/settings?facebook_oauth=${sessionId}`);
  await expect(page.getByLabel("Facebook Page")).toBeVisible();
  await page.getByLabel("Facebook Page").selectOption("page-2");
  await page.getByRole("button", { name: "Connect selected Page" }).click();
  await expect(page.getByText("Facebook Page connected.")).toBeVisible();
  expect(selectedPageId).toBe("page-2");
});
