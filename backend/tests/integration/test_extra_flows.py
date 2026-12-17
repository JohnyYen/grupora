from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from httpx import AsyncClient

from app.core.config.settings import settings
from tests.fakes import FakeAdapter
from tests.helpers import (
    create_campaign,
    create_group,
    create_post,
    make_targets_due,
    run_engine,
    utcnow,
)
from tests.unit.test_media_storage import PNG_1PX


async def test_settings_defaults_validation_and_update(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    defaults = (await client.get("/api/settings", headers=auth)).json()
    assert defaults["language"] is None
    assert defaults["max_attempts"] >= 1
    assert defaults["scheduler"]["enabled"] is True
    assert "official_graph" in defaults["adapters"]

    invalid_tz = await client.patch(
        "/api/settings", json={"timezone": "Mars/Olympus"}, headers=auth
    )
    assert invalid_tz.status_code == 422

    invalid_attempts = await client.patch("/api/settings", json={"max_attempts": 99}, headers=auth)
    assert invalid_attempts.status_code == 422

    updated = await client.patch(
        "/api/settings",
        json={
            "timezone": "America/Argentina/Buenos_Aires",
            "max_attempts": 2,
            "retry_backoff_seconds": 5,
        },
        headers=auth,
    )
    assert updated.status_code == 200
    assert updated.json()["timezone"] == "America/Argentina/Buenos_Aires"
    assert updated.json()["max_attempts"] == 2

    language = await client.patch(
        "/api/settings", json={"language": "es"}, headers=auth
    )
    assert language.status_code == 200
    assert language.json()["language"] == "es"
    assert (await client.get("/api/settings", headers=auth)).json()["language"] == "es"

    invalid_language = await client.patch(
        "/api/settings", json={"language": "fr"}, headers=auth
    )
    assert invalid_language.status_code == 422


async def test_expired_and_garbage_tokens_are_rejected(client: AsyncClient) -> None:
    expired = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "exp": datetime.now(UTC) - timedelta(minutes=5),
        },
        settings.secret_key,
        algorithm="HS256",
    )
    response = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401

    response = await client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"})
    assert response.status_code == 401


async def test_reschedule_rejected_after_execution_started(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    campaign = await create_campaign(
        client,
        auth,
        post_id=(await create_post(client, auth))["id"],
        group_ids=[(await create_group(client, auth))["id"]],
    )
    await make_targets_due(session_factory)
    await run_engine(session_factory, FakeAdapter())

    response = await client.post(
        f"/api/campaigns/{campaign['id']}/reschedule",
        json={"scheduled_at": (utcnow() + timedelta(days=1)).isoformat()},
        headers=auth,
    )
    assert response.status_code == 409


async def test_retry_cancelled_target_is_rejected(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    campaign = await create_campaign(
        client,
        auth,
        post_id=(await create_post(client, auth))["id"],
        group_ids=[(await create_group(client, auth))["id"]],
    )
    target_id = campaign["targets"][0]["id"]
    await client.post(f"/api/executions/targets/{target_id}/cancel", headers=auth)
    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 409


async def test_snapshot_media_endpoint_serves_immutable_copy(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth, text="with image")
    await client.post(
        f"/api/posts/{post['id']}/media",
        files={"file": ("pixel.png", PNG_1PX, "image/png")},
        headers=auth,
    )
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    target_id = campaign["targets"][0]["id"]

    # Removing the post image afterwards must not affect the approved snapshot.
    detail = (await client.get(f"/api/posts/{post['id']}", headers=auth)).json()
    await client.delete(f"/api/posts/{post['id']}/media/{detail['media'][0]['id']}", headers=auth)

    media = await client.get(f"/api/executions/targets/{target_id}/media/0", headers=auth)
    assert media.status_code == 200
    assert media.content == PNG_1PX

    missing = await client.get(f"/api/executions/targets/{target_id}/media/5", headers=auth)
    assert missing.status_code == 404


async def test_history_export_json_and_csv(client: AsyncClient, auth: dict[str, str]) -> None:
    campaign = await create_campaign(
        client,
        auth,
        post_id=(await create_post(client, auth))["id"],
        group_ids=[(await create_group(client, auth, name="Export Group"))["id"]],
        name="Exportable",
    )
    json_export = await client.get("/api/history/export?format=json", headers=auth)
    assert json_export.status_code == 200
    rows = json.loads(json_export.text)
    assert len(rows) == 1
    assert rows[0]["campaign_name"] == "Exportable"
    assert rows[0]["group_name"] == "Export Group"

    csv_export = await client.get("/api/history/export?format=csv", headers=auth)
    assert csv_export.headers["content-type"].startswith("text/csv")
    assert "Exportable" in csv_export.text
    assert campaign["id"] in csv_export.text


async def test_calendar_and_overview_reflect_mock_data(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])

    now = utcnow()
    calendar = await client.get(
        "/api/campaigns/calendar",
        params={
            "from": (now - timedelta(days=1)).isoformat(),
            "to": (now + timedelta(days=1)).isoformat(),
        },
        headers=auth,
    )
    assert calendar.status_code == 200
    assert len(calendar.json()["entries"]) == 1

    overview = await client.get("/api/overview", headers=auth)
    body = overview.json()
    assert body["groups"]["total"] == 1
    assert body["targets"]["SCHEDULED"] == 1
    assert len(body["upcoming"]) == 1
