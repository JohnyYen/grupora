from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.database.deps import DbSession
from app.infrastructure.scheduler.runtime import scheduler_runtime
from app.modules.auth.dependencies import CurrentUser
from app.modules.publishing.engine import PublishEngine

router = APIRouter(prefix="/scheduler", tags=["scheduler"])


@router.get("/status")
async def scheduler_status(request: Request, user: CurrentUser) -> dict:
    runtime = getattr(request.app.state, "scheduler", scheduler_runtime)
    return runtime.status()


@router.post("/tick")
async def run_tick(user: CurrentUser, db: DbSession) -> dict:
    """Run one engine pass now (also used by the scheduler every interval)."""
    report = await PublishEngine(db).tick()
    return report.as_dict()
