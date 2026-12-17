from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.campaigns.domain import CampaignStatus, TargetStatus, utcnow
from app.modules.campaigns.models import Campaign
from app.modules.campaigns.repository import CampaignRepository
from app.modules.content.models import Post, PostStatus
from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup
from app.modules.history.models import ActivityLog
from app.modules.overview.schemas import (
    ActivityEntry,
    GroupStats,
    OverviewResponse,
    PostStats,
    UpcomingCampaign,
)


async def build_overview(db: AsyncSession, tenant_id: uuid.UUID) -> OverviewResponse:
    groups_total = (
        await db.scalar(
            select(func.count())
            .select_from(FacebookGroup)
            .where(FacebookGroup.tenant_id == tenant_id)
        )
        or 0
    )
    groups_active = (
        await db.scalar(
            select(func.count())
            .select_from(FacebookGroup)
            .where(FacebookGroup.tenant_id == tenant_id, FacebookGroup.status == GroupStatus.ACTIVE)
        )
        or 0
    )
    posts_total = (
        await db.scalar(select(func.count()).select_from(Post).where(Post.tenant_id == tenant_id))
        or 0
    )
    posts_drafts = (
        await db.scalar(
            select(func.count())
            .select_from(Post)
            .where(Post.tenant_id == tenant_id, Post.status == PostStatus.DRAFT)
        )
        or 0
    )

    campaign_rows = await db.execute(
        select(Campaign.status, func.count())
        .where(Campaign.tenant_id == tenant_id)
        .group_by(Campaign.status)
    )
    campaign_counts = {status.value: 0 for status in CampaignStatus}
    for status, count in campaign_rows:
        campaign_counts[status.value] = count

    target_counts = await CampaignRepository(db).counts_by_status(tenant_id)
    targets = {status.value: target_counts.get(status, 0) for status in TargetStatus}

    upcoming_rows = (
        await db.scalars(
            select(Campaign)
            .options(selectinload(Campaign.targets))
            .where(Campaign.tenant_id == tenant_id, Campaign.scheduled_at >= utcnow())
            .order_by(Campaign.scheduled_at.asc())
            .limit(5)
        )
    ).unique()
    upcoming = [
        UpcomingCampaign(
            id=campaign.id,
            name=campaign.name,
            scheduled_at=campaign.scheduled_at,
            status=campaign.status.value,
            target_count=len(campaign.targets),
        )
        for campaign in upcoming_rows
    ]

    activity_rows = await db.scalars(
        select(ActivityLog)
        .where(ActivityLog.tenant_id == tenant_id)
        .order_by(ActivityLog.created_at.desc())
        .limit(10)
    )
    recent_activity = [
        ActivityEntry(
            id=entry.id,
            entity_type=entry.entity_type,
            entity_id=entry.entity_id,
            action=entry.action,
            metadata=entry.meta or {},
            created_at=entry.created_at,
        )
        for entry in activity_rows
    ]

    return OverviewResponse(
        groups=GroupStats(total=groups_total, active=groups_active),
        posts=PostStats(total=posts_total, drafts=posts_drafts),
        campaigns=campaign_counts,
        targets=targets,
        upcoming=upcoming,
        recent_activity=recent_activity,
    )
