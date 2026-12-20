#!/usr/bin/env bash
# Boots a disposable Grupora backend for the Playwright suite.
#
# - Uses a dedicated PostgreSQL database (default: grupora_e2e on localhost:5432)
#   so the developer database is never touched.
# - Set E2E_DATABASE_URL to a SQLite file URL (sqlite+aiosqlite:///…) to run the
#   suite without Docker or PostgreSQL; the file is recreated on every run.
# - Drops and recreates the schema, then applies the Alembic migrations, so every
#   run starts from a clean installation (owner setup flow included).
# - Runs uvicorn on a non-default port (default 8010). Group destinations use the
#   manual_assist adapter; Page destinations can use the official Graph adapter
#   pointed at the local stub through E2E_GRAPH_URL.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
E2E_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$E2E_DIR/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"

API_PORT="${E2E_API_PORT:-8010}"
WEB_PORT="${E2E_WEB_PORT:-3010}"
DATABASE_URL="${E2E_DATABASE_URL:-postgresql+asyncpg://grupora:grupora@localhost:5432/grupora_e2e}"

MEDIA_ROOT="$E2E_DIR/.tmp/media"
mkdir -p "$E2E_DIR/.tmp"
rm -rf "$MEDIA_ROOT"

export GRUPORA_ENVIRONMENT=test
# The suite signs in repeatedly from one IP; keep the auth limiter out of the way.
export GRUPORA_AUTH_RATE_LIMIT_MAX_REQUESTS=1000
export GRUPORA_DATABASE_URL="$DATABASE_URL"
export GRUPORA_SECRET_KEY="${GRUPORA_SECRET_KEY:-e2e-secret-key-0123456789-0123456789-0123456789}"
export GRUPORA_CORS_ORIGINS="http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}"
export GRUPORA_MEDIA_ROOT="$MEDIA_ROOT"
export GRUPORA_SCHEDULER_ENABLED=true
# 5s is the smallest interval the settings UI allows (its input has min=5).
export GRUPORA_SCHEDULER_INTERVAL_SECONDS="${E2E_SCHEDULER_INTERVAL_SECONDS:-5}"
export GRUPORA_SCHEDULER_BATCH_SIZE=10
export GRUPORA_DEFAULT_TIMEZONE=UTC
export GRUPORA_PROCESSING_TIMEOUT_MINUTES=10
# Local Graph API stub (scripts/graph-stub.mjs) so Page publishing is exercised
# end-to-end without ever reaching facebook.com.
export GRUPORA_FACEBOOK_GRAPH_URL="${E2E_GRAPH_URL:-http://127.0.0.1:8020}"

if [[ "$DATABASE_URL" == sqlite* ]]; then
  # SQLite path: no Docker or PostgreSQL needed. Every run starts from a fresh
  # file, mirroring the schema rebuild done for PostgreSQL below.
  DB_PATH="${DATABASE_URL#sqlite+aiosqlite:///}"
  if [ "$DB_PATH" = "$DATABASE_URL" ]; then
    DB_PATH="${DATABASE_URL#sqlite:///}"
  fi
  DB_PATH="${DB_PATH%%\?*}"
  if [ -z "$DB_PATH" ] || [ "$DB_PATH" = ":memory:" ]; then
    echo "E2E_DATABASE_URL must point at a SQLite file, not an in-memory database." >&2
    exit 1
  fi
  if [[ "$DB_PATH" != /* ]]; then
    DB_PATH="$BACKEND_DIR/${DB_PATH#./}"
  fi
  rm -f "$DB_PATH" "$DB_PATH-wal" "$DB_PATH-shm"
  mkdir -p "$(dirname "$DB_PATH")"
  echo "Using a fresh SQLite database at $DB_PATH"
  cd "$BACKEND_DIR"
  uv run alembic upgrade head
  exec uv run uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --log-level warning
fi

LIBPQ_URL="${DATABASE_URL/+asyncpg/}"
DB_NAME="${LIBPQ_URL##*/}"
DB_NAME="${DB_NAME%%\?*}"
ADMIN_URL="${LIBPQ_URL%/*}/postgres"

ready=""
for _ in $(seq 1 30); do
  if psql "$ADMIN_URL" -tAc "select 1" >/dev/null 2>&1; then
    ready="yes"
    break
  fi
  sleep 1
done
if [ -z "$ready" ]; then
  echo "PostgreSQL is not reachable at $ADMIN_URL" >&2
  echo "Start a database (docker compose up -d db) or set E2E_DATABASE_URL." >&2
  exit 1
fi

if ! psql "$ADMIN_URL" -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1; then
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DB_NAME\""
fi

# Isolate this run: kill leftover connections and rebuild the public schema.
psql "$LIBPQ_URL" -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = current_database() AND pid <> pg_backend_pid();
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
SQL

cd "$BACKEND_DIR"
uv run alembic upgrade head
exec uv run uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --log-level warning
