# Extension-assisted publishing (EAP)

Status: approved by the owner (2026-12-18). Integration branch: `develop`.

## Goal

A Chrome extension (Manifest V3) that publishes scheduled Grupora posts to Facebook
groups using the owner's own logged-in browser session. Execution is **unattended**
(no per-post human confirmation) and may **only run while the browser is open**; there is
no cloud or server-side session.

## Non-goals

- Storing or exporting the Facebook password or session cookies. Never.
- Solving or bypassing CAPTCHAs, checkpoints or security interstitials.
- Changing the official Pages path (`official_graph` adapter stays as is).
- Server-side session automation or a hosted browser.

## Risk statement

Meta does not authorize automating actions outside its Platform APIs while logged in
(Terms of Service §3.2.3; Automated Data Collection policy). The owner's Facebook
account is the asset at risk, and Meta can restrict accounts on behavioral signals
alone. The owner explicitly accepted this risk; the feature is opt-in, shows the
warning in the UI, and ships with the guardrails below.

## Guardrails (mandatory)

- Stop immediately on a checkpoint, automated-behavior warning or rate-limit
  interstitial: report the target as `requires_action` with a reason and set a queue
  cooldown. Never attempt to continue through it.
- Humanized pacing: randomized delay between groups (default 30-120 s), configurable
  per-hour and per-day caps, one post per group per run.
- `UNKNOWN` outcomes are never retried automatically.
- Device tokens are hashed at rest, tenant/user scoped and revocable from Settings.
- The extension never stores Facebook credentials; it only uses the live session.

## Backend domain model

- `extension_devices`: tenant, user, name, `token_hash`, `last_seen_at`, `revoked_at`.
- `extension_pairing_codes`: `code_hash`, tenant, user, expiry, consumed timestamp.
- `extension_claims`: unique `target_id`, `device_id`, `lease_expires_at`,
  `report_status`, `report_reason`, `reported_at`.
- Per-tenant extension settings: `enabled`, `max_per_hour`, `max_per_day`,
  `min_delay_s`, `max_delay_s`, `cooldown_until`.

## State machine

`SCHEDULED` -> when due, the `extension_assist` adapter runs:

- Extension online (heartbeat < 60 s): the job becomes claimable and the target stays
  `REQUIRES_ACTION` with an instruction saying the extension will publish it.
- Extension offline: the target remains `REQUIRES_ACTION` (claimable when the
  extension comes back). It is **never** marked FAILED just for being offline.

The extension claims the job (15-minute lease, never renewed: asking for work while a claim is active retires it as `UNKNOWN`) -> `PROCESSING`:

- Report `published` -> `PUBLISHED`.
- Report `failed(reason)` -> `FAILED` (manual retry per existing policy).
- Report `timeout` -> `UNKNOWN`: the submit may already have happened, so the
  outcome is unverifiable and needs a human; never auto-retried.
- Lease expired with no report -> `UNKNOWN`; never auto-retried.
- Checkpoint/warning/requires_action -> `requires_action(reason)` plus queue
  cooldown; the remaining targets wait.

## API contracts (`/api/extension`)

- `POST /api/settings/extension/pairing-codes` (owner auth) -> `{code, expires_at}`
- `GET /api/settings/extension`, `PATCH /api/settings/extension` (owner auth) -> opt-in,
  caps, delays and the current cooldown
- `POST /api/extension/pair` `{code, device_name}` -> `{device_token}` (single use)
- `GET /api/extension/devices`, `DELETE /api/extension/devices/{id}` (owner auth)
- `POST /api/extension/heartbeat` -> presence plus effective caps
- `POST /api/extension/jobs/claim` -> job `{target_id, group:{id,name,url}, post:{text, media[]}}` or 204
- `GET /api/extension/jobs/{target_id}/media/{media_id}` -> media bytes
- `POST /api/extension/jobs/{target_id}/report` -> `{outcome, reason?}` with
  `outcome` in `PUBLISHED | FAILED | CHECKPOINT | TIMEOUT | REQUIRES_ACTION`

Device endpoints authenticate with `Bearer <device_token>` and are rate-limited;
the unauthenticated `pair` endpoint is rate-limited per client address.

## Extension package (`extension/`)

Manifest V3, dependency-light:

- Service worker: pairing, heartbeat every 30 s, claim loop, result reporting.
- Content script scoped to `facebook.com/groups/*`: open the group, fill the composer,
  attach media through the file input with `DataTransfer`, submit, and detect
  success/failure/checkpoint with a per-job timeout.
- Popup/options: pairing code, API base URL (default `http://localhost:8000/api`),
  status, caps. The device token lives only in `chrome.storage.local`.

## Frontend (Settings)

"Browser extension" card: opt-in toggle with the risk warning, pairing code
generation, connected devices with revoke, and caps. English/Spanish i18n following
the existing conventions.

## Branch strategy

- `develop`: integration branch.
- One branch/worktree per task from `develop`: `feat/eap-backend`,
  `feat/eap-extension`, `feat/eap-frontend`, `test/eap-e2e`, `docs/eap-spec`.
- Merge order: spec -> backend -> extension -> frontend -> e2e -> docs.

## Task breakdown

| # | Task | Thread role | Depends on |
|---|------|-------------|------------|
| T0 | This spec | PM | - |
| T1 | Backend: adapter, models, migration, API, pytest | dev | T0 |
| T2 | Extension package MV3 plus unit tests against a fake page | dev | T0 (spec contracts) |
| T3 | Frontend Settings plus i18n plus typecheck/build | dev | T0 (spec contracts) |
| T4 | E2E: chromium with the loaded extension against a fake group page, SQLite backend | dev/QA | T1, T2, T3 |
| T5 | Docs: README, install guide, risk page | dev | T1-T4 |

## Acceptance criteria

- A scheduled target is published without human confirmation while the browser is
  open, and is not dispatched while it is closed.
- Expired lease -> `UNKNOWN`; checkpoint -> stop plus cooldown.
- Backend pytest green on SQLite; frontend typecheck/build green; e2e against a local
  fake group page (never facebook.com).
- Devices are revocable from Settings.
