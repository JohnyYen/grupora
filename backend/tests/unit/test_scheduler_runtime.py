from __future__ import annotations

from app.core.config.settings import settings
from app.infrastructure.scheduler.runtime import SchedulerRuntime


async def test_inline_scheduler_never_starts_on_serverless(monkeypatch) -> None:
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setattr(settings, "scheduler_enabled", True)
    monkeypatch.setattr(settings, "scheduler_inline_enabled", True)

    runtime = SchedulerRuntime()
    await runtime.start()

    assert runtime.running is False
    assert runtime.status()["enabled"] is True
    await runtime.stop()


async def test_inline_scheduler_respects_the_inline_flag(monkeypatch) -> None:
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setattr(settings, "scheduler_enabled", True)
    monkeypatch.setattr(settings, "scheduler_inline_enabled", False)

    runtime = SchedulerRuntime()
    await runtime.start()

    assert runtime.running is False
    await runtime.stop()
