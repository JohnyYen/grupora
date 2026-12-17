# Issue #4: Campaign onboarding

## Goal

Make the campaign onboarding guide visible to a newly set-up owner, replayable from the dashboard, and consistently dismissed across sessions and browsers.

## Requirements and acceptance criteria

- An owner arriving at `/overview` after setup sees the guide unless it was explicitly dismissed.
- The guide can be replayed from the dashboard UI after dismissal.
- Dismissal is persisted server-side, scoped to the current tenant, rather than to one browser's local storage.
- Existing campaigns do not implicitly dismiss or complete onboarding.
- Invalid or unavailable legacy browser storage must not break onboarding rendering.
- E2E coverage verifies initial visibility, dismissal, replay, and visibility with existing campaigns.

## Design decisions

- Store `dismissed` in the existing tenant-scoped `app_settings` key/value table. That table already has a unique `(tenant_id, key)` constraint, so this needs no schema migration.
- Expose a small authenticated onboarding API (`GET` current campaign-guide state; `PUT` dismissal state) rather than mixing onboarding into the settings form/API contract.
- Fetch the state from the dashboard's onboarding hook. If the read fails, fail open and show the guide; a dismissal is only considered persisted after the server accepts it.
- Render the automatic guide on both Overview and Campaigns. Add an always-available “Show campaign guide” action on those entry surfaces, opening the existing guide modal. Campaign history is not used to derive state.
- Keep legacy localStorage values irrelevant; onboarding no longer reads or writes localStorage, so malformed/unavailable onboarding storage cannot block the guide.

## Contracts

- `GET /api/onboarding/campaigns` returns `{ "dismissed": boolean }`, defaulting to `false` when unset.
- `PUT /api/onboarding/campaigns` accepts `{ "dismissed": boolean }` and returns the persisted state.
- Both routes require the current tenant context and persist state by tenant; requests cannot select another tenant directly.

## Risks and boundaries

- Dismissal is shared by members of a tenant. This is intentional tenant-level behavior allowed by the issue; a user's browser/session does not control it.
- If the API is unavailable, the guide remains visible and the UI reports that dismissal could not be saved.
- This change does not add a guided tour, alter campaign creation, or change account setup/authentication.

## Traceability

| Requirement | Implementation / proof |
| --- | --- |
| Initial visibility at `/overview` | Dashboard onboarding card; Playwright fresh-state test |
| Replay from UI | Guide action and modal; Playwright dismissal/replay test |
| Cross-session state | Tenant-scoped API and setting; backend persistence test |
| Existing campaigns don't hide guide | Remove campaign-count completion; Playwright existing-campaign test |
| Browser storage resilience | No onboarding localStorage dependency; Playwright malformed legacy-value test |
