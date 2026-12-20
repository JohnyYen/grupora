import { expect, test, type Page } from "@playwright/test";

import { OWNER } from "../helpers/app";

test.use({ storageState: { cookies: [], origins: [] } });

/** The toggle that belongs to one labelled password field. */
function toggleFor(page: Page, field: string) {
  return page
    .locator(".password-field")
    .filter({ has: page.getByLabel(field, { exact: true }) })
    .locator("button.password-toggle");
}

test("login password toggle switches the input type in both directions", async ({ page }) => {
  await page.goto("/login");

  const password = page.getByLabel("Password", { exact: true });
  await password.fill("s3cret-value");
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("s3cret-value");

  const show = page.getByRole("button", { name: "Show password" });
  await expect(show).toBeVisible();
  await expect(show).toHaveAttribute("aria-pressed", "false");

  await show.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("s3cret-value");
  await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();

  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("s3cret-value");
  await expect(page.getByRole("button", { name: "Show password" })).toBeVisible();
});

test("the toggle is keyboard operable and survives a failed submit", async ({ page }) => {
  await page.goto("/login");

  const password = page.getByLabel("Password", { exact: true });
  await page.getByLabel("Email").fill(OWNER.email);
  await password.fill("definitely-wrong");

  await page.getByRole("button", { name: "Show password" }).focus();
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "text");

  await page.keyboard.press("Space");
  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();

  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
});

test("setup password fields share the same persistent toggle", async ({ page }) => {
  await page.goto("/setup");

  await expect(page.locator("button.password-toggle")).toHaveCount(2);

  const confirm = page.getByLabel("Confirm password");
  const confirmToggle = toggleFor(page, "Confirm password");
  await confirm.fill("abcdefgh");

  await confirmToggle.click();
  await expect(confirm).toHaveAttribute("type", "text");
  await expect(confirmToggle).toHaveAttribute("aria-pressed", "true");

  await confirmToggle.click();
  await expect(confirm).toHaveAttribute("type", "password");
  await expect(confirmToggle).toBeVisible();
});
