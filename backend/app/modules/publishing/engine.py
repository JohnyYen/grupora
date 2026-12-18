"""Persistent publishing engine.

The database is the queue: every due target is claimed atomically before an
adapter runs, so two workers (or a restart) can never publish the same target
twice through controlled retries. Crashed executions recover as UNKNOWN,
never as an automatic retry.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.infrastructure.publishers.base import PublishOutcome, PublishRequest, PublishResult
from app.infrastructure.publishers.registry import PublisherRegistry, registry
from app.modules.accounts.models import ConnectionStatus, ConnectionType, FacebookAccount
from app.modules.campaigns.domain import (
    TargetStatus,
    compute_campaign_status,
    utcnow,
)
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.campaigns.repository import CampaignRepository
from app.modules.executions.models import ExecutionStatus, PublishingExecution
from app.modules.extension.dispatch import extension_assist_enabled
from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup
from app.modules.history.activity import record_activity
from app.modules.settings.runtime import get_runtime_settings

logger = logging.getLogger("grupora.publishing")

ADAPTER_TIMEOUT_SECONDS = 120


@dataclass
class TickReport:
    recovered: int = 0
    processed: dict[str, str] = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {
            "recovered_targets": self.recovered,
            "processed_targets": self.processed,
            "processed_count": len(self.processed),
        }


def _execution_status(outcome: PublishOutcome) -> ExecutionStatus:
    return {
        PublishOutcome.PUBLISHED: ExecutionStatus.PUBLISHED,
        PublishOutcome.FAILED: ExecutionStatus.FAILED,
        PublishOutcome.UNKNOWN: ExecutionStatus.UNKNOWN,
        PublishOutcome.REQUIRES_ACTION: ExecutionStatus.REQUIRES_ACTION,
    }[outcome]


class PublishEngine:
    def __init__(self, db: AsyncSession, publisher_registry: PublisherRegistry | None = None):
        self.db = db
        self.campaigns = CampaignRepository(db)
        self.registry = publisher_registry or registry

    # ------------------------------------------------------------------ tick

    async def tick(self, batch_size: int | None = None) -> TickReport:
        now = utcnow()
        report = TickReport(recovered=await self.recover_stale(now))
        due = await self.campaigns.due_targets(now, batch_size or settings.scheduler_batch_size)
        for target in due:
            claim = await self.campaigns.claim_target(target.id, now)
            if claim is None:
                continue
            try:
                status = await self.execute(target.id, claim)
            except Exception:  # pragma: no cover - defensive, never lose the queue
                logger.exception("Unexpected failure executing target %s", target.id)
                await self.db.rollback()
                continue
            report.processed[str(target.id)] = status.value
        return report

    # -------------------------------------------------------------- recovery

    async def recover_stale(self, now: datetime | None = None) -> int:
        now = now or utcnow()
        cutoff = now - timedelta(minutes=settings.processing_timeout_minutes)
        stale = await self.campaigns.stale_processing(cutoff)
        for target in stale:
            message = (
                "Execution was interrupted (crash or restart); the outcome could not be "
                "verified. Check the destination before deciding."
            )
            target.status = TargetStatus.UNKNOWN
            target.last_error = message
            target.completed_at = now
            target.claim_token = None
            target.claimed_at = None
            dangling = await self.db.scalars(
                select(PublishingExecution).where(
                    PublishingExecution.campaign_target_id == target.id,
                    PublishingExecution.status == ExecutionStatus.PROCESSING,
                )
            )
            for execution in dangling:
                execution.status = ExecutionStatus.UNKNOWN
                execution.finished_at = now
                execution.error_message = message
            campaign = await self.db.get(Campaign, target.campaign_id)
            if campaign is not None:
                campaign.status = compute_campaign_status([t.status for t in campaign.targets])
                record_activity(
                    self.db,
                    tenant_id=campaign.tenant_id,
                    user_id=campaign.user_id,
                    entity_type="campaign_target",
                    entity_id=target.id,
                    action="target.recovered_as_unknown",
                )
        if stale:
            await self.db.commit()
        return len(stale)

    # ------------------------------------------------------------- execution

    async def _load(self, target_id: uuid.UUID):
        row = (
            await self.db.execute(
                select(CampaignTarget, Campaign, FacebookGroup)
                .join(Campaign, CampaignTarget.campaign_id == Campaign.id)
                .join(FacebookGroup, CampaignTarget.group_id == FacebookGroup.id)
                .where(CampaignTarget.id == target_id)
            )
        ).first()
        return row

    async def _select_account(
        self, tenant_id: uuid.UUID, group: FacebookGroup
    ) -> FacebookAccount | None:
        accounts = list(
            await self.db.scalars(
                select(FacebookAccount).where(
                    FacebookAccount.tenant_id == tenant_id,
                    FacebookAccount.connection_status == ConnectionStatus.CONNECTED,
                )
            )
        )
        page_tokens = [a for a in accounts if a.connection_type is ConnectionType.PAGE_TOKEN]
        for account in page_tokens:
            if group.external_id and account.external_account_id == group.external_id:
                return account
        if page_tokens:
            return page_tokens[0]
        sessions = [a for a in accounts if a.connection_type is ConnectionType.SESSION]
        return sessions[0] if sessions else None

    async def execute(self, target_id: uuid.UUID, claim_token: uuid.UUID) -> TargetStatus:
        row = await self._load(target_id)
        if row is None:
            return TargetStatus.UNKNOWN
        target, campaign, group = row
        if target.claim_token != claim_token or target.status is not TargetStatus.PROCESSING:
            return target.status

        account = await self._select_account(campaign.tenant_id, group)
        attempt_number = target.attempt_count + 1
        request = PublishRequest(
            target_id=target.id,
            idempotency_key=target.idempotency_key,
            group=group,
            account=account,
            snapshot=campaign.content_snapshot or {},
            attempt_number=attempt_number,
            media_root=str(settings.media_root),
            extension_assist_enabled=await extension_assist_enabled(
                self.db, campaign.tenant_id
            ),
        )
        adapter = self.registry.for_request(request)

        execution = PublishingExecution(
            tenant_id=campaign.tenant_id,
            campaign_target_id=target.id,
            adapter=adapter.name,
            attempt_number=attempt_number,
            status=ExecutionStatus.PROCESSING,
        )
        target.attempt_count = attempt_number
        self.db.add(execution)
        await self.db.commit()
        await self.db.refresh(execution)

        result = await self._dispatch(adapter, request, group)
        await self._apply_result(target, campaign, execution, result)
        return target.status

    async def _dispatch(
        self, adapter, request: PublishRequest, group: FacebookGroup
    ) -> PublishResult:
        if group.status is not GroupStatus.ACTIVE:
            return PublishResult(
                outcome=PublishOutcome.FAILED,
                message="Group is inactive; activate it and retry",
                retryable=False,
            )
        errors = adapter.validate(request)
        if errors:
            return PublishResult(
                outcome=PublishOutcome.FAILED, message="; ".join(errors), retryable=False
            )
        try:
            return await asyncio.wait_for(adapter.publish(request), timeout=ADAPTER_TIMEOUT_SECONDS)
        except TimeoutError:
            return PublishResult(
                outcome=PublishOutcome.UNKNOWN,
                message="Adapter timed out; the outcome could not be verified",
            )
        except Exception as exc:  # defensive: a crash may hide a side effect
            logger.exception("Adapter %s crashed", getattr(adapter, "name", "?"))
            return PublishResult(
                outcome=PublishOutcome.UNKNOWN,
                message=f"Adapter crashed: {exc}; outcome unknown",
            )

    async def _apply_result(
        self,
        target: CampaignTarget,
        campaign: Campaign,
        execution: PublishingExecution,
        result: PublishResult,
    ) -> None:
        now = utcnow()
        runtime = await get_runtime_settings(self.db, campaign.tenant_id)
        execution.status = _execution_status(result.outcome)
        execution.finished_at = now
        execution.error_message = result.message or None
        execution.external_reference = result.external_reference

        match result.outcome:
            case PublishOutcome.PUBLISHED:
                target.status = TargetStatus.PUBLISHED
                target.completed_at = now
                target.last_error = None
            case PublishOutcome.FAILED:
                if result.retryable and target.attempt_count < runtime.max_attempts:
                    target.status = TargetStatus.SCHEDULED
                    target.scheduled_at = now + timedelta(
                        seconds=runtime.retry_backoff_seconds * target.attempt_count
                    )
                else:
                    target.status = TargetStatus.FAILED
                    target.completed_at = now
                target.last_error = result.message
            case PublishOutcome.UNKNOWN:
                target.status = TargetStatus.UNKNOWN
                target.completed_at = now
                target.last_error = result.message
            case PublishOutcome.REQUIRES_ACTION:
                target.status = TargetStatus.REQUIRES_ACTION
                target.last_error = result.message

        target.claim_token = None
        target.claimed_at = None

        statuses = [t.status for t in await self.campaigns.targets_for_campaign(campaign.id)]
        campaign.status = compute_campaign_status(statuses)
        record_activity(
            self.db,
            tenant_id=campaign.tenant_id,
            user_id=campaign.user_id,
            entity_type="campaign_target",
            entity_id=target.id,
            action="target.executed",
            metadata={
                "adapter": execution.adapter,
                "attempt": execution.attempt_number,
                "outcome": result.outcome.value,
                "external_reference": result.external_reference,
            },
        )
        await self.db.commit()
