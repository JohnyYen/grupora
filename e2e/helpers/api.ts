import { expect, type APIRequestContext } from "@playwright/test";

import { API_URL, OWNER } from "./app";

export interface Group {
  id: string;
  name: string;
  normalized_url: string;
  status: "ACTIVE" | "INACTIVE";
}

export interface Post {
  id: string;
  title: string;
  content: string;
  status: "DRAFT" | "READY" | "ARCHIVED";
  media: { id: string; file_name: string }[];
}

export interface Target {
  id: string;
  campaign_id: string;
  status: string;
  group_snapshot: { name?: string; url?: string };
}

export interface TargetPage {
  items: Target[];
  total: number;
}

export interface Campaign {
  id: string;
  name: string;
  status: string;
  targets: Target[];
}

export interface CampaignPage {
  items: Campaign[];
  total: number;
}

export interface Account {
  id: string;
  account_name: string;
  connection_status: string;
  connection_type: string;
  external_account_id: string | null;
}

export interface CampaignOnboardingState {
  dismissed: boolean;
}

export interface Contact {
  id: string;
  name: string;
  email: string | null;
  source: string;
  status: string;
}

export interface Appointment {
  id: string;
  contact_id: string;
  scheduled_at: string;
  timezone: string;
  status: string;
}

export async function seedContact(
  request: APIRequestContext,
  token: string,
  name: string,
  email?: string
): Promise<Contact> {
  return api<Contact>(request, token, "POST", "/crm/contacts", {
    name,
    email: email ?? null,
    source: "MANUAL",
  });
}

export async function seedAppointment(
  request: APIRequestContext,
  token: string,
  contactId: string,
  scheduledAt: string,
  timezone = "UTC"
): Promise<Appointment> {
  return api<Appointment>(
    request,
    token,
    "POST",
    `/crm/contacts/${contactId}/appointments`,
    { scheduled_at: scheduledAt, timezone }
  );
}

let cachedToken: string | undefined;

/**
 * Logs in as the owner through the API and returns the JWT.
 *
 * The token is cached per worker process: the API limits sign-in attempts
 * (10 per 5 minutes per IP), so logging in again for every test would trip
 * the limiter halfway through the suite.
 */
export async function apiToken(request: APIRequestContext): Promise<string> {
  if (cachedToken) return cachedToken;
  const response = await request.post(`${API_URL}/auth/login`, { data: OWNER });
  if (!response.ok()) {
    throw new Error(`Login failed: ${response.status()} ${await response.text()}`);
  }
  const payload = (await response.json()) as { access_token: string };
  cachedToken = payload.access_token;
  return cachedToken;
}

export async function api<T>(
  request: APIRequestContext,
  token: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  data?: unknown
): Promise<T> {
  const response = await request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  if (!response.ok()) {
    throw new Error(`${method} ${path} failed: ${response.status()} ${await response.text()}`);
  }
  if (response.status() === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function seedGroup(
  request: APIRequestContext,
  token: string,
  name: string,
  url: string,
  targetKind: "GROUP" | "PAGE" = "GROUP"
): Promise<Group> {
  return api<Group>(request, token, "POST", "/groups", {
    name,
    url,
    target_kind: targetKind,
    categories: ["e2e"],
  });
}

export async function seedAccount(
  request: APIRequestContext,
  token: string,
  accountName: string,
  options: {
    connectionType?: "SESSION" | "PAGE_TOKEN";
    accessToken?: string;
    externalId?: string;
  } = {}
): Promise<Account> {
  return api<Account>(request, token, "POST", "/accounts", {
    account_name: accountName,
    connection_type: options.connectionType ?? "SESSION",
    access_token: options.accessToken ?? null,
    external_account_id: options.externalId ?? null,
  });
}

export async function seedPost(
  request: APIRequestContext,
  token: string,
  title: string,
  content: string
): Promise<Post> {
  return api<Post>(request, token, "POST", "/posts", { title, content });
}

export async function seedReadyPost(
  request: APIRequestContext,
  token: string,
  title: string,
  content: string
): Promise<Post> {
  const post = await seedPost(request, token, title, content);
  return api<Post>(request, token, "PATCH", `/posts/${post.id}`, { status: "READY" });
}

export async function seedCampaign(
  request: APIRequestContext,
  token: string,
  name: string,
  postId: string,
  groupIds: string[]
): Promise<Campaign> {
  return api<Campaign>(request, token, "POST", "/campaigns", {
    name,
    post_id: postId,
    group_ids: groupIds,
    scheduled_at: new Date().toISOString(),
    timezone: "UTC",
  });
}

export async function setCampaignOnboardingDismissed(
  request: APIRequestContext,
  token: string,
  dismissed: boolean
): Promise<CampaignOnboardingState> {
  return api<CampaignOnboardingState>(request, token, "PUT", "/onboarding/campaigns", {
    dismissed,
  });
}

/** Waits until the scheduler has processed the target into `status`. */
export async function waitForTargetStatus(
  request: APIRequestContext,
  token: string,
  campaignId: string,
  status: string
): Promise<Target> {
  let target: Target | undefined;
  await expect
    .poll(
      async () => {
        const page = await api<TargetPage>(
          request,
          token,
          "GET",
          `/executions/targets?campaign_id=${campaignId}`
        );
        target = page.items[0];
        return target?.status;
      },
      { timeout: 30_000, message: `target of campaign ${campaignId} should reach ${status}` }
    )
    .toBe(status);
  if (!target) throw new Error("target not found");
  return target;
}

/** Waits until the target whose destination snapshot is `groupName` reaches `status`. */
export async function waitForTargetStatusByName(
  request: APIRequestContext,
  token: string,
  campaignId: string,
  groupName: string,
  status: string,
  timeout = 30_000
): Promise<Target> {
  let target: Target | undefined;
  await expect
    .poll(
      async () => {
        const page = await api<TargetPage>(
          request,
          token,
          "GET",
          `/executions/targets?campaign_id=${campaignId}`
        );
        target = page.items.find((item) => item.group_snapshot.name === groupName);
        return target?.status;
      },
      {
        timeout,
        message: `target for "${groupName}" in campaign ${campaignId} should reach ${status}`,
      }
    )
    .toBe(status);
  if (!target) throw new Error(`target for ${groupName} not found`);
  return target;
}

/** Finds a campaign by its (unique) name through the campaigns API. */
export async function findCampaignByName(
  request: APIRequestContext,
  token: string,
  name: string
): Promise<Campaign> {
  const page = await api<CampaignPage>(request, token, "GET", "/campaigns?page_size=100");
  const campaign = page.items.find((item) => item.name === name);
  if (!campaign) throw new Error(`campaign "${name}" not found`);
  return campaign;
}

export async function resolveTarget(
  request: APIRequestContext,
  token: string,
  targetId: string,
  outcome: "PUBLISHED" | "FAILED",
  note = "resolved from the e2e suite"
): Promise<void> {
  await api(request, token, "POST", `/executions/targets/${targetId}/resolve`, {
    outcome,
    note,
  });
}
