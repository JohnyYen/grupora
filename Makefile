# Grupora - local development from the terminal, SQLite by default.
#
#   make            # apply migrations, then run API + web together
#   make backend    # API only  (http://localhost:8000)
#   make frontend   # web only  (http://localhost:3000)
#   make install    # sync backend deps and install frontend deps
#   make migrate    # apply Alembic migrations to the SQLite file
#   make stop       # stop whatever listens on the API/web ports
#   make test       # backend tests + frontend lint/typecheck
#
# Override the database any time, e.g.:
#   make DATABASE_URL=postgresql+asyncpg://grupora:grupora@localhost:5432/grupora

BACKEND_DIR  := backend
FRONTEND_DIR := frontend
API_PORT     ?= 8000
WEB_PORT     ?= 3000
DATABASE_URL ?= sqlite+aiosqlite:///./grupora.db
API_URL      := http://localhost:$(API_PORT)/api

BACKEND_ENV  := GRUPORA_DATABASE_URL='$(DATABASE_URL)'
FRONTEND_ENV := NEXT_PUBLIC_API_URL='$(API_URL)'

.DEFAULT_GOAL := dev
.PHONY: dev backend frontend install migrate stop test

dev: migrate
	@set -e; \
	( cd $(BACKEND_DIR) && $(BACKEND_ENV) uv run uvicorn app.main:app --host 127.0.0.1 --port $(API_PORT) --reload ) & back=$$!; \
	( cd $(FRONTEND_DIR) && $(FRONTEND_ENV) npm run dev -- -p $(WEB_PORT) ) & front=$$!; \
	trap 'kill $$back $$front 2>/dev/null || true; wait 2>/dev/null || true' INT TERM EXIT; \
	wait

backend:
	cd $(BACKEND_DIR) && $(BACKEND_ENV) uv run uvicorn app.main:app --host 127.0.0.1 --port $(API_PORT) --reload

frontend:
	cd $(FRONTEND_DIR) && $(FRONTEND_ENV) npm run dev -- -p $(WEB_PORT)

install:
	cd $(BACKEND_DIR) && uv sync
	cd $(FRONTEND_DIR) && npm install

migrate:
	cd $(BACKEND_DIR) && $(BACKEND_ENV) uv run alembic upgrade head

stop:
	@for port in $(API_PORT) $(WEB_PORT); do \
		pid=$$(ss -ltnp 2>/dev/null | awk -v p=":$$port" '$$4 ~ p { if (match($$0, /pid=[0-9]+/)) { print substr($$0, RSTART+4, RLENGTH-4); exit } }'); \
		if [ -n "$$pid" ]; then echo "stopping port $$port (pid $$pid)"; kill $$pid 2>/dev/null || true; fi; \
	done

test:
	cd $(BACKEND_DIR) && uv run pytest -q
	cd $(FRONTEND_DIR) && npm run lint && npm run typecheck
