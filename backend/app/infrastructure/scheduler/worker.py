"""Standalone scheduler worker for container deployments.

    python -m app.infrastructure.scheduler.worker          # loop
    python -m app.infrastructure.scheduler.worker --once   # one tick, then exit

The API and this worker share the same tick implementation and database
claiming, so running both at once cannot publish a target twice.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import signal

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config.settings import settings
from app.core.database.session import SessionFactory
from app.infrastructure.publishers.registry import PublisherRegistry
from app.infrastructure.scheduler.runner import SchedulerRunReport, run_scheduler_tick

logger = logging.getLogger("grupora.scheduler.worker")


async def run_once(
    *,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    publisher_registry: PublisherRegistry | None = None,
) -> SchedulerRunReport:
    factory = session_factory or SessionFactory
    async with factory() as db:
        try:
            return await run_scheduler_tick(db, publisher_registry=publisher_registry)
        except Exception:
            logger.exception("Scheduler tick failed; the queue is untouched")
            await db.rollback()
            raise


async def run_forever(interval_seconds: int) -> None:
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # pragma: no cover - Windows event loop
            pass

    logger.info("Scheduler worker started (interval=%ss)", interval_seconds)
    while not stop.is_set():
        try:
            report = await run_once()
            if report.recovered or report.processed or report.expired_extension_claims:
                logger.info(
                    "Worker tick: recovered=%s processed=%s expired_claims=%s",
                    report.recovered,
                    len(report.processed),
                    report.expired_extension_claims,
                )
        except Exception:
            # run_once already logged the traceback; retry on the next interval.
            pass
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval_seconds)
        except TimeoutError:
            pass
    logger.info("Scheduler worker stopped")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Run the Grupora publication scheduler.")
    parser.add_argument("--once", action="store_true", help="run one tick and exit")
    parser.add_argument(
        "--interval",
        type=int,
        default=None,
        help="seconds between ticks (defaults to GRUPORA_SCHEDULER_INTERVAL_SECONDS)",
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO)

    if not settings.scheduler_enabled:
        logger.warning("GRUPORA_SCHEDULER_ENABLED is false; the worker has nothing to do")
        if args.once:
            print(json.dumps({"skipped": True, "reason": "scheduler disabled"}))
        return

    if args.once:
        report = asyncio.run(run_once())
        print(json.dumps(report.as_dict()))
        return

    asyncio.run(run_forever(args.interval or settings.scheduler_interval_seconds))


if __name__ == "__main__":
    main()
