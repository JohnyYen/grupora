import { expect, test } from "@playwright/test";

import { apiToken, seedAppointment, seedContact } from "../helpers/api";
import { unique } from "../helpers/app";

test("creates a contact and marks it converted", async ({ page }) => {
  const name = unique("E2E Contact");

  await page.goto("/contacts");
  await page.getByRole("button", { name: "New contact" }).click();

  const dialog = page.getByRole("dialog", { name: "New contact" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Email").fill(`${Date.now()}@example.com`);
  await dialog.getByLabel("Source", { exact: true }).selectOption("FORM");
  await dialog.getByRole("button", { name: "Create contact" }).click();

  await expect(dialog).toBeHidden();

  const row = page.locator("tbody tr").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row.getByText("New", { exact: true })).toBeVisible();
  await expect(row.getByText("Form", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit contact" });
  await editDialog.getByLabel("Status", { exact: true }).selectOption("CONVERTED");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(editDialog).toBeHidden();

  await expect(row.getByText("Converted", { exact: true })).toBeVisible();
});

test("schedules an appointment and completes it", async ({ page, request }) => {
  const token = await apiToken(request);
  const contact = await seedContact(request, token, unique("E2E Cita"));

  await page.goto("/appointments");
  await page.getByRole("button", { name: "New appointment" }).click();

  const dialog = page.getByRole("dialog", { name: "New appointment" });
  await dialog.getByLabel("Contact").selectOption({ label: contact.name });
  await dialog.getByRole("button", { name: "Schedule" }).click();
  await expect(dialog).toBeHidden();

  await page.getByLabel("Search appointments").fill(contact.name);
  const row = page.locator("tbody tr").filter({ hasText: contact.name });
  await expect(row).toBeVisible();
  await expect(row.getByText("Scheduled", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Complete" }).click();
  await expect(row.getByText("Completed", { exact: true })).toBeVisible();
});

test("shows appointment status transitions from the API state", async ({ page, request }) => {
  const token = await apiToken(request);
  const contact = await seedContact(request, token, unique("E2E Transición"));
  await seedAppointment(request, token, contact.id, "2031-05-01T10:00:00", "UTC");

  await page.goto("/appointments");
  await page.getByLabel("Search appointments").fill(contact.name);
  const row = page.locator("tbody tr").filter({ hasText: contact.name });
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(row.getByText("Cancelled", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Rebook" }).click();
  await expect(row.getByText("Scheduled", { exact: true })).toBeVisible();
});
