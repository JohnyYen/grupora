from __future__ import annotations

from datetime import timedelta

from httpx import AsyncClient

from tests.helpers import create_campaign, create_group, create_post, utcnow


async def test_campaign_creation_expands_targets(client: AsyncClient, auth: dict[str, str]) -> None:
    group_a = await create_group(client, auth, name="A")
    group_b = await create_group(client, auth, name="B")
    post = await create_post(client, auth, text="Shared text")

    campaign = await create_campaign(
        client, auth, post_id=post["id"], group_ids=[group_a["id"], group_b["id"]]
    )
    assert campaign["status"] == "SCHEDULED"
    assert len(campaign["targets"]) == 2
    assert campaign["progress"]["pending"] == 2
    assert all(target["status"] == "SCHEDULED" for target in campaign["targets"])


async def test_campaign_rejects_inactive_group_and_empty_post(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    await client.patch(f"/api/posts/{post['id']}", json={"status": "READY"}, headers=auth)
    await client.post(f"/api/groups/{group['id']}/deactivate", headers=auth)

    response = await client.post(
        "/api/campaigns",
        json={
            "name": "Inactive target",
            "post_id": post["id"],
            "group_ids": [group["id"]],
            "scheduled_at": (utcnow() + timedelta(hours=1)).isoformat(),
            "timezone": "UTC",
        },
        headers=auth,
    )
    assert response.status_code == 422

    empty = await create_post(client, auth, text="")
    await client.patch(f"/api/posts/{empty['id']}", json={"status": "READY"}, headers=auth)
    group2 = await create_group(client, auth)
    response = await client.post(
        "/api/campaigns",
        json={
            "name": "Empty",
            "post_id": empty["id"],
            "group_ids": [group2["id"]],
            "scheduled_at": (utcnow() + timedelta(hours=1)).isoformat(),
            "timezone": "UTC",
        },
        headers=auth,
    )
    assert response.status_code == 422


async def test_campaign_rejects_draft_post(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    response = await client.post(
        "/api/campaigns",
        json={
            "name": "Draft post",
            "post_id": post["id"],
            "group_ids": [group["id"]],
            "scheduled_at": (utcnow() + timedelta(hours=1)).isoformat(),
            "timezone": "UTC",
        },
        headers=auth,
    )
    assert response.status_code == 422
    assert "READY" in response.json()["detail"]


async def test_campaign_rejects_past_schedule(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    await client.patch(f"/api/posts/{post['id']}", json={"status": "READY"}, headers=auth)
    response = await client.post(
        "/api/campaigns",
        json={
            "name": "Past",
            "post_id": post["id"],
            "group_ids": [group["id"]],
            "scheduled_at": (utcnow() - timedelta(hours=1)).isoformat(),
            "timezone": "UTC",
        },
        headers=auth,
    )
    assert response.status_code == 422


async def test_content_snapshot_is_immutable(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth, text="approved text")
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    target_id = campaign["targets"][0]["id"]

    await client.patch(
        f"/api/posts/{post['id']}", json={"content": "edited after approval"}, headers=auth
    )

    package = await client.get(f"/api/executions/targets/{target_id}/package", headers=auth)
    assert package.status_code == 200
    assert package.json()["text"] == "approved text"


async def test_cancel_and_reschedule(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])

    rescheduled = await client.post(
        f"/api/campaigns/{campaign['id']}/reschedule",
        json={"scheduled_at": (utcnow() + timedelta(days=1)).isoformat()},
        headers=auth,
    )
    assert rescheduled.status_code == 200

    cancelled = await client.post(f"/api/campaigns/{campaign['id']}/cancel", headers=auth)
    body = cancelled.json()
    assert body["cancelled_at"] is not None
    assert body["targets"][0]["status"] == "CANCELLED"
    assert body["status"] == "CANCELLED"

    retry = await client.post(
        f"/api/executions/targets/{campaign['targets'][0]['id']}/retry", headers=auth
    )
    assert retry.status_code == 409


async def test_group_with_history_cannot_be_deleted(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])

    response = await client.delete(f"/api/groups/{group['id']}", headers=auth)
    assert response.status_code == 409


async def test_deactivated_group_keeps_history(client: AsyncClient, auth: dict[str, str]) -> None:
    group = await create_group(client, auth)
    post = await create_post(client, auth)
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])

    await client.post(f"/api/groups/{group['id']}/deactivate", headers=auth)
    detail = await client.get(f"/api/campaigns/{campaign['id']}", headers=auth)
    assert detail.status_code == 200
    assert len(detail.json()["targets"]) == 1
