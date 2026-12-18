# Issue #12: CRM-lite (contacts/leads and appointments)

## Goal

Add a lightweight lead/contact and appointment tracking module so the owner can record who
contacted them, where the contact came from (campaign/post/group/target), and which appointments
were booked — with tenant isolation, activity history, dashboard metrics, and CSV/JSON export,
consistent with the rest of the app.

## Requirements and acceptance criteria (binding)

- Owner can create/edit/delete contacts and attach them to a campaign/group/post for source attribution.
- Owner can create appointments linked to contacts with timezone-aware dates and update their status.
- Lists support search/filtering/pagination; data is tenant-isolated and recorded in activity history.
- Dashboard shows at least: contacts count, appointments scheduled, and conversion metrics by campaign/source.
- Export (CSV/JSON) includes contacts and appointments.
- Tests cover CRUD, attribution, tenant isolation, appointment status transitions, and export.
- Docs/PRD/feature-map updated with the new module and explicit limitations for Meta groups.

## Design decisions

- **Module** `backend/app/modules/crm/` follows the existing modular-monolith layout
  (`domain`, `models`, `schemas`, `repository`, `service`, `router`, `export`), mounted under
  `api.include_router(crm_router)` and registered in `infrastructure/persistence/models.py`.
- **Two tables**: `contacts` (with origin attribution) and `appointments` (linked to a contact).
  Appointments inherit origin attribution from their contact; no duplication.
- **Attribution** is four nullable foreign keys on `contacts` — `campaign_id`, `post_id`,
  `group_id`, `target_id` — all `ON DELETE SET NULL` so a contact survives upstream deletion. A
  `source_snapshot` JSON column captures human-readable names (`campaign_name`, `group_name`,
  `post_title`) at creation so export/metrics stay readable after the upstream row is gone. Every
  referenced id is validated to belong to the current tenant on write.
- **Statuses**:
  - Contact: `NEW`, `CONTACTED`, `QUALIFIED`, `APPOINTMENT_SCHEDULED`, `CONVERTED`, `LOST`
    (pipeline, no transition restrictions — set freely via PATCH).
  - Appointment: `SCHEDULED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`. Transitions are validated:
    `SCHEDULED → COMPLETED | CANCELLED | NO_SHOW`; `CANCELLED/NO_SHOW → SCHEDULED` (rebook);
    `COMPLETED` is terminal. Same-status is idempotent.
- **Timezones**: appointment `scheduled_at` is stored in UTC; a `timezone` IANA string is kept for
  display and used by `to_utc` (the existing campaign helper) to interpret the naive `datetime-local`
  the frontend sends.
- **Conversion** = contacts with status `CONVERTED`. `conversion_rate` = converted / total (0 when
  empty). No implicit status auto-advance — the owner marks conversion explicitly.
- **Activity** uses the existing `record_activity` helper (`entity_type` `contact` / `appointment`)
  for create, update (including status changes with old→new), and delete.
- **Export** mirrors `history/export.py`: `GET /crm/contacts/export` and
  `GET /crm/appointments/export`, both `?format=csv|json`, streaming all tenant rows.
- **Dashboard** extends `OverviewResponse` with a `crm` block (contacts total/new, appointments
  scheduled, converted, conversion rate) and adds `GET /crm/metrics` for the by-source / by-campaign
  breakdown shown on the Contacts page.
- **Reminders / notifications are out of scope**: appointments store no reminder fields and no
  notification provider is integrated (consistent with the issue's "Automated mass messaging /
  WhatsApp / email sending" exclusion).
- **Public capture endpoint / webhook is not added** (explicitly optional in the issue). Origin
  capture stays manual through the authenticated UI/API (`source` can be `FORM`/`IMPORT`/
  `META_LEAD_FORM` for future capture flows).

## Contracts

- `GET /crm/contacts?q=&status=&source=&campaign_id=&group_id=&post_id=&page=&page_size=` → `ContactPage`
- `POST /crm/contacts` → `ContactRead` (201); `GET/PATCH/DELETE /crm/contacts/{id}`
- `GET /crm/contacts/{id}/appointments` → `list[AppointmentRead]`
- `POST /crm/contacts/{id}/appointments` → `AppointmentRead` (201)
- `GET /crm/appointments?q=&status=&contact_id=&from=&to=&page=&page_size=` → `AppointmentPage`
- `GET/PATCH /crm/appointments/{id}`; `POST /crm/appointments/{id}/status` (validated transition)
- `GET /crm/metrics` → `CrmMetrics` (totals + by_source + by_campaign)
- `GET /crm/contacts/export?format=csv|json`, `GET /crm/appointments/export?format=csv|json`
- All routes require the current tenant context; cross-tenant ids are rejected with 404 on writes
  and are invisible on reads.

## Risks and boundaries

- Attribution foreign keys are `SET NULL`, so deleting a campaign/post/group/target preserves the
  contact but drops the FK link; `source_snapshot` retains the human-readable origin for metrics/export.
- Meta **groups** expose no official API for comments/DMs/lead forms, so group-origin leads remain
  manual/external capture. Facebook **Pages** could later use Meta Lead Ads / Page lead forms, but
  that integration (App Review, official permissions) is explicitly deferred.
- No automatic scraping of comments/DMs, no member-data reads, no outbound messaging.

## Traceability

| Requirement | Implementation / proof |
| --- | --- |
| Contact CRUD + attribution | `crm` router/service; `test_crm_api.py` CRUD + attribution tests |
| Appointments timezone-aware + status transitions | `to_utc` on create; `can_transition` + `/status` endpoint; `test_crm_domain.py`, `test_crm_api.py` |
| Search/filter/pagination + tenant isolation + activity | `repository.list_*` filters; `record_activity`; `test_crm_api.py` isolation/pagination tests |
| Dashboard metrics | `overview` `crm` block + `GET /crm/metrics`; `test_crm_api.py` metrics test |
| CSV/JSON export (contacts + appointments) | `crm/export.py`; `test_crm_api.py` export tests |
| Docs/feature-map + Meta limits | `feature-map.yaml`, `PRD.md`, this spec |
