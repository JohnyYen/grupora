from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import ConflictError, NotFoundError, ValidationError
from app.infrastructure.storage.media import MediaStorage
from app.modules.campaigns.domain import (
    CampaignStatus,
    TargetStatus,
    can_cancel,
    can_resolve,
    can_retry,
    compute_campaign_status,
    parse_timezone,
    to_utc,
    utcnow,
)
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.campaigns.repository import CampaignRepository
from app.modules.campaigns.schemas import (
    CampaignCreate,
    CampaignDetail,
    CampaignPage,
    CampaignProgress,
    CampaignRead,
    CampaignReschedule,
    ManualPackage,
    TargetDetail,
    TargetRead,
)
from app.modules.content.models import Post, PostStatus
from app.modules.content.repository import PostRepository
from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext


def build_progress(targets: list[CampaignTarget]) -> CampaignProgress:
    progress = CampaignProgress(total=len(targets))
    for target in targets:
        match target.status:
            case TargetStatus.PUBLISHED:
                progress.published += 1
            case TargetStatus.FAILED:
                progress.failed += 1
            case TargetStatus.CANCELLED:
                progress.cancelled += 1
            case TargetStatus.UNKNOWN:
                progress.unknown += 1
            case TargetStatus.REQUIRES_ACTION:
                progress.requires_action += 1
            case TargetStatus.PROCESSING:
                progress.processing += 1
            case _:
                progress.pending += 1
    return progress


def to_detail(campaign: Campaign) -> CampaignDetail:
    base = CampaignRead.model_validate(campaign)
    return CampaignDetail(
        **base.model_dump(),
        targets=[TargetRead.model_validate(target) for target in campaign.targets],
        progress=build_progress(campaign.targets),
    )


class CampaignService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.campaigns = CampaignRepository(db)
        self.posts = PostRepository(db)
        self.storage = MediaStorage(settings.media_root)

    # ---------------------------------------------------------------- queries

    async def list(
        self,
        ctx: TenantContext,
        *,
        status: CampaignStatus | None = None,
        scheduled_from: datetime | None = None,
        scheduled_to: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> CampaignPage:
        items, total = await self.campaigns.list(
            ctx.tenant_id,
            status=status,
            scheduled_from=scheduled_from,
            scheduled_to=scheduled_to,
            page=page,
            page_size=page_size,
        )
        return CampaignPage(
            items=[to_detail(campaign) for campaign in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=self.campaigns.pages(total, page_size),
        )

    async def get(self, ctx: TenantContext, campaign_id: uuid.UUID) -> Campaign:
        campaign = await self.campaigns.get(ctx.tenant_id, campaign_id)
        if campaign is None:
            raise NotFoundError("Campaign not found")
        return campaign

    async def get_detail(self, ctx: TenantContext, campaign_id: uuid.UUID) -> CampaignDetail:
        return to_detail(await self.get(ctx, campaign_id))

    async def get_target(
        self, ctx: TenantContext, target_id: uuid.UUID
    ) -> tuple[CampaignTarget, Campaign]:
        row = await self.campaigns.get_target(ctx.tenant_id, target_id)
        if row is None:
            raise NotFoundError("Target not found")
        return row

    # ---------------------------------------------------------------- commands

    async def _load_groups(
        self, ctx: TenantContext, group_ids: list[uuid.UUID]
    ) -> list[FacebookGroup]:
        unique_ids = list(dict.fromkeys(group_ids))
        groups = list(
            await self.db.scalars(
                select(FacebookGroup).where(
                    FacebookGroup.tenant_id == ctx.tenant_id, FacebookGroup.id.in_(unique_ids)
                )
            )
        )
        found = {group.id for group in groups}
        missing = [str(gid) for gid in unique_ids if gid not in found]
        if missing:
            raise NotFoundError(f"Groups not found: {', '.join(missing)}")
        inactive = [group.name for group in groups if group.status is not GroupStatus.ACTIVE]
        if inactive:
            raise ValidationError(f"Inactive groups cannot be targeted: {', '.join(inactive)}")
        return groups

    def _snapshot_content(self, post: Post, campaign_id: uuid.UUID) -> dict:
        media = []
        for asset in post.media:
            snapshot_path = self.storage.copy(asset.file_path, f"campaigns/{campaign_id}")
            media.append(
                {
                    "file_name": asset.file_name,
                    "mime_type": asset.mime_type,
                    "file_size": asset.file_size,
                    "checksum": asset.checksum,
                    "path": snapshot_path,
                }
            )
        return {
            "post_id": str(post.id),
            "post_updated_at": post.updated_at.isoformat(),
            "title": post.title,
            "text": post.content,
            "media": media,
            "captured_at": utcnow().isoformat(),
        }

    async def create(self, ctx: TenantContext, data: CampaignCreate) -> CampaignDetail:
        post = await self.posts.get(ctx.tenant_id, data.post_id)
        if post is None:
            raise NotFoundError("Post not found")
        if post.status is not PostStatus.READY:
            raise ValidationError("Only posts marked READY can be scheduled")
        if not post.content.strip() and not post.media:
            raise ValidationError("The post has no text or media to publish")

        groups = await self._load_groups(ctx, data.group_ids)
        parse_timezone(data.timezone)
        scheduled_at = to_utc(data.scheduled_at, data.timezone)
        if scheduled_at < utcnow() - timedelta(minutes=1):
            raise ValidationError("scheduled_at must be in the future")

        campaign_id = uuid.uuid4()
        campaign = Campaign(
            id=campaign_id,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            post_id=post.id,
            name=data.name.strip(),
            scheduled_at=scheduled_at,
            timezone=data.timezone,
            status=CampaignStatus.SCHEDULED,
            content_snapshot=self._snapshot_content(post, campaign_id),
        )
        for group in groups:
            campaign.targets.append(
                CampaignTarget(
                    tenant_id=ctx.tenant_id,
                    group_id=group.id,
                    status=TargetStatus.SCHEDULED,
                    scheduled_at=scheduled_at,
                    group_snapshot={
                        "group_id": str(group.id),
                        "name": group.name,
                        "url": group.normalized_url,
                        "target_kind": group.target_kind.value,
                        "external_id": group.external_id,
                    },
                )
            )
        self.db.add(campaign)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign",
            entity_id=campaign.id,
            action="campaign.scheduled",
            metadata={
                "name": campaign.name,
                "targets": len(groups),
                "scheduled_at": scheduled_at.isoformat(),
            },
        )
        await self.db.commit()
        return await self.get_detail(ctx, campaign.id)

    def _recompute_status(self, campaign: Campaign) -> None:
        campaign.status = compute_campaign_status([t.status for t in campaign.targets])

    async def cancel(self, ctx: TenantContext, campaign_id: uuid.UUID) -> CampaignDetail:
        campaign = await self.get(ctx, campaign_id)
        now = utcnow()
        cancelled = 0
        for target in campaign.targets:
            if can_cancel(target.status):
                target.status = TargetStatus.CANCELLED
                cancelled += 1
        campaign.cancelled_at = now
        self._recompute_status(campaign)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign",
            entity_id=campaign.id,
            action="campaign.cancelled",
            metadata={"cancelled_targets": cancelled},
        )
        await self.db.commit()
        return await self.get_detail(ctx, campaign.id)

    async def reschedule(
        self, ctx: TenantContext, campaign_id: uuid.UUID, data: CampaignReschedule
    ) -> CampaignDetail:
        campaign = await self.get(ctx, campaign_id)
        if any(not can_cancel(target.status) for target in campaign.targets):
            raise ConflictError("Campaign already started; only pending targets can be retried")
        tz_name = data.timezone or campaign.timezone
        parse_timezone(tz_name)
        scheduled_at = to_utc(data.scheduled_at, tz_name)
        if scheduled_at < utcnow() - timedelta(minutes=1):
            raise ValidationError("scheduled_at must be in the future")
        campaign.scheduled_at = scheduled_at
        campaign.timezone = tz_name
        for target in campaign.targets:
            target.scheduled_at = scheduled_at
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign",
            entity_id=campaign.id,
            action="campaign.rescheduled",
            metadata={"scheduled_at": scheduled_at.isoformat()},
        )
        await self.db.commit()
        return await self.get_detail(ctx, campaign.id)

    async def retry_target(self, ctx: TenantContext, target_id: uuid.UUID) -> TargetDetail:
        target, campaign = await self.get_target(ctx, target_id)
        if not can_retry(target.status):
            if can_resolve(target.status):
                reason = (
                    f"Target is {target.status.value}; resolve it first (mark it "
                    "published or failed) before retrying"
                )
            else:
                reason = f"Target in state {target.status.value} cannot be retried"
            raise ConflictError(reason)
        target.status = TargetStatus.SCHEDULED
        target.scheduled_at = utcnow()
        target.claim_token = None
        target.claimed_at = None
        target.completed_at = None
        target.last_error = None
        self._recompute_status(campaign)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign_target",
            entity_id=target.id,
            action="target.retry_requested",
            metadata={"attempts": target.attempt_count},
        )
        await self.db.commit()
        return await self.target_detail(ctx, target.id)

    async def cancel_target(self, ctx: TenantContext, target_id: uuid.UUID) -> TargetDetail:
        target, campaign = await self.get_target(ctx, target_id)
        if not can_cancel(target.status):
            raise ConflictError(f"Target in state {target.status.value} cannot be cancelled")
        target.status = TargetStatus.CANCELLED
        self._recompute_status(campaign)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign_target",
            entity_id=target.id,
            action="target.cancelled",
        )
        await self.db.commit()
        return await self.target_detail(ctx, target.id)

    async def resolve_target(
        self, ctx: TenantContext, target_id: uuid.UUID, outcome: TargetStatus, note: str | None
    ) -> TargetDetail:
        target, campaign = await self.get_target(ctx, target_id)
        if not can_resolve(target.status):
            raise ConflictError(f"Target in state {target.status.value} does not need resolution")
        if outcome not in (TargetStatus.PUBLISHED, TargetStatus.FAILED):
            raise ValidationError("Outcome must be PUBLISHED or FAILED")
        previous = target.status
        target.status = outcome
        target.completed_at = utcnow()
        target.last_error = (
            None if outcome is TargetStatus.PUBLISHED else (note or "Marked as failed")
        )
        self._recompute_status(campaign)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="campaign_target",
            entity_id=target.id,
            action="target.resolved",
            metadata={
                "previous": previous.value,
                "outcome": outcome.value,
                "note": note or "",
            },
        )
        await self.db.commit()
        return await self.target_detail(ctx, target.id)

    # ---------------------------------------------------------------- details

    async def target_detail(self, ctx: TenantContext, target_id: uuid.UUID) -> TargetDetail:
        target, campaign = await self.get_target(ctx, target_id)
        base = TargetRead.model_validate(target)
        return TargetDetail(
            **base.model_dump(),
            campaign_id=campaign.id,
            campaign_name=campaign.name,
            post_id=campaign.post_id,
            idempotency_key=target.idempotency_key,
        )

    async def manual_package(self, ctx: TenantContext, target_id: uuid.UUID) -> ManualPackage:
        target, campaign = await self.get_target(ctx, target_id)
        snapshot = campaign.content_snapshot or {}
        group = target.group_snapshot or {}
        media = [
            {
                "index": index,
                "file_name": item.get("file_name", ""),
                "mime_type": item.get("mime_type", ""),
                "file_size": item.get("file_size", 0),
                "checksum": item.get("checksum", ""),
            }
            for index, item in enumerate(snapshot.get("media", []))
        ]
        return ManualPackage(
            target_id=target.id,
            campaign_name=campaign.name,
            group_name=group.get("name", "Unknown group"),
            group_url=group.get("url", ""),
            title=snapshot.get("title", ""),
            text=snapshot.get("text", ""),
            media=media,
            prepared_at=utcnow(),
            instructions=(
                [
                    "Check the destination before taking any action: this target may already have published.",
                    "If the post is present, mark this target as PUBLISHED.",
                    "If it is absent, mark this target as FAILED before retrying.",
                ]
                if target.status is TargetStatus.UNKNOWN
                else [
                    "Open the group URL with your Facebook session.",
                    "Copy the exact approved text (and download the media).",
                    "Paste and publish it yourself, then mark this target as PUBLISHED.",
                    "If something goes wrong, mark it as FAILED so it can be retried.",
                ]
            ),
        )

    async def calendar(self, ctx: TenantContext, start: datetime, end: datetime) -> list[Campaign]:
        return await self.campaigns.calendar(ctx.tenant_id, start, end)


def campaign_now() -> datetime:
    return datetime.now(UTC)
