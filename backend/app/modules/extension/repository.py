from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.campaigns.domain import TargetStatus
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.executions.models import PublishingExecution
from app.modules.extension.domain import EXTENSION_ASSIST_ADAPTER
from app.modules.extension.models import (
    ExtensionClaim,
    ExtensionDevice,
    ExtensionPairingCode,
    ExtensionSettings,
)
from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup


class ExtensionRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ------------------------------------------------------------- settings
    async def settings_for(self, tenant_id: uuid.UUID) -> ExtensionSettings | None:
        return await self.db.scalar(
            select(ExtensionSettings).where(ExtensionSettings.tenant_id == tenant_id)
        )

    # -------------------------------------------------------------- devices
    async def device_by_token_hash(self, token_hash: str) -> ExtensionDevice | None:
        return await self.db.scalar(
            select(ExtensionDevice).where(ExtensionDevice.token_hash == token_hash)
        )

    async def device_for_tenant(
        self, tenant_id: uuid.UUID, device_id: uuid.UUID
    ) -> ExtensionDevice | None:
        return await self.db.scalar(
            select(ExtensionDevice).where(
                ExtensionDevice.id == device_id,
                ExtensionDevice.tenant_id == tenant_id,
            )
        )

    async def devices_for_tenant(self, tenant_id: uuid.UUID) -> list[ExtensionDevice]:
        rows = await self.db.scalars(
            select(ExtensionDevice)
            .where(ExtensionDevice.tenant_id == tenant_id)
            .order_by(ExtensionDevice.created_at)
        )
        return list(rows)

    async def pairing_code_by_hash(self, code_hash: str) -> ExtensionPairingCode | None:
        return await self.db.scalar(
            select(ExtensionPairingCode)
            .where(ExtensionPairingCode.code_hash == code_hash)
            .order_by(ExtensionPairingCode.created_at.desc())
        )

    # --------------------------------------------------------------- claims
    async def claim_for_target(self, target_id: uuid.UUID) -> ExtensionClaim | None:
        return await self.db.scalar(
            select(ExtensionClaim).where(ExtensionClaim.target_id == target_id)
        )

    async def active_claim_for_device(
        self, device_id: uuid.UUID, now: datetime
    ) -> ExtensionClaim | None:
        return await self.db.scalar(
            select(ExtensionClaim)
            .where(
                ExtensionClaim.device_id == device_id,
                ExtensionClaim.reported_at.is_(None),
                ExtensionClaim.lease_expires_at > now,
            )
            .order_by(ExtensionClaim.lease_expires_at.desc())
        )

    async def expired_claims(
        self, now: datetime, tenant_id: uuid.UUID | None = None
    ) -> list[ExtensionClaim]:
        conditions = [
            ExtensionClaim.reported_at.is_(None),
            ExtensionClaim.lease_expires_at < now,
        ]
        if tenant_id is not None:
            conditions.append(ExtensionClaim.tenant_id == tenant_id)
        rows = await self.db.scalars(select(ExtensionClaim).where(*conditions))
        return list(rows)

    async def claimable_target(self, tenant_id: uuid.UUID) -> CampaignTarget | None:
        """Oldest REQUIRES_ACTION target whose latest attempt was extension_assist.

        A target is eligible when it has no claim row, or when its last claim was
        reported before the current attempt started - that only happens after a
        human resolved the target and retried it, so automatic re-claims (and
        retries of stopping outcomes) remain impossible.
        """
        latest_attempt = (
            select(func.max(PublishingExecution.attempt_number))
            .where(PublishingExecution.campaign_target_id == CampaignTarget.id)
            .correlate(CampaignTarget)
            .scalar_subquery()
        )
        return await self.db.scalar(
            select(CampaignTarget)
            .join(
                PublishingExecution,
                PublishingExecution.campaign_target_id == CampaignTarget.id,
            )
            .join(Campaign, Campaign.id == CampaignTarget.campaign_id)
            .join(FacebookGroup, FacebookGroup.id == CampaignTarget.group_id)
            .outerjoin(ExtensionClaim, ExtensionClaim.target_id == CampaignTarget.id)
            .where(
                CampaignTarget.tenant_id == tenant_id,
                CampaignTarget.status == TargetStatus.REQUIRES_ACTION,
                PublishingExecution.adapter == EXTENSION_ASSIST_ADAPTER,
                PublishingExecution.attempt_number == latest_attempt,
                Campaign.cancelled_at.is_(None),
                FacebookGroup.status == GroupStatus.ACTIVE,
                or_(
                    ExtensionClaim.id.is_(None),
                    ExtensionClaim.reported_at < PublishingExecution.started_at,
                ),
            )
            .order_by(CampaignTarget.scheduled_at.asc())
            .limit(1)
        )

    async def reported_claims_since(self, tenant_id: uuid.UUID, since: datetime) -> int:
        return (
            await self.db.scalar(
                select(func.count())
                .select_from(ExtensionClaim)
                .where(
                    ExtensionClaim.tenant_id == tenant_id,
                    ExtensionClaim.reported_at.is_not(None),
                    ExtensionClaim.reported_at >= since,
                )
            )
            or 0
        )

    async def active_claims(self, tenant_id: uuid.UUID, now: datetime) -> int:
        return (
            await self.db.scalar(
                select(func.count())
                .select_from(ExtensionClaim)
                .where(
                    ExtensionClaim.tenant_id == tenant_id,
                    ExtensionClaim.reported_at.is_(None),
                    ExtensionClaim.lease_expires_at > now,
                )
            )
            or 0
        )

    # ------------------------------------------------------------- targets
    async def target_for_tenant(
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
