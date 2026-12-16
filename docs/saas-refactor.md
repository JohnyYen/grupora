# Grupora SaaS refactor

Status: design accepted for phase 1. This document records the decisions, the data-model
impact and the migration path from the current single-owner installation to a multi-tenant
SaaS. It also defines what stays self-hosted.

## 1. Context and goals

Today Grupora is a self-hosted app with one owner account. Every row is owned by that user
(`user_id`), and the setup endpoint closes after the first account.

Goal: sell Grupora as a monthly subscription while keeping the self-hosted installation
working. Phase 1 must deliver:

- multiple users with per-user login and roles;
- tenant scoping of groups, posts, campaigns, executions, accounts, settings and history;
- a subscription skeleton: plans, per-tenant subscription state, billing endpoints and a
  signed webhook;
- incremental migrations that preserve existing data.

Non-goals for phase 1: real Stripe keys in this repository, payment UI polish, seat-based
billing, invitations, email delivery, subscription enforcement on every endpoint.

## 2. Tenancy model

**Decision: `tenants` + `memberships` (organization-capable), not user-as-tenant.**

```
users 1 ── * memberships * ── 1 tenants 1 ── 1 subscriptions
                              tenants 1 ── * (groups, posts, campaigns, ...)
```

- A tenant is the billing and data-isolation boundary.
- A membership links a user to a tenant with a role: `OWNER`, `ADMIN`, `MEMBER`.
- Phase 1 creates exactly one tenant per signup, with the creator as `OWNER`. The model
  already supports several members, which is what the SaaS product needs next.

Tradeoffs:

| Option | Pros | Cons |
| --- | --- | --- |
| User as tenant (add `tenant_id = user_id`) | Smallest migration, no join | Every shared-workspace feature later needs another migration; billing is tied to a person |
| Tenant + membership (chosen) | Teams, roles, transfers, one subscription per workspace | One extra join on every request; membership resolution in auth |
| Tenant only, single owner | Simple | No roles, no path to teams |

Roles live on the membership, not on the user: the same person can be `OWNER` of their own
workspace and `MEMBER` of another. `users` is the global identity table.

## 3. Data model impact

`tenant_id` (FK `tenants.id`, indexed, `ON DELETE CASCADE`) is added to:
`facebook_groups`, `posts`, `campaigns`, `campaign_targets`, `publishing_executions`,
`facebook_accounts`, `app_settings`, `activity_logs`.

- `user_id` is **kept** as creator/actor (audit), but it is no longer the isolation key.
  Queries, uniqueness rules and exports scope by `tenant_id`.
- `campaign_targets` and `publishing_executions` get a direct `tenant_id` (backfilled from
  their campaign) so execution listings and the worker do not depend on a join for scope.
- Uniqueness changes:
  - `facebook_groups (user_id, normalized_url)` → `(tenant_id, normalized_url)`;
  - `app_settings (user_id, key)` → `(tenant_id, key)`.
- `media_assets` stay scoped through their post; `campaign_targets` through their campaign.
- `users` gains `display_name` and `is_active`.

## 4. Authentication and authorization

- `POST /auth/setup` remains the first-run bootstrap: it creates the first user, their tenant
  and an `OWNER` membership. It still closes after the first account.
- `POST /auth/register` exists only in SaaS mode (`GRUPORA_DEPLOYMENT_MODE=saas`): it creates a
  user, a tenant and an `OWNER` membership. Self-hosted returns 403.
- Login is per user; JWTs carry `sub` (user id) and, when known, `tid` (tenant id). The request
  dependency resolves the tenant from `tid` or from the oldest active membership, and verifies
  the membership on every request.
- Role checks are dependencies (`TenantAdmin` = owner/admin) applied to billing mutations.
- Self-hosted stays single-owner by policy; the schema does not need a special tenant because
  setup produces a normal tenant with one owner.

## 5. Billing

**Decision: Stripe as the default provider behind a `BillingGateway` interface.**

```
Plan 1 ── * Subscription * ── 1 Tenant
BillingEvent (provider, external_id)  -- idempotency ledger
```

- `plans`: `code`, `name`, `price_cents`, `currency`, `interval`, `features`, provider price
  ids. Seeded plans: `self_hosted` (0), `starter`, `pro`, `scale`.
- `subscriptions`: one current row per tenant, with status (`TRIALING`, `ACTIVE`, `PAST_DUE`,
  `CANCELED`, `INCOMPLETE`, `PAUSED`), plan, provider ids, period, trial end and
  `cancel_at_period_end`.
- `billing_events`: unique `(provider, external_id)`; the webhook is idempotent.
- Gateway interface: `create_checkout_session`, `create_portal_session`,
  `verify_webhook`, `cancel_subscription`. Implementations: `mock` (default, fully local)
  and `stripe` (HMAC-SHA256 webhook verification compatible with Stripe's
  `Stripe-Signature: t=...,v1=...`; checkout calls the Stripe REST API only when
  `GRUPORA_STRIPE_SECRET_KEY` is set). MercadoPago plugs in later as another implementation;
  no core code changes.
- The webhook is `POST /billing/webhook/{provider}`, unauthenticated but signature-verified
  with a timestamp tolerance, and deduplicated by event id.
- `GRUPORA_BILLING_ENFORCEMENT` defaults to `false`: phase 1 records state but does not block
  product endpoints. Enforcement is phase 3.

Tradeoffs:

| Option | Pros | Cons |
| --- | --- | --- |
| Stripe only, direct calls | Fastest | MercadoPago/LatAm later means rewriting call sites |
| Gateway interface + Stripe (chosen) | Provider swap is one module; mock keeps tests offline | Slight indirection |
| MercadoPago first | Strong in Argentina | Weaker subscription tooling for a global SaaS |

## 6. Self-hosted compatibility

`GRUPORA_DEPLOYMENT_MODE` defaults to `self_hosted`:

- setup/login behave as before;
- the tenant gets the free `self_hosted` plan with an `ACTIVE` subscription and no period end;
- `/auth/register` is disabled;
- no billing enforcement.

In `saas` mode the same code path creates a trial subscription on the default plan
(`GRUPORA_DEFAULT_PLAN_CODE`, 14 days by default) and registration is enabled. Existing
installations are migrated to a tenant with an `ACTIVE` self-hosted subscription, so they keep
working without an operator action.

## 7. Migration plan

Phase 0 (this document): decisions and tradeoffs.

Phase 1 (implemented in this change):
1. Migration `saas_tenancy_and_billing`: create tenants, memberships, plans, subscriptions and
   billing events; backfill one owner tenant per existing user; add and backfill `tenant_id`;
   swap unique constraints; give every existing tenant a self-hosted subscription.
2. Tenancy module and `TenantContext` dependency; role checks.
3. Auth: setup creates the first owner, registration in SaaS mode, tenant claim in JWT.
4. Tenant scoping in repositories, services, routers, overview, history and the publishing
   engine.
5. Billing skeleton with mock and Stripe gateways, signed webhook and idempotency.
6. Tests: existing suite plus tenant isolation and billing webhook tests.

Phase 2: member invitations, tenant switcher, per-tenant accounts UI, billing page, email.
Phase 3: enforce subscription state on product endpoints, usage limits per plan, dunning.
Phase 4: real Stripe products/prices, customer portal, MercadoPago gateway, tax handling.
Phase 5: operational readiness: webhook retries, audit export, data deletion on cancel.

## 8. Risks and open questions

- **Cross-tenant leaks** are the main risk: every repository filter must use `tenant_id`.
  Tests cover isolation for the core entities; code review must treat `user_id` filters as
  bugs.
- The scheduler is global and ticks all tenants. Fairness and per-tenant concurrency limits
  are a phase 3 concern.
- A user with several tenants needs an explicit tenant switch; phase 1 resolves the `tid`
  claim or the oldest membership.
- Pricing, trials and plan limits are product decisions still owned by the founder.
- Webhook authenticity depends on `GRUPORA_BILLING_WEBHOOK_SECRET`; it must be rotated and
  never committed.
