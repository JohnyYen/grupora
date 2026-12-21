"""Protected scheduler endpoint for external cron drivers.

Vercel Cron calls it with ``Authorization: Bearer $CRON_SECRET`` (GET only on
the Hobby plan, once per day). Supabase Cron or an external worker can call it
with the same bearer token or ``X-Scheduler-Secret``. The secret lives only in
server-side environment variables and is never shipped to the frontend.
"""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Request

from app.core.config.settings import settings
from app.core.database.deps import DbSession
from app.core.exceptions.errors import AppError, AuthenticationError
from app.infrastructure.scheduler.runner import run_scheduler_tick

router = APIRouter(prefix="/internal/scheduler", tags=["scheduler"])


def _presented_secret(request: Request) -> str | None:
    header = request.headers.get("x-scheduler-secret")
    if header:
        return header
    scheme, _, value = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer" and value:
        return value
    return None


@router.api_route("/tick", methods=["GET", "POST"])
async def internal_tick(request: Request, db: DbSession) -> dict:
    """Run one scheduler pass. Duplicate invocations are safe: targets are claimed atomically."""
    if not settings.scheduler_enabled:
        raise AppError("The scheduler is disabled", code="scheduler_disabled", status_code=503)
    secret = settings.scheduler_secret.strip()
    if not secret:
        raise AppError(
            "The scheduler secret is not configured",
            code="scheduler_not_configured",
            status_code=503,
        )
    presented = _presented_secret(request)
    if presented is None or not hmac.compare_digest(presented, secret):
        raise AuthenticationError("Invalid scheduler credentials")

    report = await run_scheduler_tick(db)
    return report.as_dict()
