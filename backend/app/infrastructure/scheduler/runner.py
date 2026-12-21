"""Shared scheduler orchestration.

One tick recovers stale executions, processes due publication targets and
expires abandoned extension leases. It is deliberately independent from
APScheduler so the same implementation runs from the in-process scheduler,
the protected internal HTTP endpoint and the standalone worker CLI.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.publishers.registry import PublisherRegistry
from app.modules.extension.service import ExtensionService
from app.modules.publishing.engine import PublishEngine

logger = logging.getLogger("grupora.scheduler")


@dataclass
class SchedulerRunReport:
    recovered: int = 0
    processed: dict[str, str] = field(default_factory=dict)
    expired_extension_claims: int = 0

    def as_dict(self) -> dict:
        return {
            "recovered_targets": self.recovered,
            "processed_targets": self.processed,
            "processed_count": len(self.processed),
            "expired_extension_claims": self.expired_extension_claims,
        }


async def run_scheduler_tick(
    db: AsyncSession,
    *,
    batch_size: int | None = None,
    publisher_registry: PublisherRegistry | None = None,
) -> SchedulerRunReport:
    """Run one scheduler pass on an existing session.

    Every due target is claimed atomically in the database before an adapter
    runs, so overlapping ticks (inline loop, cron, worker) cannot publish the
    same target twice.
    """

    tick = await PublishEngine(db, publisher_registry).tick(batch_size)
    expired = await ExtensionService(db).sweep_expired_all()
    return SchedulerRunReport(
        recovered=tick.recovered,
        processed=tick.processed,
        expired_extension_claims=expired,
    )
