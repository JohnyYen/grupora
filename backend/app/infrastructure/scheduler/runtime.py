from __future__ import annotations

import logging
from datetime import UTC

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from app.core.config.settings import settings
from app.core.database.session import SessionFactory
from app.modules.extension.service import ExtensionService
from app.modules.publishing.engine import PublishEngine

logger = logging.getLogger("grupora.scheduler")

JOB_ID = "grupora-scheduler-tick"


class SchedulerRuntime:
    """APScheduler trigger over a durable PostgreSQL-backed queue.

    Jobs live in the database (campaign_targets), so a restart loses nothing:
    the tick simply finds due targets again. The in-memory scheduler only
    decides *when* to look.
    """

    def __init__(self) -> None:
        self._scheduler: AsyncIOScheduler | None = None
        self._interval = settings.scheduler_interval_seconds

    @property
    def running(self) -> bool:
        return bool(self._scheduler and self._scheduler.running)

    async def start(self) -> None:
        if not settings.scheduler_enabled or self.running:
            return
        self._scheduler = AsyncIOScheduler(timezone=UTC)
        self._scheduler.add_job(
            self._tick,
            trigger=IntervalTrigger(seconds=self._interval),
            id=JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=60,
        )
        self._scheduler.start()
        logger.info("Scheduler started with a %ss interval", self._interval)

    async def stop(self) -> None:
        if self._scheduler and self._scheduler.running:
            self._scheduler.shutdown(wait=False)
            logger.info("Scheduler stopped")

    async def _tick(self) -> None:
        async with SessionFactory() as db:
            try:
                report = await PublishEngine(db).tick()
                if report.recovered or report.processed:
                    logger.info(
                        "Scheduler tick: recovered=%s processed=%s",
                        report.recovered,
                        len(report.processed),
                    )
                expired = await ExtensionService(db).sweep_expired_all()
                if expired:
                    logger.info("Extension lease sweep: %s expired claim(s)", expired)
            except Exception:
                logger.exception("Scheduler tick failed; the queue is untouched")
                await db.rollback()

    def reschedule(self, seconds: int) -> None:
        self._interval = seconds
        if self._scheduler and self._scheduler.get_job(JOB_ID):
            self._scheduler.reschedule_job(JOB_ID, trigger=IntervalTrigger(seconds=seconds))

    def status(self) -> dict:
        return {
            "enabled": settings.scheduler_enabled,
            "running": self.running,
            "interval_seconds": self._interval,
        }


scheduler_runtime = SchedulerRuntime()
