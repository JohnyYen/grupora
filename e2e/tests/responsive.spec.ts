import { expect, test } from "@playwright/test";

const MAIN_PAGES = [
  { path: "/overview", heading: "Overview" },
  { path: "/groups", heading: "Groups" },
  { path: "/posts", heading: "Posts" },
  { path: "/campaigns", heading: "Campaigns" },
  { path: "/calendar", heading: "Calendar" },
  { path: "/executions", heading: "Executions" },
  { path: "/history", heading: "History" },
  { path: "/settings", heading: "Settings" },
];

test.describe("desktop smoke", () => {
  for (const { path, heading } of MAIN_PAGES) {
    test(`renders ${path} with a single page title`, async ({ page }) => {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: heading, level: 1, exact: true })
      ).toBeVisible();
      await expect(page.locator("#main-content")).toBeVisible();
    });
  }
});

test.describe("desktop sidebar collapse", () => {
  test("collapses to an icon rail and still navigates", async ({ page }) => {
    await page.goto("/overview");
    const shell = page.locator(".shell");
    const nav = page.locator("#app-sidebar");

    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(shell).toHaveClass(/sidebar-collapsed/);
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await nav.getByRole("link", { name: "Groups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Groups", level: 1 })).toBeVisible();
  });
});

test.describe("keyboard & a11y", () => {
  test("skip link is first in the app shell and moves focus to main content", async ({
    page,
  }) => {
    await page.goto("/overview");
    // Wait for the authenticated shell before testing tab order.
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();

    // Structurally, the skip link is the first focusable element of the app shell.
    // (The Next.js dev overlay may precede it in dev, so tab order loops below.)
    const firstInShell = await page.evaluate(() => {
      const shell = document.querySelector(".shell");
      return shell?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.textContent?.trim();
    });
    expect(firstInShell).toBe("Skip to content");

    // Keyboard-reachable, then activating it moves focus into main content.
    const skip = page.getByRole("link", { name: "Skip to content" });
    for (let i = 0; i < 5; i++) {
      if (await skip.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("modal traps focus and restores it on Escape", async ({ page }) => {
    await page.goto("/groups");
    const newGroup = page.getByRole("button", { name: "New group" });
    await newGroup.click();

    const dialog = page.getByRole("dialog", { name: "Register group" });
    await expect(dialog).toBeVisible();
    const focusedInDialog = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusedInDialog).toBeTruthy();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(newGroup).toBeFocused();
  });
});

test.describe("mobile drawer", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens the drawer, navigates, and closes on route change", async ({ page }) => {
    await page.goto("/overview");
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();

    const menuButton = page.getByRole("button", { name: "Open navigation menu" });
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(menuButton).toHaveAttribute("aria-expanded", "true");

    const drawer = page.locator(".sidebar");
    await expect(drawer).toHaveClass(/open/);

    await drawer.getByRole("link", { name: "Groups", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Groups", level: 1 })).toBeVisible();
    await expect(drawer).not.toHaveClass(/open/);
  });

  test("closes the drawer with Escape and restores focus", async ({ page }) => {
    await page.goto("/overview");
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
    const menuButton = page.getByRole("button", { name: "Open navigation menu" });
    await menuButton.click();

    const drawer = page.locator(".sidebar");
    await expect(drawer).toHaveClass(/open/);

    await page.keyboard.press("Escape");
    await expect(drawer).not.toHaveClass(/open/);
    await expect(menuButton).toBeFocused();
  });
});
