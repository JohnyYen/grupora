# Issue #11: Discoverable post status changes

## Goal

Make post status changes clear and directly available from the Posts list while preserving the existing edit workflow.

## Binding acceptance criteria

- From `/posts`, users can find an explicit status-changing control without guessing to open Edit.
- Changing a status updates the table badge, persists through `PATCH /api/posts/{id}`, and remains after reload.
- The edit modal clearly labels its save action and explains Draft, Ready, and Archived.
- The create flow says new posts start as Draft, unless creation-time status selection is implemented.
- Status controls have accessible names, loading/disabled feedback, and visible error handling; Playwright covers list and modal status changes.
- Status filters and pagination continue to work, and the list reloads after changes.

## Design and contracts

- Keep the existing authenticated `PATCH /api/posts/{id}` contract; the list control sends only `{ status }`, so status updates cannot overwrite unsaved content.
- Keep the status badge in the table and add a native status select beside it, with an accessible per-post label. Disable it while that row is saving, announce progress, and show success/error feedback through the existing notice component.
- Reload the current filtered/paginated list after a successful update. If a changed post no longer matches a status filter, it may disappear from that filtered view; existing page correction remains in effect.
- In Edit, retain the Status field, rename the action to “Save changes,” and explain: Draft is work in progress, Ready is approved for scheduling, and Archived is no longer active.
- In New post, visibly state that new posts start as Draft and should be marked Ready once approved for scheduling. Do not add a backend field or change creation semantics.
- Keep all strings in the existing English style; do not touch locale files or backend behavior.

## Risks and boundaries

- The list control and modal share a status endpoint but have different payloads: list changes send only status; modal saves its full edited values.
- A status-filtered list can lose a row immediately after a valid status change. That is expected filter behavior, not a failed save.
- No schema/API changes, new-post status selection, or unrelated UX/i18n work is included.

## Delivery plan and traceability

| Work unit | Done predicate | Evidence |
| --- | --- | --- |
| Add explicit list control and feedback | Each row shows current badge and accessible status select; saves are disabled/announced; failures remain visible | Playwright status update and forced API error; frontend lint/typecheck |
| Clarify modal and creation status | Edit uses “Save changes” and status descriptions; New post explains Draft default | Playwright assertions; frontend build |
| Verify full integration | Existing filters/pagination remain intact; successful list change persists after reload | Posts E2E on disposable PostgreSQL; full `scripts/check.sh --all` if environment supports it |
| Deliver branch | One conventional commit, pushed feature branch, one PR against `main` closing #11 | Git status/head and PR URL |
