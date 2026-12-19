import { expect, type Page } from "@playwright/test";

const API_PORT = Number(process.env.E2E_API_PORT ?? 8010);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3010);
const GRAPH_STUB_PORT = Number(process.env.E2E_GRAPH_STUB_PORT ?? 8020);

export const API_URL = `http://localhost:${API_PORT}/api`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const GRAPH_STUB_URL = `http://127.0.0.1:${GRAPH_STUB_PORT}`;

export const OWNER = {
  email: "owner@example.com",
  password: "e2e-owner-password",
};

export const TOKEN_KEY = "grupora.token";

let sequence = 0;

/** Unique, human readable name so specs can run against a shared database. */
export function unique(prefix: string): string {
  sequence += 1;
  return `${prefix} ${Date.now()}-${sequence}`;
}

/** A unique numeric Facebook group id for a fake destination. */
export function uniqueGroupUrl(): string {
  sequence += 1;
  return `https://www.facebook.com/groups/${Date.now()}${sequence}`;
}

/** `datetime-local` value one hour in the future (the browser runs in UTC). */
export function nowAsDateTimeLocal(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16);
}

export async function loginViaUi(
  page: Page,
  email = OWNER.email,
  password = OWNER.password
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/overview/);
}
