from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.config.settings import settings
from app.core.database.deps import DbSession
from app.infrastructure.publishers.registry import registry
from app.infrastructure.scheduler.runtime import scheduler_runtime
from app.modules.auth.dependencies import CurrentTenant
from app.modules.settings.schemas import (
    SchedulerStatus,
    SettingsRead,
    SettingsUpdate,
    StorageInfo,
)
from app.modules.settings.service import SettingsService

router = APIRouter(prefix="/settings", tags=["settings"])


def _build_read(request: Request, values: dict[str, object]) -> SettingsRead:
    runtime = getattr(request.app.state, "scheduler", scheduler_runtime)
    status = runtime.status()
    return SettingsRead(
        language=values.get("language"),
        timezone=str(values.get("timezone", "UTC")),
        max_attempts=int(values.get("max_attempts", 3) or 3),
        retry_backoff_seconds=int(values.get("retry_backoff_seconds", 60) or 0),
        notifications=dict(values.get("notifications") or {}),
        adapter_params=dict(values.get("adapter_params") or {}),
        scheduler_interval_seconds=status["interval_seconds"],
        storage=StorageInfo(
            media_root=settings.media_storage_label, max_bytes=settings.media_max_bytes
        ),
        scheduler=SchedulerStatus(**status),
        adapters=registry.names(),
    )


@router.get("", response_model=SettingsRead)
async def read_settings(request: Request, ctx: CurrentTenant, db: DbSession) -> SettingsRead:
    values = await SettingsService(db).get(ctx.tenant_id)
    return _build_read(request, values)


@router.patch("", response_model=SettingsRead)
async def update_settings(
    request: Request, data: SettingsUpdate, ctx: CurrentTenant, db: DbSession
) -> SettingsRead:
    values = await SettingsService(db).update(ctx.tenant_id, ctx.user_id, data)
    if data.scheduler_interval_seconds is not None:
        runtime = getattr(request.app.state, "scheduler", scheduler_runtime)
        runtime.reschedule(data.scheduler_interval_seconds)
    return _build_read(request, values)
