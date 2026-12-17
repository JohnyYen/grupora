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
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(page.getByText("Configuración guardada.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Idioma")).toHaveValue("es");
  await expect(page.getByRole("link", { name: "Resumen" })).toBeVisible();

  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Resumen" })).toBeVisible();

  await page.addInitScript(() => localStorage.removeItem("grupora.onboarding.campaigns.v1"));
  await page.goto("/campaigns");
  await page.getByRole("button", { name: "Cómo funciona" }).click();
  const guide = page.getByRole("dialog", { name: "Cómo funcionan las campañas" });
  await expect(guide.getByText("Registrá tus grupos", { exact: true })).toBeVisible();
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
