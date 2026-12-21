"""Critical execution cases from the PRD: no duplicates, isolation between
destinations, restart recovery, retry safety and content integrity."""

from __future__ import annotations

import asyncio
import uuid
from datetime import timedelta

from httpx import AsyncClient
from sqlalchemy import update

from app.infrastructure.publishers.base import PublishOutcome
from app.infrastructure.publishers.registry import PublisherRegistry
from app.modules.campaigns.domain import TargetStatus
from app.modules.campaigns.models import CampaignTarget
from app.modules.campaigns.repository import CampaignRepository
from app.modules.executions.models import ExecutionStatus, PublishingExecution
from app.modules.publishing.engine import PublishEngine
from tests.fakes import FakeAdapter
from tests.helpers import (
    campaign_targets,
    create_campaign,
    create_group,
    create_post,
    get_target,
    make_targets_due,
    run_engine,
    utcnow,
)


async def _campaign(client: AsyncClient, auth: dict[str, str], groups: int = 1) -> dict:
    group_ids = []
    for index in range(groups):
        group = await create_group(client, auth, name=f"Group {index + 1}")
        group_ids.append(group["id"])
    post = await create_post(client, auth, text="Approved text")
    return await create_campaign(client, auth, post_id=post["id"], group_ids=group_ids)


async def _attempts(client: AsyncClient, auth: dict[str, str], target_id: str) -> list[dict]:
    response = await client.get(
        "/api/executions/attempts", params={"target_id": target_id}, headers=auth
    )
    return response.json()["items"]


async def test_successful_tick_publishes_and_records_attempt(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)

    adapter = FakeAdapter()
    report = await run_engine(session_factory, adapter)
    assert report.processed == {target_id: "PUBLISHED"}

    target = await get_target(client, auth, target_id)
    assert target["status"] == "PUBLISHED"
    assert target["attempt_count"] == 1

    detail = await client.get(f"/api/campaigns/{campaign['id']}", headers=auth)
    assert detail.json()["status"] == "COMPLETED"

    attempts = await _attempts(client, auth, target_id)
    assert len(attempts) == 1
    assert attempts[0]["status"] == "PUBLISHED"
    assert attempts[0]["external_reference"] == "fake-ref"


async def test_target_is_claimed_only_once(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = uuid.UUID(campaign["targets"][0]["id"])
    await make_targets_due(session_factory)

    async with session_factory() as session:
        repo = CampaignRepository(session)
        first = await repo.claim_target(target_id, utcnow())
        second = await repo.claim_target(target_id, utcnow())
    assert first is not None
    assert second is None


async def test_two_targets_same_time_are_isolated(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth, groups=2)
    await make_targets_due(session_factory)

    def outcome(request):
        return (
            PublishOutcome.FAILED if request.group.name == "Group 2" else PublishOutcome.PUBLISHED
        )

    adapter = FakeAdapter(outcome, message="group 2 broke")
    report = await run_engine(session_factory, adapter)
    assert len(report.processed) == 2

    targets = await campaign_targets(client, auth, campaign["id"])
    statuses = sorted(target["status"] for target in targets)
    assert statuses == ["FAILED", "PUBLISHED"]

    detail = await client.get(f"/api/campaigns/{campaign['id']}", headers=auth)
    assert detail.json()["status"] == "PARTIAL"


async def test_restart_during_execution_recovers_as_unknown(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = uuid.UUID(campaign["targets"][0]["id"])

    async with session_factory() as session:
        target = await session.get(CampaignTarget, target_id)
        target.status = TargetStatus.PROCESSING
        target.claim_token = uuid.uuid4()
        target.claimed_at = utcnow() - timedelta(minutes=30)
        target.attempt_count = 1
        session.add(
            PublishingExecution(
                tenant_id=target.tenant_id,
                campaign_target_id=target_id,
                adapter="fake",
                attempt_number=1,
                status=ExecutionStatus.PROCESSING,
            )
        )
        await session.commit()

    async with session_factory() as session:
        recovered = await PublishEngine(session).recover_stale()
    assert recovered == 1

    target = await get_target(client, auth, str(target_id))
    assert target["status"] == "UNKNOWN"

    attempts = await _attempts(client, auth, str(target_id))
    assert attempts[0]["status"] == "UNKNOWN"

    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 409


async def test_unknown_must_be_resolved_before_retry(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)

    await run_engine(session_factory, FakeAdapter(PublishOutcome.UNKNOWN, message="timeout"))
    target = await get_target(client, auth, target_id)
    assert target["status"] == "UNKNOWN"

    package = await client.get(f"/api/executions/targets/{target_id}/package", headers=auth)
    assert "may already have published" in " ".join(package.json()["instructions"])

    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 409
    assert "resolve" in retry.json()["detail"].lower()

    resolved = await client.post(
        f"/api/executions/targets/{target_id}/resolve",
        json={"outcome": "FAILED", "note": "checked group, nothing was published"},
        headers=auth,
    )
    assert resolved.json()["status"] == "FAILED"

    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 200
    assert retry.json()["status"] == "SCHEDULED"

    await make_targets_due(session_factory)
    await run_engine(session_factory, FakeAdapter(PublishOutcome.PUBLISHED))
    assert (await get_target(client, auth, target_id))["status"] == "PUBLISHED"


async def test_retryable_failure_respects_attempt_limit(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = campaign["targets"][0]["id"]
    adapter = FakeAdapter(PublishOutcome.FAILED, retryable=True, message="temporary error")

    expected = ["SCHEDULED", "SCHEDULED", "FAILED"]
    for expected_status in expected:
        await make_targets_due(session_factory)
        await run_engine(session_factory, adapter)
        target = await get_target(client, auth, target_id)
        assert target["status"] == expected_status

    assert target["attempt_count"] == 3
    assert len(await _attempts(client, auth, target_id)) == 3


async def test_group_deactivated_after_scheduling_does_not_block_others(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth, groups=2)
    targets = campaign["targets"]
    inactive_target = next(t for t in targets if t["group_snapshot"]["name"] == "Group 1")
    await client.post(f"/api/groups/{inactive_target['group_id']}/deactivate", headers=auth)
    await make_targets_due(session_factory)

    await run_engine(session_factory, FakeAdapter(PublishOutcome.PUBLISHED))

    failed = await get_target(client, auth, inactive_target["id"])
    assert failed["status"] == "FAILED"
    assert "inactive" in failed["last_error"].lower()
    other = next(t for t in targets if t["id"] != inactive_target["id"])
    assert (await get_target(client, auth, other["id"]))["status"] == "PUBLISHED"


async def test_engine_uses_approved_snapshot_not_edited_post(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth, text="approved version")
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    await client.patch(f"/api/posts/{post['id']}", json={"content": "edited later"}, headers=auth)
    await make_targets_due(session_factory)

    adapter = FakeAdapter()
    await run_engine(session_factory, adapter)
    assert adapter.requests[0].snapshot_text() == "approved version"
    assert (await get_target(client, auth, campaign["targets"][0]["id"]))["status"] == "PUBLISHED"


async def test_cancel_partially_executed_campaign(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth, groups=2)
    first, second = campaign["targets"]

    async with session_factory() as session:
        await session.execute(
            update(CampaignTarget)
            .where(CampaignTarget.id == uuid.UUID(first["id"]))
            .values(scheduled_at=utcnow() - timedelta(seconds=5))
        )
        await session.commit()

    await run_engine(session_factory, FakeAdapter(PublishOutcome.PUBLISHED))
    assert (await get_target(client, auth, first["id"]))["status"] == "PUBLISHED"
    assert (await get_target(client, auth, second["id"]))["status"] == "SCHEDULED"

    cancelled = await client.post(f"/api/campaigns/{campaign['id']}/cancel", headers=auth)
    body = cancelled.json()
    by_id = {target["id"]: target["status"] for target in body["targets"]}
    assert by_id[first["id"]] == "PUBLISHED"
    assert by_id[second["id"]] == "CANCELLED"
    assert body["status"] == "PARTIAL"


async def test_manual_assist_flow_with_default_adapters(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)

    async with session_factory() as session:
        await PublishEngine(session).tick()

    target = await get_target(client, auth, target_id)
    assert target["status"] == "REQUIRES_ACTION"

    package = await client.get(f"/api/executions/targets/{target_id}/package", headers=auth)
    assert package.json()["text"] == "Approved text"
    assert package.json()["group_url"].startswith("https://facebook.com/groups/")

    resolved = await client.post(
        f"/api/executions/targets/{target_id}/resolve",
        json={"outcome": "PUBLISHED", "note": "published manually"},
        headers=auth,
    )
    assert resolved.json()["status"] == "PUBLISHED"
    detail = await client.get(f"/api/campaigns/{campaign['id']}", headers=auth)
    assert detail.json()["status"] == "COMPLETED"


class _SlowAdapter(FakeAdapter):
    """Keeps the claimed target busy long enough for a second tick to overlap."""

    async def publish(self, request):
        await asyncio.sleep(0.05)
        return await super().publish(request)


async def test_concurrent_ticks_publish_each_target_once(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await _campaign(client, auth)
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)
    adapter = _SlowAdapter()

    async def one_tick():
        async with session_factory() as session:
            engine = PublishEngine(session, PublisherRegistry([adapter]))
            return await engine.tick()

    reports = await asyncio.gather(one_tick(), one_tick())

    assert sum(len(report.processed) for report in reports) == 1
    assert len(adapter.requests) == 1
    assert len(await _attempts(client, auth, target_id)) == 1
