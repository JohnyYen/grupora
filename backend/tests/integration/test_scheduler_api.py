"""Scheduler entrypoints: protected HTTP ticks and the standalone worker."""

from __future__ import annotations

from httpx import AsyncClient

from app.core.config.settings import settings
from app.infrastructure.publishers.registry import PublisherRegistry
from app.infrastructure.scheduler.worker import run_once
from tests.fakes import FakeAdapter
from tests.helpers import (
    create_campaign,
    create_group,
    create_post,
    make_targets_due,
)


async def test_internal_tick_without_a_configured_secret_looks_unauthorized(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "scheduler_secret", "")
    response = await client.get("/api/internal/scheduler/tick")
    # Same response as a wrong secret: configuration is only logged server-side.
    assert response.status_code == 401
    assert response.json()["code"] == "authentication_error"


async def test_internal_tick_rejects_missing_or_wrong_secret(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "scheduler_secret", "scheduler-secret")

    assert (await client.get("/api/internal/scheduler/tick")).status_code == 401
    wrong_bearer = await client.get(
        "/api/internal/scheduler/tick", headers={"Authorization": "Bearer nope"}
    )
    assert wrong_bearer.status_code == 401
    wrong_header = await client.get(
        "/api/internal/scheduler/tick", headers={"X-Scheduler-Secret": "nope"}
    )
    assert wrong_header.status_code == 401


async def test_internal_tick_accepts_bearer_and_custom_header(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "scheduler_secret", "scheduler-secret")

    bearer = await client.post(
        "/api/internal/scheduler/tick", headers={"Authorization": "Bearer scheduler-secret"}
    )
    assert bearer.status_code == 200
    assert bearer.json()["processed_count"] == 0

    custom = await client.get(
        "/api/internal/scheduler/tick", headers={"X-Scheduler-Secret": "scheduler-secret"}
    )
    assert custom.status_code == 200


async def test_internal_tick_honors_the_scheduler_flag(client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "scheduler_secret", "scheduler-secret")
    monkeypatch.setattr(settings, "scheduler_enabled", False)
    response = await client.get(
        "/api/internal/scheduler/tick", headers={"X-Scheduler-Secret": "scheduler-secret"}
    )
    assert response.status_code == 503
    assert response.json()["code"] == "scheduler_disabled"


async def test_worker_tick_is_idempotent_across_runs(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)

    adapter = FakeAdapter()
    first = await run_once(
        session_factory=session_factory, publisher_registry=PublisherRegistry([adapter])
    )
    second = await run_once(
        session_factory=session_factory, publisher_registry=PublisherRegistry([adapter])
    )

    assert first.processed == {target_id: "PUBLISHED"}
    assert second.processed == {}
    assert len(adapter.requests) == 1

    attempts = await client.get(
        "/api/executions/attempts", params={"target_id": target_id}, headers=auth
    )
    assert len(attempts.json()["items"]) == 1
