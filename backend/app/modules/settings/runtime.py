from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.modules.settings.models import AppSetting

DEFAULTS: dict[str, object] = {
    "language": None,
    "timezone": settings.default_timezone,
    "scheduler_interval_seconds": settings.scheduler_interval_seconds,
    "max_attempts": settings.default_max_attempts,
    "retry_backoff_seconds": settings.retry_backoff_seconds,
    "notifications": {
        "on_failure": True,
        "on_requires_action": True,
        "on_completion": False,
    },
    "adapter_params": {
        "official_graph_enabled": True,
        "manual_assist_enabled": True,
    },
}

EDITABLE_KEYS = frozenset(DEFAULTS)


@dataclass(frozen=True)
class RuntimeSettings:
    timezone: str
    max_attempts: int
    retry_backoff_seconds: int


async def load_values(db: AsyncSession, tenant_id: uuid.UUID) -> dict[str, object]:
    rows = await db.scalars(select(AppSetting).where(AppSetting.tenant_id == tenant_id))
    values = dict(DEFAULTS)
    for row in rows:
        if row.key in DEFAULTS:
            values[row.key] = row.value
    return values


async def get_runtime_settings(db: AsyncSession, tenant_id: uuid.UUID) -> RuntimeSettings:
    values = await load_values(db, tenant_id)
    return RuntimeSettings(
        timezone=str(values.get("timezone", settings.default_timezone)),
        max_attempts=int(values.get("max_attempts", settings.default_max_attempts) or 3),
        retry_backoff_seconds=int(
            values.get("retry_backoff_seconds", settings.retry_backoff_seconds) or 0
        ),
    )
