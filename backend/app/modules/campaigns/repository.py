from __future__ import annotations

import math
import uuid
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.modules.campaigns.domain import CampaignStatus, TargetStatus
from app.modules.campaigns.models import Campaign, CampaignTarget


class CampaignRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list(
        self,
        tenant_id: uuid.UUID,
        *,
        status: CampaignStatus | None = None,
        scheduled_from: datetime | None = None,
        scheduled_to: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Campaign], int]:
        conditions = [Campaign.tenant_id == tenant_id]
        if status is not None:
            conditions.append(Campaign.status == status)
        if scheduled_from is not None:
            conditions.append(Campaign.scheduled_at >= scheduled_from)
        if scheduled_to is not None:
            conditions.append(Campaign.scheduled_at <= scheduled_to)
        total = (
            await self.db.scalar(select(func.count()).select_from(Campaign).where(*conditions)) or 0
        )
        result = await self.db.scalars(
            select(Campaign)
            .options(joinedload(Campaign.targets))
            .where(*conditions)
            .order_by(Campaign.scheduled_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.unique()), total

    async def calendar(
        self, tenant_id: uuid.UUID, start: datetime, end: datetime
    ) -> list[Campaign]:
        result = await self.db.scalars(
            select(Campaign)
            .options(joinedload(Campaign.targets))
            .where(
                Campaign.tenant_id == tenant_id,
                Campaign.scheduled_at >= start,
                Campaign.scheduled_at <= end,
            )
            .order_by(Campaign.scheduled_at.asc())
        )
        return list(result.unique())

    async def get(self, tenant_id: uuid.UUID, campaign_id: uuid.UUID) -> Campaign | None:
        return await self.db.scalar(
            select(Campaign)
            .options(joinedload(Campaign.targets))
            .where(Campaign.id == campaign_id, Campaign.tenant_id == tenant_id)
        )

    async def get_target(
        self, tenant_id: uuid.UUID, target_id: uuid.UUID
    ) -> tuple[CampaignTarget, Campaign] | None:
        row = (
            await self.db.execute(
                select(CampaignTarget, Campaign)
                .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
                .where(CampaignTarget.id == target_id, Campaign.tenant_id == tenant_id)
            )
        ).first()
        return (row[0], row[1]) if row else None

    async def due_targets(self, now: datetime, limit: int) -> list[CampaignTarget]:
        result = await self.db.scalars(
            select(CampaignTarget)
            .where(
                CampaignTarget.status == TargetStatus.SCHEDULED,
                CampaignTarget.scheduled_at <= now,
            )
            .order_by(CampaignTarget.scheduled_at.asc())
            .limit(limit)
        )
        return list(result)

    async def stale_processing(self, cutoff: datetime) -> list[CampaignTarget]:
        result = await self.db.scalars(
            select(CampaignTarget).where(
                CampaignTarget.status == TargetStatus.PROCESSING,
                CampaignTarget.claimed_at.is_not(None),
                CampaignTarget.claimed_at < cutoff,
            )
        )
        return list(result)

    async def claim_target(self, target_id: uuid.UUID, now: datetime) -> uuid.UUID | None:
        """Atomically move SCHEDULED -> PROCESSING. Only one caller can win."""
        token = uuid.uuid4()
        result = await self.db.execute(
            update(CampaignTarget)
            .where(
                CampaignTarget.id == target_id,
                CampaignTarget.status == TargetStatus.SCHEDULED,
                CampaignTarget.scheduled_at <= now,
            )
            .values(status=TargetStatus.PROCESSING, claim_token=token, claimed_at=now)
            .returning(CampaignTarget.id)
        )
        claimed = result.scalar_one_or_none()
        await self.db.commit()
        return token if claimed is not None else None

    async def targets_for_campaign(self, campaign_id: uuid.UUID) -> list[CampaignTarget]:
        result = await self.db.scalars(
            select(CampaignTarget)
            .where(CampaignTarget.campaign_id == campaign_id)
            .order_by(CampaignTarget.created_at)
        )
        return list(result)

    async def counts_by_status(self, tenant_id: uuid.UUID) -> dict[TargetStatus, int]:
        rows = await self.db.execute(
            select(CampaignTarget.status, func.count())
            .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
            .where(Campaign.tenant_id == tenant_id)
            .group_by(CampaignTarget.status)
        )
        return {status: count for status, count in rows}

    @staticmethod
    def pages(total: int, page_size: int) -> int:
        return max(1, math.ceil(total / page_size)) if total else 0
