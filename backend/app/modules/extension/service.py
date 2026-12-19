from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import (
    ConflictError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.infrastructure.storage.media import MediaStorage
from app.modules.campaigns.domain import TargetStatus, compute_campaign_status, utcnow
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.campaigns.repository import CampaignRepository
from app.modules.executions.models import ExecutionStatus, PublishingExecution
from app.modules.extension.domain import (
    CLAIM_EXPIRED_STATUS,
    DEFAULT_MAX_DELAY_S,
    DEFAULT_MAX_PER_DAY,
    DEFAULT_MAX_PER_HOUR,
    DEFAULT_MIN_DELAY_S,
    EXTENSION_ASSIST_ADAPTER,
    PAIRING_CODE_TTL_MINUTES,
    EffectiveLimits,
    ReportOutcome,
    caps_reached,
    checkpoint_cooldown,
    claim_lease,
    generate_device_token,
    generate_pairing_code,
    hash_secret,
    heartbeat_is_fresh,
    next_pacing_delay,
    normalize_pairing_code,
)
from app.modules.extension.models import (
    ExtensionClaim,
    ExtensionDevice,
    ExtensionPairingCode,
    ExtensionSettings,
)
from app.modules.extension.repository import ExtensionRepository
from app.modules.extension.schemas import (
    DeviceRead,
    EffectiveCaps,
    ExtensionJob,
    ExtensionSettingsRead,
    ExtensionSettingsUpdate,
    HeartbeatRead,
    JobGroup,
    JobMedia,
    JobPost,
    JobReportRead,
    PairingCodeRead,
    PairRequest,
    PairResponse,
    ReportRequest,
    UsageRead,
)
from app.modules.history.activity import record_activity
from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup
from app.modules.tenancy.context import TenantContext

LEASE_EXPIRED_MESSAGE = (
    "The extension did not report before its lease expired; the outcome could not be "
    "verified. Check the group before resolving."
)


class ExtensionService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = ExtensionRepository(db)

    # ------------------------------------------------------------ owner side

    async def create_pairing_code(self, ctx: TenantContext) -> PairingCodeRead:
        code = generate_pairing_code()
        now = utcnow()
        expires_at = now + timedelta(minutes=PAIRING_CODE_TTL_MINUTES)
        # One live code per user: generating a new one invalidates the previous
        # unconsumed codes, keeping the brute-force surface minimal.
        await self.db.execute(
            update(ExtensionPairingCode)
            .where(
                ExtensionPairingCode.user_id == ctx.user_id,
                ExtensionPairingCode.tenant_id == ctx.tenant_id,
                ExtensionPairingCode.consumed_at.is_(None),
            )
            .values(consumed_at=now)
        )
        self.db.add(
            ExtensionPairingCode(
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                code_hash=hash_secret(normalize_pairing_code(code)),
                expires_at=expires_at,
            )
        )
        await self.db.commit()
        return PairingCodeRead(code=code, expires_at=expires_at)

    async def pair(self, data: PairRequest) -> PairResponse:
        name = data.device_name.strip()
        if not name:
            raise ValidationError("Device name is required")
        now = utcnow()
        row = await self.repo.pairing_code_by_hash(hash_secret(normalize_pairing_code(data.code)))
        if row is None or row.consumed_at is not None or row.expires_at < now:
            raise ValidationError("Pairing code is invalid or expired")
        consumed = await self.db.execute(
            update(ExtensionPairingCode)
            .where(
                ExtensionPairingCode.id == row.id,
                ExtensionPairingCode.consumed_at.is_(None),
            )
            .values(consumed_at=now)
            .returning(ExtensionPairingCode.id)
        )
        if consumed.scalar_one_or_none() is None:
            await self.db.rollback()
            raise ValidationError("Pairing code is invalid or expired")
        token = generate_device_token()
        device = ExtensionDevice(
            tenant_id=row.tenant_id,
            user_id=row.user_id,
            name=name,
            token_hash=hash_secret(token),
            last_seen_at=now,
        )
        self.db.add(device)
        await self.db.commit()
        await self.db.refresh(device)
        return PairResponse(device_token=token, device_id=device.id)

    async def list_devices(self, ctx: TenantContext) -> list[DeviceRead]:
        now = utcnow()
        devices = await self.repo.devices_for_tenant(ctx.tenant_id)
        return [
            DeviceRead(
                id=device.id,
                name=device.name,
                last_seen_at=device.last_seen_at,
                revoked_at=device.revoked_at,
                created_at=device.created_at,
                online=device.revoked_at is None and heartbeat_is_fresh(device.last_seen_at, now),
            )
            for device in devices
        ]

    async def revoke_device(self, ctx: TenantContext, device_id: uuid.UUID) -> None:
        device = await self.repo.device_for_tenant(ctx.tenant_id, device_id)
        if device is None:
            raise NotFoundError("Extension device not found")
        if device.revoked_at is None:
            device.revoked_at = utcnow()
            await self.db.commit()

    async def read_settings(self, ctx: TenantContext) -> ExtensionSettingsRead:
        limits = await self.limits(ctx.tenant_id)
        return self._settings_read(limits)

    async def update_settings(
        self, ctx: TenantContext, data: ExtensionSettingsUpdate
    ) -> ExtensionSettingsRead:
        row = await self._settings_row(ctx.tenant_id)
        # Explicit nulls are ignored (exclude_none), so a NOT NULL column can
        # never be nulled by a partial PATCH.
        for field, value in data.model_dump(exclude_unset=True, exclude_none=True).items():
            setattr(row, field, value)
        if row.min_delay_s > row.max_delay_s:
            raise ValidationError("min_delay_s cannot be greater than max_delay_s")
        if row.max_per_hour > row.max_per_day:
            raise ValidationError("max_per_hour cannot be greater than max_per_day")
        await self.db.commit()
        await self.db.refresh(row)
        return self._settings_read(self._limits_from(row))

    # ----------------------------------------------------------- device side

    async def heartbeat(self, device: ExtensionDevice) -> HeartbeatRead:
        now = utcnow()
        device.last_seen_at = now
        expired = await self.sweep_expired(device.tenant_id, now)
        limits = await self.limits(device.tenant_id)
        hourly, daily = await self._usage(device.tenant_id, now)
        await self.db.commit()
        return HeartbeatRead(
            device_id=device.id,
            online=True,
            server_time=now,
            caps=EffectiveCaps(
                enabled=limits.enabled,
                max_per_hour=limits.max_per_hour,
                max_per_day=limits.max_per_day,
                min_delay_s=limits.min_delay_s,
                max_delay_s=limits.max_delay_s,
                cooldown_until=limits.cooldown_until,
            ),
            usage=UsageRead(hour=hourly, day=daily),
            expired_claims=expired,
        )

    async def claim(self, device: ExtensionDevice) -> ExtensionJob | None:
        now = utcnow()
        limits = await self.limits(device.tenant_id)
        if not limits.enabled:
            raise PermissionDeniedError(
                "Browser extension publishing is disabled for this workspace"
            )
        if not heartbeat_is_fresh(device.last_seen_at, now):
            raise ConflictError("Send a heartbeat before claiming jobs")

        # Commit the lease sweep before any claim attempt: a later rollback on a
        # lost claim race must not discard the UNKNOWN transitions.
        await self.sweep_expired(device.tenant_id, now)
        await self.db.commit()

        # The extension only asks for a job when it holds none, so an active
        # claim here means it lost the job (lost response, killed worker).
        # Expiring it to UNKNOWN is the honest move: re-delivering it could
        # publish twice.
        active = await self.repo.active_claim_for_device(device.id, now)
        if active is not None:
            await self._expire_claim(active, now, require_expired=False)
            await self.db.commit()
            return None

        if limits.cooldown_until is not None and limits.cooldown_until > now:
            return None
        hourly, daily = await self._usage(device.tenant_id, now)
        if caps_reached(limits, hourly=hourly, daily=daily):
            return None

        target = await self.repo.claimable_target(device.tenant_id)
        if target is None:
            return None

        # claimed_at stays NULL on purpose: the engine's stale-execution
        # recovery must not turn a valid 15-minute extension lease into
        # UNKNOWN after its shorter processing timeout. The claim lease is the
        # authority here and is swept by the extension module.
        #
        # Campaign cancellation and group deactivation are re-checked inside
        # this atomic UPDATE, so a target cancelled after the select above is
        # never handed out.
        claimed = await self.db.execute(
            update(CampaignTarget)
            .where(
                CampaignTarget.id == target.id,
                CampaignTarget.status == TargetStatus.REQUIRES_ACTION,
                CampaignTarget.campaign_id.in_(
                    select(Campaign.id).where(Campaign.cancelled_at.is_(None))
                ),
                CampaignTarget.group_id.in_(
                    select(FacebookGroup.id).where(FacebookGroup.status == GroupStatus.ACTIVE)
                ),
            )
            .values(
                status=TargetStatus.PROCESSING,
                claim_token=uuid.uuid4(),
                claimed_at=None,
            )
            .returning(CampaignTarget.id)
        )
        if claimed.scalar_one_or_none() is None:
            await self.db.rollback()
            return None

        # A claim row may exist from a previous attempt; after a human retry it
        # is reused for the new attempt (the audit trail lives in the activity
        # log and the publishing executions, not in this row).
        claim = await self.repo.claim_for_target(target.id)
        if claim is None:
            claim = ExtensionClaim(
                tenant_id=device.tenant_id,
                target_id=target.id,
                device_id=device.id,
                lease_expires_at=claim_lease(now),
            )
            self.db.add(claim)
        else:
            claim.device_id = device.id
            claim.lease_expires_at = claim_lease(now)
            claim.report_status = None
            claim.report_reason = None
            claim.reported_at = None
        try:
            await self.db.commit()
        except IntegrityError:
            # Another device won the unique target claim; it will get the job.
            await self.db.rollback()
            return None
        await self.db.refresh(claim)
        return await self._job_for(claim)

    async def media(
        self, device: ExtensionDevice, target_id: uuid.UUID, media_id: int
    ) -> tuple[bytes, str, str]:
        now = utcnow()
        claim = await self.repo.claim_for_target(target_id)
        if (
            claim is None
            or claim.device_id != device.id
            or claim.tenant_id != device.tenant_id
            or claim.reported_at is not None
            or claim.lease_expires_at < now
        ):
            raise NotFoundError("Job media not found")
        row = await self.repo.target_for_tenant(device.tenant_id, target_id)
        if row is None:
            raise NotFoundError("Job media not found")
        _target, campaign = row
        media = list((campaign.content_snapshot or {}).get("media") or [])
        if media_id < 0 or media_id >= len(media):
            raise NotFoundError("Media not found in the approved snapshot")
        item = media[media_id]
        path = item.get("path")
        if not path:
            raise NotFoundError("Media not found in the approved snapshot")
        storage = MediaStorage(settings.media_root)
        try:
            data = storage.read(path)
        except FileNotFoundError as exc:
            raise NotFoundError("Snapshot media is missing") from exc
        if not storage.verify(path, item.get("checksum", "")):
            raise NotFoundError("Snapshot media is corrupted (checksum mismatch)")
        return (
            data,
            item.get("mime_type", "application/octet-stream"),
            item.get("file_name", "image"),
        )

    async def report(
        self, device: ExtensionDevice, target_id: uuid.UUID, data: ReportRequest
    ) -> JobReportRead:
        now = utcnow()
        claim = await self.repo.claim_for_target(target_id)
        if claim is None or claim.device_id != device.id or claim.tenant_id != device.tenant_id:
            raise NotFoundError("Claim not found for this device")
        if claim.reported_at is not None:
            # Idempotent: a retried report (lost response) returns the stored result.
            return await self._stored_report(device.tenant_id, target_id)
        if claim.lease_expires_at < now:
            await self._expire_claim(claim, now)
            await self.db.commit()
            raise ConflictError(
                "The claim lease expired; the outcome is UNKNOWN. Resolve it in Grupora."
            )
        target = await self.db.get(CampaignTarget, target_id)
        if target is None or target.status is not TargetStatus.PROCESSING:
            raise ConflictError("The target is not being processed by the extension")

        # First report wins: the conditional update serializes concurrent
        # duplicate reports, and a lost race returns the stored outcome.
        won = await self.db.execute(
            update(ExtensionClaim)
            .where(ExtensionClaim.id == claim.id, ExtensionClaim.reported_at.is_(None))
            .values(
                report_status=data.outcome.value,
                report_reason=data.reason,
                reported_at=now,
            )
            .returning(ExtensionClaim.id)
        )
        if won.scalar_one_or_none() is None:
            await self.db.rollback()
            return await self._stored_report(device.tenant_id, target_id)

        limits = await self.limits(device.tenant_id)
        row = await self._settings_row(device.tenant_id)

        if data.outcome is ReportOutcome.PUBLISHED:
            target.status = TargetStatus.PUBLISHED
            target.completed_at = now
            target.last_error = None
            execution_status = ExecutionStatus.PUBLISHED
            execution_message = None
        elif data.outcome is ReportOutcome.FAILED:
            target.status = TargetStatus.FAILED
            target.completed_at = now
            target.last_error = data.reason or "The extension reported a failure"
            execution_status = ExecutionStatus.FAILED
            execution_message = target.last_error
        elif data.outcome is ReportOutcome.TIMEOUT:
            # The submit may already have happened: the outcome is unverifiable,
            # so it becomes UNKNOWN and needs a human, never an automatic retry.
            target.status = TargetStatus.UNKNOWN
            target.completed_at = now
            target.last_error = data.reason or (
                "The extension timed out; the outcome could not be verified"
            )
            execution_status = ExecutionStatus.UNKNOWN
            execution_message = target.last_error
        else:
            target.status = TargetStatus.REQUIRES_ACTION
            target.last_error = data.reason or (
                "The extension stopped on a checkpoint or warning; the queue is paused"
            )
            execution_status = ExecutionStatus.REQUIRES_ACTION
            execution_message = target.last_error

        target.claim_token = None
        target.claimed_at = None

        if data.outcome.stops_queue:
            row.cooldown_until = max(row.cooldown_until or now, checkpoint_cooldown(limits, now))
        else:
            # A normal report must never shorten an active checkpoint pause.
            row.cooldown_until = max(
                row.cooldown_until or now, now + next_pacing_delay(limits)
            )

        await self._sync_campaign(target.campaign_id)
        await self._sync_execution(target_id, execution_status, execution_message, now)
        record_activity(
            self.db,
            tenant_id=device.tenant_id,
            user_id=device.user_id,
            entity_type="campaign_target",
            entity_id=target_id,
            action="target.extension_reported",
            metadata={
                "device_id": str(device.id),
                "outcome": data.outcome.value,
                "reason": data.reason or "",
            },
        )
        await self.db.commit()
        return JobReportRead(
            target_id=target.id,
            status=target.status,
            cooldown_until=row.cooldown_until,
        )

    async def _stored_report(self, tenant_id: uuid.UUID, target_id: uuid.UUID) -> JobReportRead:
        target = await self.db.get(CampaignTarget, target_id)
        limits = await self.limits(tenant_id)
        return JobReportRead(
            target_id=target_id,
            status=target.status if target is not None else TargetStatus.UNKNOWN,
            cooldown_until=limits.cooldown_until,
        )

    # ------------------------------------------------------------- lifecycle

    async def sweep_expired(self, tenant_id: uuid.UUID, now: datetime | None = None) -> int:
        now = now or utcnow()
        claims = await self.repo.expired_claims(now, tenant_id)
        for claim in claims:
            await self._expire_claim(claim, now)
        return len(claims)

    async def sweep_expired_all(self, now: datetime | None = None) -> int:
        now = now or utcnow()
        claims = await self.repo.expired_claims(now)
        for claim in claims:
            await self._expire_claim(claim, now)
        if claims:
            await self.db.commit()
        return len(claims)

    async def _expire_claim(
        self, claim: ExtensionClaim, now: datetime, *, require_expired: bool = True
    ) -> None:
        # Conditional update: a report committed concurrently must win and keep
        # its audit row instead of being overwritten as EXPIRED. With
        # require_expired the update also refuses to clobber a renewed lease.
        conditions = [ExtensionClaim.id == claim.id, ExtensionClaim.reported_at.is_(None)]
        if require_expired:
            conditions.append(ExtensionClaim.lease_expires_at < now)
        expired = await self.db.execute(
            update(ExtensionClaim)
            .where(*conditions)
            .values(
                report_status=CLAIM_EXPIRED_STATUS,
                reported_at=now,
                report_reason=claim.report_reason or "Lease expired without a report",
            )
            .returning(ExtensionClaim.id)
        )
        if expired.scalar_one_or_none() is None:
            return
        target = await self.db.get(CampaignTarget, claim.target_id)
        if target is None or target.status is not TargetStatus.PROCESSING:
            return
        target.status = TargetStatus.UNKNOWN
        target.completed_at = now
        target.last_error = LEASE_EXPIRED_MESSAGE
        target.claim_token = None
        target.claimed_at = None
        await self._sync_campaign(target.campaign_id)
        await self._sync_execution(target.id, ExecutionStatus.UNKNOWN, LEASE_EXPIRED_MESSAGE, now)
        record_activity(
            self.db,
            tenant_id=claim.tenant_id,
            user_id=await self._target_user_id(target),
            entity_type="campaign_target",
            entity_id=target.id,
            action="target.extension_lease_expired",
            metadata={"device_id": str(claim.device_id)},
        )

    # ---------------------------------------------------------------- helpers

    async def _target_user_id(self, target: CampaignTarget) -> uuid.UUID:
        campaign = await self.db.get(Campaign, target.campaign_id)
        if campaign is None:
            return target.tenant_id
        return campaign.user_id

    async def _sync_campaign(self, campaign_id: uuid.UUID) -> None:
        campaign = await self.db.get(Campaign, campaign_id)
        if campaign is None:
            return
        targets = await CampaignRepository(self.db).targets_for_campaign(campaign_id)
        campaign.status = compute_campaign_status([target.status for target in targets])

    async def _sync_execution(
        self,
        target_id: uuid.UUID,
        status: ExecutionStatus,
        message: str | None,
        now: datetime,
    ) -> None:
        execution = await self.db.scalar(
            select(PublishingExecution)
            .where(
                PublishingExecution.campaign_target_id == target_id,
                PublishingExecution.adapter == EXTENSION_ASSIST_ADAPTER,
            )
            .order_by(PublishingExecution.attempt_number.desc())
            .limit(1)
        )
        if execution is None:
            return
        execution.status = status
        execution.finished_at = now
        execution.error_message = message

    async def _job_for(self, claim: ExtensionClaim) -> ExtensionJob | None:
        target = await self.db.get(CampaignTarget, claim.target_id)
        if target is None:
            return None
        campaign = await self.db.get(Campaign, target.campaign_id)
        if campaign is None:
            return None
        snapshot = campaign.content_snapshot or {}
        group = target.group_snapshot or {}
        media = [
            JobMedia(
                id=index,
                file_name=item.get("file_name", ""),
                mime_type=item.get("mime_type", ""),
                file_size=int(item.get("file_size", 0) or 0),
                checksum=item.get("checksum", ""),
            )
            for index, item in enumerate(snapshot.get("media") or [])
        ]
        return ExtensionJob(
            target_id=target.id,
            lease_expires_at=claim.lease_expires_at,
            group=JobGroup(
                id=target.group_id,
                name=group.get("name", "Unknown group"),
                url=group.get("url", ""),
            ),
            post=JobPost(text=str(snapshot.get("text") or ""), media=media),
        )

    async def limits(self, tenant_id: uuid.UUID) -> EffectiveLimits:
        row = await self.repo.settings_for(tenant_id)
        return self._limits_from(row) if row is not None else EffectiveLimits()

    @staticmethod
    def _limits_from(row: ExtensionSettings) -> EffectiveLimits:
        return EffectiveLimits(
            enabled=row.enabled,
            max_per_hour=row.max_per_hour,
            max_per_day=row.max_per_day,
            min_delay_s=row.min_delay_s,
            max_delay_s=row.max_delay_s,
            cooldown_until=row.cooldown_until,
        )

    @staticmethod
    def _settings_read(limits: EffectiveLimits) -> ExtensionSettingsRead:
        return ExtensionSettingsRead(
            enabled=limits.enabled,
            max_per_hour=limits.max_per_hour,
            max_per_day=limits.max_per_day,
            min_delay_s=limits.min_delay_s,
            max_delay_s=limits.max_delay_s,
            cooldown_until=limits.cooldown_until,
        )

    async def _settings_row(self, tenant_id: uuid.UUID) -> ExtensionSettings:
        row = await self.repo.settings_for(tenant_id)
        if row is None:
            row = ExtensionSettings(
                tenant_id=tenant_id,
                enabled=False,
                max_per_hour=DEFAULT_MAX_PER_HOUR,
                max_per_day=DEFAULT_MAX_PER_DAY,
                min_delay_s=DEFAULT_MIN_DELAY_S,
                max_delay_s=DEFAULT_MAX_DELAY_S,
            )
            self.db.add(row)
        return row

    async def _usage(self, tenant_id: uuid.UUID, now: datetime) -> tuple[int, int]:
        hourly = await self.repo.reported_claims_since(tenant_id, now - timedelta(hours=1))
        daily = await self.repo.reported_claims_since(tenant_id, now - timedelta(days=1))
        active = await self.repo.active_claims(tenant_id, now)
        return hourly + active, daily + active
