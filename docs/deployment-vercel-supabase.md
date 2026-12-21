# Deploying Grupora on Vercel + Supabase

Two independent Vercel projects deploy from the same repository:

| Vercel project | Root directory | Framework | Role |
| --- | --- | --- | --- |
| `grupora-web` | `frontend` | Next.js (native) | Browser UI; optionally proxies `/api/*` to the API |
| `grupora-api` | `backend` | FastAPI (Python runtime) | REST API, publishing engine, scheduler tick endpoint |

Supabase provides PostgreSQL (database), Storage (media) and optionally Cron
(the scheduler driver). Docker and the Render blueprint keep working; this
document only describes the serverless path.

```
Browser ──▶ grupora-web (Next.js, Vercel)
                │  /api/* rewrite (API_ORIGIN)          Supabase Cron (pg_cron + pg_net)
                ▼                                            │  every N minutes
            grupora-api (FastAPI, Vercel) ◀───────────────────┘
                │
                ├──▶ Supabase PostgreSQL (session/transaction pooler)
                ├──▶ Supabase Storage (private media bucket)
                └──▶ Publisher adapters (Graph API / manual assist / extension)
```

## 1. Prerequisites

- Accounts/orgs on Vercel (Hobby), Supabase (Free) and GitHub.
- This repository pushed to GitHub.
- Local tools: `uv`, Node 20+, `npm`, and optionally the Vercel CLI
  (`npm i -g vercel`).
- A strong scheduler secret: `openssl rand -hex 32`.

The free-tier target relies on Vercel Hobby, Supabase Free and Supabase Cron
(pg_cron + pg_net). Vercel Hobby Cron cannot run more often than once per day,
which is why Supabase Cron drives the scheduler.

## 2. Supabase project

### 2.1 Create the project

1. <https://supabase.com/dashboard> → **New project**.
2. Pick an organization, a name (for example `grupora`), a strong database
   password and a region. Remember the region: the Vercel function region
   should be the closest match (Vercel Hobby runs a single region, `iad1` by
   default).
3. Wait until the project is healthy.

### 2.2 Database connection string

Use **Connect** in the Supabase Dashboard and copy the string. Grupora uses
SQLAlchemy async with `asyncpg`, so the URL must start with
`postgresql+asyncpg://`.

Recommended: **Session pooler** (IPv4 on every plan, prepared statements work):

```text
postgresql+asyncpg://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres?ssl=require
```

Also supported: **Transaction pooler** (port 6543). Grupora detects port 6543
and disables asyncpg/SQLAlchemy prepared-statement caches automatically.

Notes:

- Percent-encode reserved characters in the password (`@`, `#`, `?`, `&`, `%`, space).
- `ssl=require` reaches asyncpg as its `ssl` argument and makes the driver
  refuse plaintext. libpq-style `sslmode=require` also works: Grupora rewrites it
  because SQLAlchemy forwards query parameters as keyword arguments to
  `asyncpg.connect()`, which only accepts `ssl`.
- Direct connections (`db.<project-ref>.supabase.co`) are IPv6-only on Free; the
  shared pooler avoids that.
- On Vercel the engine uses one pooled connection per function instance
  (`GRUPORA_DATABASE_POOL_MODE=auto` detects Vercel). The transaction pooler is
  the best fit for high concurrency; the session pooler is simpler and supports
  prepared statements.

### 2.3 Storage bucket

1. Dashboard → **Storage** → **New bucket**.
2. Name: `grupora-media` (or your own value in
   `GRUPORA_SUPABASE_STORAGE_BUCKET`).
3. Keep **Public bucket** off. Grupora serves media through the authenticated API,
   so the bucket stays private.
4. Optional bucket file-size limit: at least `GRUPORA_MEDIA_MAX_BYTES` (10 MB by
   default; see the Vercel request-body limit in §10).

Equivalent SQL:

```sql
insert into storage.buckets (id, name, public)
values ('grupora-media', 'grupora-media', false)
on conflict (id) do nothing;
```

No `storage.objects` policy is required: the API uses the server-side secret key,
which bypasses Storage RLS. Keep the bucket private and never give the frontend
the secret key. The API stores object keys (`<post-id>/<hex>.<ext>`,
`campaigns/<id>/<hex>.<ext>`), validates the binary signature and verifies the
SHA-256 checksum on read.

### 2.4 API keys

Dashboard → **Project Settings** → **API keys**:

- `anon` / publishable key: not used by this deployment (no frontend Supabase client).
- `service_role` / secret key: backend only → `GRUPORA_SUPABASE_SERVICE_ROLE_KEY`.

Also copy the project URL (`https://<project-ref>.supabase.co`) into
`GRUPORA_SUPABASE_URL`.

## 3. Backend project on Vercel (`grupora-api`)

1. Vercel → **Add New** → **Project** → import the GitHub repository.
2. **Root Directory**: `backend`.
3. **Framework Preset**: Vercel should detect FastAPI. If it does not, leave the
   preset as detected from `pyproject.toml`; the entrypoint is declared in
   `pyproject.toml` (`[tool.vercel] entrypoint = "app.main:app"`).
4. Build and output settings: leave the defaults (no custom build command).
5. Add the environment variables from §5 before the first production deploy.
6. Deploy.

`backend/vercel.json` configures the function (`app/main.py`, 300 s maximum
duration) and a daily Vercel Cron safety net.

Python version is pinned to 3.12 with `backend/.python-version`; dependencies
come from `pyproject.toml` + `uv.lock`, both supported by the Python runtime.

## 4. Frontend project on Vercel (`grupora-web`)

1. Vercel → **Add New** → **Project** → import the same repository again.
2. **Root Directory**: `frontend`.
3. **Framework Preset**: Next.js (automatic).
4. Add the environment variables from §5.
5. Deploy.

Two Vercel projects can share one repository as long as each one sets its own
root directory. There is deliberately no repository-root `vercel.json` that
could interfere with either project.

## 5. Environment variables

All variable names are case-sensitive. Vercel applies them per environment
(Production/Preview/Development); set Production at minimum.

### 5.1 Backend (`grupora-api`) — private

| Variable | Required | Value / notes |
| --- | --- | --- |
| `GRUPORA_ENVIRONMENT` | yes | `production` (enables HTTPS cookies and secret validation) |
| `GRUPORA_SECRET_KEY` | yes | `openssl rand -hex 32`; signs JWTs and encrypts stored tokens. Keep it stable. |
| `GRUPORA_DATABASE_URL` | yes | Supabase pooler URL from §2.2, `postgresql+asyncpg://...` |
| `GRUPORA_DATABASE_POOL_MODE` | recommended | `auto` (default) or `serverless` |
| `GRUPORA_STORAGE_PROVIDER` | yes | `supabase` |
| `GRUPORA_SUPABASE_URL` | yes | `https://<project-ref>.supabase.co` |
| `GRUPORA_SUPABASE_SERVICE_ROLE_KEY` | yes | Secret key; never expose it to the browser |
| `GRUPORA_SUPABASE_STORAGE_BUCKET` | yes | `grupora-media` |
| `GRUPORA_SCHEDULER_ENABLED` | yes | `true` (processing enabled) |
| `GRUPORA_SCHEDULER_INLINE_ENABLED` | yes | `false` on Vercel (APScheduler never runs in a function) |
| `GRUPORA_SCHEDULER_SECRET` | yes | Shared secret for `/api/internal/scheduler/*` |
| `CRON_SECRET` | yes for Vercel Cron | Same value as `GRUPORA_SCHEDULER_SECRET`; Vercel sends it as a bearer token |
| `GRUPORA_SCHEDULER_BATCH_SIZE` | recommended | `1` on Hobby (each target may take up to 120 s; max function duration is 300 s) |
| `GRUPORA_CORS_ORIGINS` | only for direct browser→API | `https://grupora-web.vercel.app` (comma-separated or JSON array) |
| `GRUPORA_MEDIA_MAX_BYTES` | recommended | At most ~4.5 MB on Hobby (request body limit), e.g. `4194304` |
| `GRUPORA_FRONTEND_SETTINGS_URL` | yes | `https://grupora-web.vercel.app/settings` |
| `GRUPORA_FACEBOOK_OAUTH_REDIRECT_URI` | if using Facebook OAuth | `https://grupora-api.vercel.app/api/accounts/facebook/oauth/callback` |
| `GRUPORA_FACEBOOK_APP_ID` / `GRUPORA_FACEBOOK_APP_SECRET` | if using Facebook OAuth | From the Meta app |
| `GRUPORA_DEPLOYMENT_MODE` | optional | `self_hosted` (default) or `saas` |
| `GRUPORA_BILLING_*`, `GRUPORA_STRIPE_*` | optional | Only for SaaS billing |
| `GRUPORA_DEFAULT_TIMEZONE`, `GRUPORA_DEFAULT_MAX_ATTEMPTS`, `GRUPORA_RETRY_BACKOFF_SECONDS` | optional | Defaults are fine |

`GRUPORA_MEDIA_ROOT` is ignored when the Supabase provider is selected.

### 5.2 Frontend (`grupora-web`) — public

| Variable | Required | Value / notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | `/api` when using the proxy (recommended), otherwise the absolute API URL ending in `/api`. Inlined at build time: redeploy after changing it. |
| `API_ORIGIN` | recommended with `/api` | `https://grupora-api.vercel.app` (server-side rewrite target; not exposed to the browser) |

Why the proxy: each `vercel.app` subdomain is its own site, so a session cookie
set by the API host is not sent by cross-site `fetch` under `SameSite=Lax`.
Routing `/api/*` through the Next.js origin keeps the cookie first-party. If
you skip the proxy, set `NEXT_PUBLIC_API_URL` to the absolute API URL and add
the frontend origin to `GRUPORA_CORS_ORIGINS`; cookies may still be dropped by
the browser between different `vercel.app` subdomains.

Never put backend-only values (`GRUPORA_*`, Supabase secret keys, `CRON_SECRET`)
in the frontend project.

## 6. Database migrations

Migrations are **not** run by the Vercel function. Run them once per deployment
from a trusted machine (or a CI job) against Supabase:

```bash
cd backend
export GRUPORA_DATABASE_URL='postgresql+asyncpg://postgres.<ref>:<password>@<pooler-host>:5432/postgres?ssl=require'
uv sync
uv run alembic upgrade head
uv run alembic current
```

- Use the session pooler (5432) or a direct connection for migrations.
- `backend/alembic.ini` and `backend/alembic/env.py` read the same
  `GRUPORA_DATABASE_URL` as the app; there is no separate migration URL.
- The existing migration history is applied as-is (single head `f3b1a7c9d2e4`).
- Rollback of an application deploy does not roll back the schema; deploy
  compatible code or write a forward migration.
- The Docker image still runs `alembic upgrade head` at container start; that is
  intentionally not part of the serverless path.

## 7. Scheduler

### 7.1 How it works

- The database is the queue. `PublishEngine` claims each due target atomically
  (`UPDATE ... WHERE status = 'SCHEDULED' RETURNING`), records an execution
  attempt, applies retries/backoff and moves crashed work to `UNKNOWN`.
- One tick = recover stale executions + process due targets + expire extension
  leases, implemented in `app/infrastructure/scheduler/runner.py`.
- The same tick runs from three drivers:
  - in-process APScheduler (Docker/self-hosted only),
  - `GET|POST /api/internal/scheduler/tick` (cron),
  - `python -m app.infrastructure.scheduler.worker` (future independent worker).
- Overlapping ticks are safe: a target is claimed once. Vercel Cron delivery is
  best effort and may duplicate runs; idempotency is handled by the claim.

### 7.2 Internal endpoint authentication

- Accepted headers: `Authorization: Bearer <secret>` or `X-Scheduler-Secret: <secret>`.
- The secret is `GRUPORA_SCHEDULER_SECRET`; comparison is constant-time.
- Missing secret configuration → `503`; wrong/missing credential → `401`;
  `GRUPORA_SCHEDULER_ENABLED=false` → `503`.
- The endpoint never appears in the frontend environment. Vercel Cron uses
  `CRON_SECRET`, so set both variables to the same value.

Verify after deployment:

```bash
API=https://grupora-api.vercel.app
curl -i "$API/api/internal/scheduler/tick"                       # 401
curl -i -X POST -H "X-Scheduler-Secret: $SECRET" "$API/api/internal/scheduler/tick"  # 200
```

### 7.3 Vercel Cron (safety net, daily on Hobby)

`backend/vercel.json` registers:

```json
{ "crons": [{ "path": "/api/internal/scheduler/tick", "schedule": "0 3 * * *" }] }
```

Vercel Hobby allows only daily cron jobs (minimum interval once per day,
execution within the scheduled hour). Keep this daily job as a fallback; it
cannot drive timely publication. Change the schedule in `backend/vercel.json`
and redeploy. Vercel Cron only runs on production deployments.

To pause it without redeploying: project → **Schedules** → **Cron Jobs** →
**Disable Cron Jobs**.

### 7.4 Supabase Cron (recommended driver)

Supabase Cron uses `pg_cron`, and `pg_net` makes the HTTP call. Both are Postgres
extensions in the Supabase project.

1. Dashboard → **Database** → **Extensions**: enable `pg_cron`, `pg_net` and
   `supabase_vault` (Vault may already be enabled).
2. Store the URL and secret in Vault (SQL Editor):

```sql
select vault.create_secret('https://grupora-api.vercel.app', 'grupora_api_url');
select vault.create_secret('<the scheduler secret>', 'grupora_scheduler_secret');
```

Run this once. If the secret names already exist, update them instead:

```sql
select vault.update_secret(
  (select id from vault.secrets where name = 'grupora_scheduler_secret'),
  '<the new scheduler secret>',
  'grupora_scheduler_secret',
  'Shared secret for the Grupora scheduler endpoint'
);
```

3. Schedule a tick every 5 minutes:

```sql
select cron.schedule(
  'grupora-scheduler',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'grupora_api_url')
           || '/api/internal/scheduler/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Scheduler-Secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'grupora_scheduler_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) as request_id;
  $$
);
```

4. Inspect runs:

```sql
select jobid, jobname, schedule, active from cron.job;
select start_time, status, return_message from cron.job_run_details order by start_time desc limit 10;
select id, status_code, timed_out, error_msg, created from net._http_response order by created desc limit 10;
```

To change the cadence:

```sql
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'grupora-scheduler'),
  schedule := '*/2 * * * *'
);
```

To remove it: `select cron.unschedule('grupora-scheduler');`.

Set the Vercel function region close to the Supabase region to keep the round
trip short (Project → Settings → Functions → Region).

### 7.5 Free-tier math

Vercel Hobby includes **1 million function invocations**, **4 CPU-hours** and
**360 GB-hours** of provisioned memory per month (current Vercel docs). A
5-minute cron is 8,640 invocations/month; every minute is 43,200. Invocations
are not the constraint. CPU is: each tick pays cold starts and a few database
queries. Start at 5 minutes, watch **Usage** in the Vercel dashboard, and only
tighten the interval if CPU headroom is comfortable. The daily Vercel Cron adds
one invocation per day.

The cron engine itself runs inside the database; each HTTP call it makes is one
Vercel invocation. Check your Supabase plan's current quota page before raising
the frequency.

### 7.6 Future: independent worker

No API refactor is needed to extract the scheduler. Run the same tick in a
container with:

```bash
uv run python -m app.infrastructure.scheduler.worker --once
uv run python -m app.infrastructure.scheduler.worker --interval 30
```

Set `GRUPORA_SCHEDULER_INLINE_ENABLED=false` in the API and keep the worker's
`GRUPORA_DATABASE_URL` pointed at the same database. The worker and the API
share the claim logic, so both can run at the same time without duplicate
publications.

## 8. Deployment verification

1. **Health**: `curl -sS https://grupora-api.vercel.app/api/health` → `{"status":"ok",...}`.
2. **Docs**: open `https://grupora-api.vercel.app/docs` (Swagger).
3. **Frontend**: open the web URL, create the owner account on `/setup`, sign in.
4. **Database**: create a group and a post; reload the page (data survives the instance).
5. **Storage**: upload an image to a post, download it, delete it; check the object
   appears/disappears in the Supabase Storage bucket.
6. **Scheduler auth**: §7.2 (401 without secret, 200 with it).
7. **Cron**: schedule a campaign one minute in the future, wait for the next cron
   tick and check the target in Executions. For a manual adapter the target
   becomes `REQUIRES_ACTION`; resolve it afterwards.
8. **Migrations**: `uv run alembic current` shows the expected revision.
9. **Logs**: Vercel → Project → Logs for runtime errors; Supabase →
   `cron.job_run_details` / `net._http_response` for cron errors.

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Build fails: entrypoint not found | Root directory is not `backend`, or the entrypoint table was lost | Set root to `backend`; keep `[tool.vercel] entrypoint = "app.main:app"` |
| `FUNCTION_INVOCATION_FAILED` at import | Missing/invalid env var (settings validates at import) | Check Vercel logs; fix the variable |
| `GRUPORA_SECRET_KEY must be ...` | `GRUPORA_ENVIRONMENT=production` with the default/short secret | Set a 32+ char secret |
| Database timeout / too many connections | Pool too large or wrong pooler | Keep `GRUPORA_DATABASE_POOL_MODE=auto`; prefer the transaction pooler under load |
| `prepared statement ... already exists` | Transaction pooler with prepared statements | Use a port-6543 URL (Grupora disables caches automatically) or the session pooler |
| SSL connection error | Missing `?ssl=require` | Append it to `GRUPORA_DATABASE_URL` |
| Cron returns 401 | `CRON_SECRET` ≠ `GRUPORA_SCHEDULER_SECRET`, or the deployment predates the value | Align both, redeploy |
| Cron returns 503 | Scheduler disabled or secret missing | `GRUPORA_SCHEDULER_ENABLED=true`, set the secret |
| Cron never runs | Vercel Hobby only allows daily jobs, or the project is not production | Use Supabase Cron for sub-daily ticks |
| Media upload fails with 413 | Vercel request body limit (4.5 MB) | Lower `GRUPORA_MEDIA_MAX_BYTES` or upload smaller images |
| Media missing after redeploy | Local storage selected | `GRUPORA_STORAGE_PROVIDER=supabase` |
| Sign-in works but the next request is unauthenticated | Cookie blocked cross-site | Use the `/api` proxy (`NEXT_PUBLIC_API_URL=/api`, `API_ORIGIN=...`) |
| Frontend build fails on Vercel | `NEXT_PUBLIC_API_URL` missing | Set it in the frontend project |
| Next.js rewrite hits the wrong API | `API_ORIGIN` changed without redeploy | Redeploy (it is read at build time) |

## 10. Known limitations and deferred work

- **Request/response size**: Vercel Functions accept 4.5 MB request bodies by
  default and return 4.5 MB responses. The backend's default 10 MB media limit
  cannot be reached on Hobby; lower `GRUPORA_MEDIA_MAX_BYTES` or use an external
  upload path (a larger limit is a Pro/beta feature).
- **Cron frequency**: Vercel Hobby Cron is daily. Supabase Cron is the driver;
  the Vercel job is a fallback.
- **Function duration**: 300 s on Hobby. Use `GRUPORA_SCHEDULER_BATCH_SIZE=1`
  and `maxDuration: 300`; a target may still be cut off by a timeout, in which
  case it recovers as `UNKNOWN` (never retried automatically).
- **Rate limiting**: the auth limiter is in-process, so on serverless it is per
  instance rather than global. It still slows brute force but is not a hard
  cluster-wide limit.
- **Connection pool concurrency**: serverless mode keeps one pooled connection
  per instance (`pool_size=1`, 10 s checkout timeout). Concurrent requests on
  the same warm instance queue; a long-held transaction can make others time
  out. Prefer the transaction pooler and avoid overlapping manual scheduler
  ticks with heavy UI work. `GRUPORA_DATABASE_POOL_MODE=standard` uses
  SQLAlchemy's larger default pool, at the cost of more Supabase connections.
- **Cold starts**: the first request after idle is slower; keep the region close
  to Supabase.
- **No persistent disk**: all media must live in Supabase Storage; `/tmp` is
  ephemeral.
- **Not verified from this workstation**: actual Vercel deployment, dashboard
  configuration, Supabase Storage/Cron calls against a live project, and
  Facebook OAuth. The code paths are covered by local tests with fakes; see
  §11.
- **Deferred**: a dedicated always-on worker deployment, a durable execution
  state store, and Resumable/TUS uploads for files above 4.5 MB.

## 11. Tests run for this change

From `backend`:

```bash
uv run ruff check app tests
uv run ruff format --check app tests
uv run pytest -q                     # SQLite unit + integration suite
uv run python -c "from app.main import app"
GRUPORA_DATABASE_URL=sqlite+aiosqlite:///./verify.db uv run alembic upgrade head
```

From `frontend`:

```bash
npm run lint
npm run typecheck
npm run build
```

New coverage: scheduler does not start on serverless, internal endpoint auth
(including non-ASCII credentials) and flags, concurrent scheduler ticks,
worker idempotency across runs, Supabase Storage upload/download/delete/copy
with a mock transport, provider factory selection, serverless pool and
prepared-statement configuration, and the `sslmode` → `ssl` normalization
that keeps asyncpg and Alembic from receiving an unsupported keyword.

## 12. Rollback

- Vercel: **Instant Rollback** (or promote a previous deployment). Environment
  variables take effect on the next deployment.
- Database: deploy code compatible with the current schema, or write a forward
  Alembic migration; never downgrade production blindly.
- The Docker/Render path remains: `docker compose up --build` or the existing
  `render.yaml` blueprint. Supabase Storage is optional there
  (`GRUPORA_STORAGE_PROVIDER=local`).
- Remove Supabase Cron with `select cron.unschedule('grupora-scheduler');` if
  the API is taken offline.

## Official references

- Vercel Python runtime: <https://vercel.com/docs/functions/runtimes/python>
- Vercel FastAPI: <https://vercel.com/docs/frameworks/backend/fastapi>
- Configuring functions: <https://vercel.com/docs/functions/configuring-functions>
- Vercel Cron: <https://vercel.com/docs/schedules/cron-jobs>
- Vercel Cron limits: <https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing>
- Vercel function limits: <https://vercel.com/docs/functions/limitations>
- Supabase connections: <https://supabase.com/docs/guides/database/connecting-to-postgres>
- Supabase Storage: <https://supabase.com/docs/guides/storage>
- Supabase Cron: <https://supabase.com/docs/guides/cron>
- Supabase Vault: <https://supabase.com/docs/guides/database/vault>
