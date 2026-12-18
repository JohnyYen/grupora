from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.campaigns.domain import parse_timezone
from app.modules.settings.models import AppSetting
from app.modules.settings.runtime import DEFAULTS, load_values
from app.modules.settings.schemas import SettingsUpdate


class SettingsService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get(self, tenant_id: uuid.UUID) -> dict[str, object]:
        return await load_values(self.db, tenant_id)

    async def _upsert(
        self, tenant_id: uuid.UUID, actor_id: uuid.UUID, key: str, value: object
    ) -> None:
        row = await self.db.scalar(
            select(AppSetting).where(AppSetting.tenant_id == tenant_id, AppSetting.key == key)
        )
        if row is None:
            self.db.add(AppSetting(tenant_id=tenant_id, user_id=actor_id, key=key, value=value))
        else:
            row.value = value
            row.user_id = actor_id

    async def update(
        self, tenant_id: uuid.UUID, actor_id: uuid.UUID, data: SettingsUpdate
    ) -> dict[str, object]:
        if data.language is not None:
            await self._upsert(tenant_id, actor_id, "language", data.language)
        if data.timezone is not None:
            parse_timezone(data.timezone)
            await self._upsert(tenant_id, actor_id, "timezone", data.timezone)
        if data.max_attempts is not None:
            await self._upsert(tenant_id, actor_id, "max_attempts", data.max_attempts)
        if data.retry_backoff_seconds is not None:
            await self._upsert(
                tenant_id, actor_id, "retry_backoff_seconds", data.retry_backoff_seconds
            )
        if data.notifications is not None:
            await self._upsert(
                tenant_id, actor_id, "notifications", data.notifications.model_dump()
            )
        if data.adapter_params is not None:
            await self._upsert(
                tenant_id, actor_id, "adapter_params", data.adapter_params.model_dump()
            )
        if data.scheduler_interval_seconds is not None:
            await self._upsert(
                tenant_id, actor_id, "scheduler_interval_seconds", data.scheduler_interval_seconds
            )
        await self.db.commit()
        return await self.get(tenant_id)

    @staticmethod
    def defaults() -> dict[str, object]:
        return dict(DEFAULTS)
