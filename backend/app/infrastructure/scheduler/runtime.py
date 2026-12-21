from __future__ import annotations

import logging
import os
from datetime import UTC
from typing import Any

from app.core.config.settings import settings
from app.core.database.session import SessionFactory
from app.infrastructure.scheduler.runner import run_scheduler_tick

logger = logging.getLogger("grupora.scheduler")

JOB_ID = "grupora-scheduler-tick"


def running_on_serverless() -> bool:
    """Whether this process runs inside a serverless function (Vercel)."""

    return bool(os.environ.get("VERCEL"))


class SchedulerRuntime:
    """APScheduler trigger over a durable PostgreSQL-backed queue.

    Jobs live in the database (campaign_targets), so a restart loses nothing:
    the tick simply finds due targets again. The in-memory scheduler only
    decides *when* to look, and it is never started in serverless functions.
    """

    def __init__(self) -> None:
        self._scheduler: Any | None = None
        self._interval = settings.scheduler_interval_seconds

    @property
    def running(self) -> bool:
        return bool(self._scheduler and self._scheduler.running)

    def inline_allowed(self) -> bool:
        return (
            settings.scheduler_enabled
            and settings.scheduler_inline_enabled
            and not running_on_serverless()
        )

    async def start(self) -> None:
        if self.running:
            return
        if not self.inline_allowed():
            logger.info(
                "Inline scheduler not started (enabled=%s, inline=%s, serverless=%s); "
                "drive ticks through the internal endpoint or the worker CLI",
                settings.scheduler_enabled,
                settings.scheduler_inline_enabled,
                running_on_serverless(),
            )
            return

        # Imported lazily so the serverless entrypoint never loads APScheduler
        # just because the API module imports this runtime.
        from apscheduler.schedulers.asyncio import AsyncIOScheduler
        from apscheduler.triggers.interval import IntervalTrigger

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
                report = await run_scheduler_tick(db)
                if report.recovered or report.processed or report.expired_extension_claims:
                    logger.info(
                        "Scheduler tick: recovered=%s processed=%s expired_claims=%s",
                        report.recovered,
                        len(report.processed),
                        report.expired_extension_claims,
                    )
            except Exception:
                logger.exception("Scheduler tick failed; the queue is untouched")
                await db.rollback()

    def reschedule(self, seconds: int) -> None:
        self._interval = seconds
        if self._scheduler is None or not self._scheduler.get_job(JOB_ID):
            return
        from apscheduler.triggers.interval import IntervalTrigger

        self._scheduler.reschedule_job(JOB_ID, trigger=IntervalTrigger(seconds=seconds))

    def status(self) -> dict:
        return {
            "enabled": settings.scheduler_enabled,
            "running": self.running,
            "interval_seconds": self._interval,
        }


scheduler_runtime = SchedulerRuntime()
