# Engineering checks

## Purpose and contract

These checks are the repository's fast, repeatable feedback loop for contributors and coding agents. `scripts/check.sh` is the single validation entrypoint: it reports the command before each step, stops at the first failure, and leaves detailed diagnostics to the tool that found the problem. CI invokes the same entrypoint and mode used for a complete local run.

The checks are intended to catch correctness defects and unsafe edits, not enforce subjective formatting preferences. They must run against checked-out dependencies and local services only; checks do not fetch application data or call external APIs.

## Requirements and acceptance criteria

- Fast checks cover Python lint/format, backend tests, frontend lint, and TypeScript types.
- The complete mode adds a production frontend build and browser end-to-end tests.
- Failures preserve standard file-and-line diagnostics and exit non-zero; successful steps are named in output.
- The same script and complete mode run in CI.
- The full check requires a local PostgreSQL service for Playwright. Its E2E setup drops and recreates the configured E2E database schema; use only a disposable database.
- This change is limited to tooling, CI, scripts, and engineering documentation; product behavior is out of scope.

## Check matrix

| Tier | Command | What it catches |
| --- | --- | --- |
| Fast | `uv run ruff check app tests` | Undefined names, unused imports/variables, invalid Python constructs, and related high-signal errors. |
| Fast | `uv run ruff format --check app tests` | Python formatting drift without rewriting files. |
| Fast | `uv run pytest -q` | Backend unit and API integration regressions using the default temporary SQLite database. |
| Fast | `npm run lint` | Next.js core-web-vitals and TypeScript rules for React correctness/accessibility, excluding two rules that currently flag established data-loading patterns (see below). |
| Fast | `npm run typecheck` | TypeScript contract and type errors under the existing strict compiler settings. |
| Full | `npm run build` | Production compilation and Next.js build-time errors. |
| Full | `npm test` | Browser-visible application flows against a disposable PostgreSQL database. |

The fast tier is the default for tight edit/test loops. The full tier is used before merging and in CI. Backend PostgreSQL-specific tests are not part of CI's fast tier; the E2E tier exercises a real PostgreSQL service.

The frontend uses the Next.js core-web-vitals and TypeScript presets. The `react-hooks/set-state-in-effect` and `react-hooks/refs` rules are temporarily disabled because the existing async-data synchronization and latest-callback-ref patterns produce 11 diagnostics across the UI. Re-enable them when those patterns can be refactored separately; do not broaden the exclusions.

Ruff format skips only `backend/app/modules/onboarding/router.py`, which arrived from the concurrently merged onboarding change with one formatter-only difference. This branch does not rewrite that feature file; revisit the narrow exclusion when its owner can include the format-only cleanup.

## Running checks

Install dependencies once:

```bash
cd backend && uv sync --group dev
cd ../frontend && npm ci
cd ../e2e && npm ci
```

From the repository root:

```bash
scripts/check.sh          # fast lint, format, type, and unit/integration checks
scripts/check.sh --all    # fast checks, production build, and Playwright E2E
```

`--all` uses the E2E suite's default database, `grupora_e2e` on localhost:5432, unless `E2E_DATABASE_URL` is set. The test bootstrap resets that database's `public` schema; never point it at a shared or production database. Start a local PostgreSQL service before using `--all`.

If the E2E API or web ports are occupied, override them with `E2E_API_PORT` and `E2E_WEB_PORT`; both ports are also used by the E2E test helpers.

CI installs pinned/locked dependencies and Chromium, starts a dedicated PostgreSQL 16 service, and runs `scripts/check.sh --all`.

## Adding or changing a check

1. Prefer a deterministic rule that catches a concrete correctness or safety mistake and has a useful file/line diagnostic.
2. Verify it against the current tree before making it mandatory. If it produces broad unrelated churn, narrow the rule or fix only in-scope violations.
3. Add the command to `scripts/check.sh` in the appropriate tier; keep slow, service-dependent checks out of the default fast path.
4. Update this matrix and CI setup together if the check needs a new runtime or service.
5. Run both `scripts/check.sh` and `scripts/check.sh --all` when the environment supports the full tier.
