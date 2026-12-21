from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.database.deps import DbSession
from app.infrastructure.scheduler.runner import run_scheduler_tick
from app.infrastructure.scheduler.runtime import scheduler_runtime
from app.modules.auth.dependencies import CurrentUser

router = APIRouter(prefix="/scheduler", tags=["scheduler"])


@router.get("/status")
async def scheduler_status(request: Request, user: CurrentUser) -> dict:
    runtime = getattr(request.app.state, "scheduler", scheduler_runtime)
    return runtime.status()


@router.post("/tick")
async def run_tick(user: CurrentUser, db: DbSession) -> dict:
    """Run one scheduler pass now (the same orchestration as the cron tick)."""
    report = await run_scheduler_tick(db)
    return report.as_dict()
