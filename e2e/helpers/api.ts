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

/** Logs in as the owner through the API and returns the JWT. */
export async function apiToken(request: APIRequestContext): Promise<string> {
  const response = await request.post(`${API_URL}/auth/login`, { data: OWNER });
  if (!response.ok()) {
    throw new Error(`Login failed: ${response.status()} ${await response.text()}`);
  }
  const payload = (await response.json()) as { access_token: string };
  return payload.access_token;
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
  url: string
): Promise<Group> {
  return api<Group>(request, token, "POST", "/groups", {
    name,
    url,
    target_kind: "GROUP",
    categories: ["e2e"],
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
