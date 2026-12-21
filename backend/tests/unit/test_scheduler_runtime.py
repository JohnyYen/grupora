from __future__ import annotations

from app.core.config.settings import settings
from app.infrastructure.scheduler import worker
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


def test_once_reports_when_the_scheduler_is_disabled(monkeypatch, capsys) -> None:
    monkeypatch.setattr(settings, "scheduler_enabled", False)

    worker.main(["--once"])

    assert "scheduler disabled" in capsys.readouterr().out


def test_authorized_handles_non_ascii_credentials() -> None:
    from app.modules.scheduler.internal import _authorized

    assert _authorized("scheduler-secret", "scheduler-secret") is True
    assert _authorized("sëcret", "scheduler-secret") is False
    assert _authorized(None, "scheduler-secret") is False
    assert _authorized("anything", "") is False
