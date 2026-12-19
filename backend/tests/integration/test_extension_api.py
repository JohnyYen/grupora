"""Extension-assisted publishing: pairing, device auth, claims, leases and reports."""

from __future__ import annotations

import hashlib
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.core.config.settings import settings
from app.modules.extension.dependencies import reset_rate_limits
from app.modules.extension.models import (
    ExtensionClaim,
    ExtensionDevice,
    ExtensionPairingCode,
    ExtensionSettings,
)
from app.modules.publishing.engine import PublishEngine
from tests.helpers import (
    create_campaign,
    create_group,
    create_post,
    get_target,
    make_targets_due,
    utcnow,
)

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"extension-media" * 4


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    reset_rate_limits()
    yield


async def _enable(client: AsyncClient, auth: dict[str, str], **overrides) -> dict:
    payload = {"enabled": True, "min_delay_s": 0, "max_delay_s": 0, **overrides}
    response = await client.patch("/api/settings/extension", json=payload, headers=auth)
    assert response.status_code == 200, response.text
    return response.json()


async def _pair(client: AsyncClient, auth: dict[str, str], name: str = "Chrome"):
    code = await client.post("/api/settings/extension/pairing-codes", headers=auth)
    assert code.status_code == 201, code.text
    paired = await client.post(
        "/api/extension/pair",
        json={"code": code.json()["code"], "device_name": name},
    )
    assert paired.status_code == 201, paired.text
    body = paired.json()
    return {"Authorization": f"Bearer {body['device_token']}"}, body["device_id"]


async def _heartbeat(client: AsyncClient, device: dict[str, str]) -> dict:
    response = await client.post("/api/extension/heartbeat", headers=device)
    assert response.status_code == 200, response.text
    return response.json()


async def _campaign(client: AsyncClient, auth: dict[str, str], groups: int = 1) -> dict:
    group_ids = []
    for index in range(groups):
        group = await create_group(client, auth, name=f"Group {index + 1}")
        group_ids.append(group["id"])
    post = await create_post(client, auth, text="Approved text")
    return await create_campaign(client, auth, post_id=post["id"], group_ids=group_ids)


async def _run_engine(session_factory) -> None:
    async with session_factory() as session:
        await PublishEngine(session).tick()


async def _queued_target(client: AsyncClient, auth: dict[str, str], session_factory, groups=1):
    await _enable(client, auth)
    device, device_id = await _pair(client, auth)
    campaign = await _campaign(client, auth, groups=groups)
    await make_targets_due(session_factory)
    await _run_engine(session_factory)
    target_id = campaign["targets"][0]["id"]
    assert (await get_target(client, auth, target_id))["status"] == "REQUIRES_ACTION"
    await _heartbeat(client, device)
    return target_id, device, device_id, campaign


# --------------------------------------------------------------------- pairing


async def test_pairing_hashes_secrets_is_single_use_and_revocable(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    await _enable(client, auth)
    code_response = await client.post("/api/settings/extension/pairing-codes", headers=auth)
    assert code_response.status_code == 201
    code = code_response.json()["code"]

    async with session_factory() as session:
        stored = await session.scalar(select(ExtensionPairingCode))
        assert stored.code_hash == hashlib.sha256(code.replace("-", "").encode("utf-8")).hexdigest()
        assert code not in stored.code_hash

    first = await client.post("/api/extension/pair", json={"code": code, "device_name": "Chrome"})
    assert first.status_code == 201
    token = first.json()["device_token"]

    async with session_factory() as session:
        device = await session.scalar(select(ExtensionDevice))
        assert device.token_hash == hashlib.sha256(token.encode("utf-8")).hexdigest()
        assert token != device.token_hash

    # Single use.
    second = await client.post("/api/extension/pair", json={"code": code, "device_name": "Other"})
    assert second.status_code == 422

    devices = await client.get("/api/extension/devices", headers=auth)
    assert [item["name"] for item in devices.json()] == ["Chrome"]
    assert devices.json()[0]["online"] is True
    assert "token" not in devices.json()[0]

    revoked = await client.delete(
        f"/api/extension/devices/{first.json()['device_id']}", headers=auth
    )
    assert revoked.status_code == 204
    heartbeat = await client.post(
        "/api/extension/heartbeat", headers={"Authorization": f"Bearer {token}"}
    )
    assert heartbeat.status_code == 401


async def test_expired_or_unknown_pairing_code_is_rejected(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    await _enable(client, auth)
    code = (await client.post("/api/settings/extension/pairing-codes", headers=auth)).json()["code"]
    async with session_factory() as session:
        await session.execute(
            update(ExtensionPairingCode).values(expires_at=utcnow() - timedelta(seconds=1))
        )
        await session.commit()

    expired = await client.post("/api/extension/pair", json={"code": code, "device_name": "Chrome"})
    assert expired.status_code == 422
    unknown = await client.post(
        "/api/extension/pair", json={"code": "ZZZZ-ZZZZ", "device_name": "Chrome"}
    )
    assert unknown.status_code == 422


# --------------------------------------------------------- claim / lease / report


async def test_extension_adapter_queues_target_and_claim_reports_published(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    target = await get_target(client, auth, target_id)
    assert "extension" in target["last_error"].lower()

    claim = await client.post("/api/extension/jobs/claim", headers=device)
    assert claim.status_code == 200, claim.text
    job = claim.json()
    assert job["target_id"] == target_id
    assert job["group"]["name"] == "Group 1"
    assert job["group"]["url"].startswith("https://facebook.com/groups/")
    assert job["post"]["text"] == "Approved text"
    assert job["post"]["media"] == []

    report = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "published"},
        headers=device,
    )
    assert report.status_code == 200, report.text
    assert report.json()["status"] == "PUBLISHED"
    assert (await get_target(client, auth, target_id))["status"] == "PUBLISHED"

    empty = await client.post("/api/extension/jobs/claim", headers=device)
    assert empty.status_code == 204


async def test_claim_requires_recent_heartbeat_and_target_stays_queued(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    async with session_factory() as session:
        await session.execute(
            update(ExtensionDevice).values(last_seen_at=utcnow() - timedelta(minutes=5))
        )
        await session.commit()

    claim = await client.post("/api/extension/jobs/claim", headers=device)
    assert claim.status_code == 409
    # Offline must never fail the target: it waits for the extension.
    assert (await get_target(client, auth, target_id))["status"] == "REQUIRES_ACTION"

    await _heartbeat(client, device)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200


async def test_expired_lease_becomes_unknown_and_is_never_auto_retried(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200

    async with session_factory() as session:
        await session.execute(
            update(ExtensionClaim).values(lease_expires_at=utcnow() - timedelta(minutes=1))
        )
        await session.commit()

    # The next heartbeat sweeps the expired lease.
    await _heartbeat(client, device)
    target = await get_target(client, auth, target_id)
    assert target["status"] == "UNKNOWN"
    assert "lease expired" in target["last_error"].lower()

    late = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "published"},
        headers=device,
    )
    # Idempotent: the stored outcome (UNKNOWN) is returned, never applied.
    assert late.status_code == 200
    assert late.json()["status"] == "UNKNOWN"

    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 409
    assert "resolve" in retry.json()["detail"].lower()

    async with session_factory() as session:
        claim = await session.scalar(select(ExtensionClaim))
        assert claim.report_status == "EXPIRED"
        assert claim.reported_at is not None


async def test_checkpoint_requires_action_and_sets_queue_cooldown(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200

    report = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "checkpoint", "reason": "Security checkpoint shown"},
        headers=device,
    )
    assert report.status_code == 200, report.text
    assert report.json()["status"] == "REQUIRES_ACTION"
    assert report.json()["cooldown_until"] is not None

    settings_read = await client.get("/api/settings/extension", headers=auth)
    assert settings_read.json()["cooldown_until"] is not None
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 204

    async with session_factory() as session:
        await session.execute(
            update(ExtensionSettings).values(cooldown_until=utcnow() - timedelta(seconds=1))
        )
        await session.commit()
    # A stopping outcome is never retried automatically: the target needs a human
    # resolution even after the queue cooldown expires.
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 204


async def test_requires_action_outcome_is_accepted_and_report_is_idempotent(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200

    # The shipped extension sends "requires_action" for checkpoints, login walls
    # and interrupted jobs: the backend contract must accept it.
    payload = {"outcome": "requires_action", "reason": "extension_interrupted"}
    first = await client.post(
        f"/api/extension/jobs/{target_id}/report", json=payload, headers=device
    )
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "REQUIRES_ACTION"

    # A retried report (lost response) returns the stored result instead of 409.
    again = await client.post(
        f"/api/extension/jobs/{target_id}/report", json=payload, headers=device
    )
    assert again.status_code == 200, again.text
    assert again.json()["status"] == "REQUIRES_ACTION"


async def test_lost_job_is_never_re_delivered_and_expires_to_unknown(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200
    # The extension lost the job (lost response, killed worker): asking again
    # must never re-deliver it, and the lease must not renew forever.
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 204
    assert (await get_target(client, auth, target_id))["status"] == "UNKNOWN"


async def test_timeout_report_becomes_unknown(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200
    report = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "timeout", "reason": "publish_timeout"},
        headers=device,
    )
    assert report.status_code == 200, report.text
    # Submit may already have happened: the outcome is unverifiable.
    assert report.json()["status"] == "UNKNOWN"


async def test_failed_target_can_be_retried_and_claimed_again(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    target_id, device, _device_id, _campaign = await _queued_target(client, auth, session_factory)
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200
    failed = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "failed", "reason": "facebook_error"},
        headers=device,
    )
    assert failed.status_code == 200
    assert failed.json()["status"] == "FAILED"

    # A human retry starts a new attempt: only then is the target claimable again.
    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 200, retry.text
    await _run_engine(session_factory)
    assert (await get_target(client, auth, target_id))["status"] == "REQUIRES_ACTION"

    claimed = await client.post("/api/extension/jobs/claim", headers=device)
    assert claimed.status_code == 200, claimed.text


async def test_hourly_cap_blocks_claims_until_raised(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    await _enable(client, auth, max_per_hour=1, max_per_day=10)
    device, _device_id = await _pair(client, auth)
    await _campaign(client, auth, groups=2)
    await make_targets_due(session_factory)
    await _run_engine(session_factory)
    await _heartbeat(client, device)

    first = await client.post("/api/extension/jobs/claim", headers=device)
    assert first.status_code == 200
    target_id = first.json()["target_id"]
    published = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "published"},
        headers=device,
    )
    assert published.status_code == 200

    heartbeat = await _heartbeat(client, device)
    assert heartbeat["usage"]["hour"] == 1
    assert heartbeat["caps"]["max_per_hour"] == 1
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 204

    raised = await client.patch("/api/settings/extension", json={"max_per_hour": 10}, headers=auth)
    assert raised.status_code == 200
    assert (await client.post("/api/extension/jobs/claim", headers=device)).status_code == 200


# ------------------------------------------------------------------- media


async def test_job_media_is_scoped_to_the_claiming_device(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    await _enable(client, auth)
    device, _device_id = await _pair(client, auth)
    other_device, _other_id = await _pair(client, auth, name="Firefox")
    post = await create_post(client, auth, text="With media")
    upload = await client.post(
        f"/api/posts/{post['id']}/media",
        files={"file": ("pixel.png", PNG_BYTES, "image/png")},
        headers=auth,
    )
    assert upload.status_code == 201, upload.text
    group = await create_group(client, auth)
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)
    await _run_engine(session_factory)
    await _heartbeat(client, device)

    claim = await client.post("/api/extension/jobs/claim", headers=device)
    assert claim.status_code == 200
    assert claim.json()["post"]["media"][0]["file_name"] == "pixel.png"

    media = await client.get(f"/api/extension/jobs/{target_id}/media/0", headers=device)
    assert media.status_code == 200
    assert media.content == PNG_BYTES
    assert media.headers["content-type"] == "image/png"

    assert (
        await client.get(f"/api/extension/jobs/{target_id}/media/7", headers=device)
    ).status_code == 404
    # Another device of the same tenant has no claim on this target.
    assert (
        await client.get(f"/api/extension/jobs/{target_id}/media/0", headers=other_device)
    ).status_code == 404
    other_report = await client.post(
        f"/api/extension/jobs/{target_id}/report",
        json={"outcome": "published"},
        headers=other_device,
    )
    assert other_report.status_code == 404


# ------------------------------------------------------------------ auth


async def test_device_endpoints_require_a_valid_token(client: AsyncClient) -> None:
    assert (await client.post("/api/extension/heartbeat")).status_code == 401
    invalid = {"Authorization": "Bearer not-a-device-token"}
    assert (await client.post("/api/extension/heartbeat", headers=invalid)).status_code == 401
    assert (await client.post("/api/extension/jobs/claim", headers=invalid)).status_code == 401


async def test_extension_devices_are_tenant_scoped(
    client: AsyncClient, monkeypatch, session_factory
) -> None:
    monkeypatch.setattr(settings, "deployment_mode", "saas")
    tenant_a = (
        await client.post(
            "/api/auth/setup", json={"email": "a@example.com", "password": "supersecret1"}
        )
    ).json()
    tenant_a_auth = {"Authorization": f"Bearer {tenant_a['access_token']}"}
    tenant_b = (
        await client.post(
            "/api/auth/register",
            json={
                "email": "b@example.com",
                "password": "supersecret1",
                "organization_name": "B org",
            },
        )
    ).json()
    tenant_b_auth = {"Authorization": f"Bearer {tenant_b['access_token']}"}

    await _enable(client, tenant_a_auth)
    await _enable(client, tenant_b_auth)
    device_a, device_a_id = await _pair(client, tenant_a_auth)
    device_b, device_b_id = await _pair(client, tenant_b_auth)

    campaign = await _campaign(client, tenant_a_auth)
    target_id = campaign["targets"][0]["id"]
    await make_targets_due(session_factory)
    await _run_engine(session_factory)
    await _heartbeat(client, device_a)
    await _heartbeat(client, device_b)
    assert (await client.post("/api/extension/jobs/claim", headers=device_a)).status_code == 200

    # Tenant B sees only its own device, never A's.
    devices_b = await client.get("/api/extension/devices", headers=tenant_b_auth)
    assert [item["id"] for item in devices_b.json()] == [device_b_id]
    assert device_a_id not in [item["id"] for item in devices_b.json()]
    assert (await client.post("/api/extension/jobs/claim", headers=device_b)).status_code == 204
    assert (
        await client.post(
            f"/api/extension/jobs/{target_id}/report",
            json={"outcome": "published"},
            headers=device_b,
        )
    ).status_code == 404
    assert (
        await client.get(f"/api/extension/jobs/{target_id}/media/0", headers=device_b)
    ).status_code == 404
