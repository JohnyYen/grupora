from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.settings.models import AppSetting

CAMPAIGN_ONBOARDING_KEY = "onboarding.campaigns.dismissed"


class OnboardingService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def campaign_state(self, tenant_id: uuid.UUID) -> bool:
        setting = await self.db.scalar(
            select(AppSetting).where(
                AppSetting.tenant_id == tenant_id,
                AppSetting.key == CAMPAIGN_ONBOARDING_KEY,
            )
        )
        return setting.value if setting is not None and type(setting.value) is bool else False

    async def set_campaign_dismissed(
        self, tenant_id: uuid.UUID, actor_id: uuid.UUID, dismissed: bool
    ) -> bool:
        setting = await self.db.scalar(
            select(AppSetting).where(
                AppSetting.tenant_id == tenant_id,
                AppSetting.key == CAMPAIGN_ONBOARDING_KEY,
            )
        )
        if setting is None:
            setting = AppSetting(
                tenant_id=tenant_id,
                user_id=actor_id,
                key=CAMPAIGN_ONBOARDING_KEY,
                value=dismissed,
            )
            self.db.add(setting)
        else:
            setting.user_id = actor_id
            setting.value = dismissed
        await self.db.commit()
        return dismissed
