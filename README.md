# Grupora

**One post. Every community. One place.**

A personal, self-hosted web app to create, schedule and track publications across multiple Facebook groups from a single place.

The full product specification lives in [PRD.md](./PRD.md).

## What it does

- Register Facebook groups (or pages) as destinations, with tags, search and activation.
- Write posts with text and images; drafts, duplication and preview.
- Build campaigns: one post, many destinations, one scheduled time.
- Durable scheduler: pending work survives restarts, retries cannot duplicate publications.
- Per-destination execution monitor: `PENDING`, `SCHEDULED`, `PROCESSING`, `PUBLISHED`, `FAILED`, `CANCELLED`, `REQUIRES_ACTION`, `UNKNOWN`.
- History, activity log and CSV/JSON export.
- Facebook accounts, timezone, retry policy and scheduler settings.

## Honest publishing model

Facebook retired group publishing from the Graph API (April 2024). Grupora therefore ships two adapters:

| Adapter | What it does |
| --- | --- |
| `official_graph` | Publishes to **Facebook Pages** through the official Graph API when a Page access token is configured. |
| `manual_assist` | Prepares the exact approved content for a group, opens the destination and asks you to publish it yourself, then records the outcome. |

Grupora does **not** bypass CAPTCHAs or anti-abuse controls, and no unofficial automation is presented as an official API. The architecture is adapter-based so new mechanisms can be added when they are compatible and authorized.

## Architecture

```
Next.js (TypeScript)  ──REST──▶  FastAPI (Python)  ──▶  PostgreSQL
                                     │
                                     ├── Scheduler tick (APScheduler, cron or worker)
                                     ├── Publisher adapters (official / manual)
                                     └── Media storage (local or Supabase, checksummed)
```

Key design points:

- **The database is the queue.** Every target is claimed atomically (`UPDATE … WHERE status = 'SCHEDULED' RETURNING`) before an adapter runs, so restarts or concurrent workers cannot publish the same target twice.
- **Content is immutable after approval.** Scheduling copies the post text and media into a campaign snapshot; later edits to the post never change what gets published.
- **Unknown is never retried automatically.** A crashed or timed-out execution becomes `UNKNOWN`; you must resolve it (mark published or failed) before a retry is possible.
- Modular monolith: each backend module separates domain rules, persistence, application services and HTTP routers.

## Deployment

- Docker Compose / Render: keep using the quick start below and [render.yaml](./render.yaml).
- Vercel + Supabase (Frontend and API as two independent Vercel projects, PostgreSQL and Storage on Supabase, cron-driven scheduler): see [docs/deployment-vercel-supabase.md](./docs/deployment-vercel-supabase.md).

## Quick start (Docker Compose)

```bash
cp backend/.env.example backend/.env   # adjust secrets
docker compose up --build
```

- Frontend: http://localhost:3000
- API docs (Swagger): http://localhost:8000/docs

Host ports can be changed when something is already using them:
`GRUPORA_API_PORT=8010 GRUPORA_WEB_PORT=3010 GRUPORA_DB_PORT=5433 docker compose up --build`.

Open the frontend and create the owner account on first run. Setup is available only once.

Generate a strong secret for `GRUPORA_SECRET_KEY`:

```bash
openssl rand -hex 32
```

## Local development (PostgreSQL via Docker)

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 20+, PostgreSQL 16+.

```bash
# Database
docker compose up -d db

# Backend
cd backend
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000

# Frontend (another terminal)
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000/api npm run dev
```

## Local development without Docker

The backend, its test suite and the frontend all run on the host with SQLite: no Docker daemon and no PostgreSQL are needed.

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 20+ (npm).

```bash
# Backend
cd backend
cp .env.example .env
# In .env, point the app at a SQLite file instead of PostgreSQL:
#   GRUPORA_DATABASE_URL=sqlite+aiosqlite:///./grupora.db
uv sync

# Apply the schema (the Alembic migrations work on SQLite too)
GRUPORA_DATABASE_URL=sqlite+aiosqlite:///./grupora.db uv run alembic upgrade head

# Run the API
GRUPORA_DATABASE_URL=sqlite+aiosqlite:///./grupora.db uv run uvicorn app.main:app --reload --port 8000

# Frontend (another terminal)
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000/api npm run dev
```

Open http://localhost:3000 and create the owner account on the setup page (or call
`POST /api/auth/setup` from http://localhost:8000/docs).

### Tests without Docker

`pytest` runs against a temporary SQLite database by default, so no database container is required:

```bash
cd backend
uv run pytest
```

To run the same suite against PostgreSQL (for example before shipping a backend change), start the database and point the suite at it:

```bash
docker compose up -d db   # or any reachable PostgreSQL 16+ instance
GRUPORA_TEST_DATABASE_URL=postgresql+asyncpg://grupora:grupora@localhost:5432/grupora uv run pytest
```

With `GRUPORA_TEST_DATABASE_URL` set, the suite creates a `grupora_test` database on that server and drops/recreates its schema.

### What still requires PostgreSQL

- The Playwright e2e suite in `e2e/`: its `scripts/start-backend.sh` provisions a PostgreSQL database (`grupora_e2e`) and resets its schema before every run.
- Production deployments: PostgreSQL 16+ remains the supported production database. SQLite is meant for local development and testing only.

## Configuration

Backend settings are environment variables prefixed with `GRUPORA_` (see [backend/.env.example](./backend/.env.example)): database URL, secret key, CORS origins, media storage, scheduler cadence, retry policy and Graph API base URL.

Frontend needs one variable at build time: `NEXT_PUBLIC_API_URL` (default `http://localhost:8000/api`).

## Internationalization

The frontend supports English (`en`) and Spanish (`es`). English copy keys live in `frontend/src/lib/messages/en.json`; Spanish translations live under the same English source-string keys in `frontend/src/lib/messages/es.json`. The typed `t()` helper interpolates values and `plural()` selects a locale-aware plural form. Missing entries fall back to English, and `npm run test:i18n` checks catalog coverage and locale behavior.

The language selector is in Settings. It switches the UI immediately, saves the local preference, and persists the explicit preference in `/api/settings`. Locale resolution is saved settings, localStorage, browser language, then English. API timestamps remain ISO/UTC; UI date, time and number formatting uses `Intl` with the selected locale. User-authored posts, group names and other content are never translated.

To add a locale:

1. Add its locale code to `LOCALES` in `frontend/src/lib/i18n.ts` and include it in `normalizeLocale` / `resolveLocale`.
2. Add a complete catalog in `frontend/src/lib/messages/<locale>.json`, using every English source-string key from `en.json`; preserve interpolation placeholders exactly.
3. Add the locale to the Settings selector and backend `Literal` setting type in `backend/app/modules/settings/schemas.py`.
4. Add formatter/error and browser coverage as needed, then run `cd frontend && npm run test:i18n && npm run typecheck && npm run build`.

## Testing

```bash
# Backend: unit tests + integration tests against SQLite (default)
cd backend
uv run pytest

# Backend against PostgreSQL
GRUPORA_TEST_DATABASE_URL=postgresql+asyncpg://grupora:grupora@localhost:5432/grupora uv run pytest

# Frontend: type-check + production build
cd frontend
npm run build
```

By default the integration suite runs on a temporary SQLite file; with `GRUPORA_TEST_DATABASE_URL` set it creates a `grupora_test` database on that PostgreSQL server instead. It exercises the API with an ASGI client and covers the PRD critical cases: restart during execution, two jobs at the same time, group deactivated after scheduling, invalid media, connection errors, unknown outcomes, duplicate execution attempts and partial cancellation.

## Backups

```bash
./scripts/backup.sh              # writes DB dump + media tarball to ./backups
./scripts/restore.sh backups/grupora-db-<stamp>.sql backups/grupora-media-<stamp>.tar.gz
```

## Project layout

```
backend/
  app/
    core/           # config, database, security, exceptions
    modules/        # auth, accounts, groups, content, campaigns, publishing,
                    # executions, history, settings, overview, scheduler
    infrastructure/ # publishers (adapters), scheduler runtime, media storage
  alembic/          # migrations
  tests/            # unit + integration
frontend/
  src/app/          # Next.js App Router pages
  src/components/   # UI primitives
  src/features/     # auth context
  src/lib/          # API client, types, hooks, formatting
scripts/            # backup / restore
docker-compose.yml
PRD.md
```

## Security notes

- The API is single-owner and authenticated with JWT; the setup endpoint closes after the first account.
- Facebook credentials are never stored in plain text: access tokens are encrypted at rest (Fernet, key derived from `GRUPORA_SECRET_KEY`) and never returned by the API.
- Uploaded media is validated by binary signature, size limit and SHA-256 checksum.
- When deploying to a VPS, serve the app behind HTTPS (reverse proxy) and change `GRUPORA_SECRET_KEY`.
