from __future__ import annotations

import math
import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.campaigns.domain import TargetStatus
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.executions.models import ExecutionStatus, PublishingExecution


class ExecutionRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list_targets(
        self,
        tenant_id: uuid.UUID,
        *,
        status: TargetStatus | None = None,
        campaign_id: uuid.UUID | None = None,
        group_id: uuid.UUID | None = None,
        scheduled_from: datetime | None = None,
        scheduled_to: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[tuple[CampaignTarget, Campaign]], int]:
        conditions = [Campaign.tenant_id == tenant_id]
        if status is not None:
            conditions.append(CampaignTarget.status == status)
        if campaign_id is not None:
            conditions.append(CampaignTarget.campaign_id == campaign_id)
        if group_id is not None:
            conditions.append(CampaignTarget.group_id == group_id)
        if scheduled_from is not None:
            conditions.append(CampaignTarget.scheduled_at >= scheduled_from)
        if scheduled_to is not None:
            conditions.append(CampaignTarget.scheduled_at <= scheduled_to)

        base = (
            select(CampaignTarget, Campaign)
            .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
            .where(*conditions)
        )
        total = (
            await self.db.scalar(
                select(func.count())
                .select_from(CampaignTarget)
                .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
                .where(*conditions)
            )
            or 0
        )
        rows = (
            await self.db.execute(
                base.order_by(CampaignTarget.scheduled_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).all()
        return [(row[0], row[1]) for row in rows], total

    async def list_attempts(
        self,
        tenant_id: uuid.UUID,
        *,
        target_id: uuid.UUID | None = None,
        status: ExecutionStatus | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[PublishingExecution], int]:
        conditions = [Campaign.tenant_id == tenant_id]
        if target_id is not None:
            conditions.append(PublishingExecution.campaign_target_id == target_id)
        if status is not None:
            conditions.append(PublishingExecution.status == status)
        join = PublishingExecution.__table__.join(
            CampaignTarget, PublishingExecution.campaign_target_id == CampaignTarget.id
        ).join(Campaign, CampaignTarget.campaign_id == Campaign.id)
        total = await self.db.scalar(select(func.count()).select_from(join).where(*conditions)) or 0
        rows = await self.db.scalars(
            select(PublishingExecution)
            .join(CampaignTarget, PublishingExecution.campaign_target_id == CampaignTarget.id)
            .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
            .where(*conditions)
            .order_by(PublishingExecution.started_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(rows), total

    @staticmethod
    def pages(total: int, page_size: int) -> int:
        return max(1, math.ceil(total / page_size)) if total else 0
