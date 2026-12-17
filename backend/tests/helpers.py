from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.infrastructure.publishers.registry import PublisherRegistry
from app.modules.campaigns.models import CampaignTarget
from app.modules.publishing.engine import PublishEngine, TickReport


def utcnow() -> datetime:
    return datetime.now(UTC)


async def create_group(
    client: AsyncClient,
    auth: dict[str, str],
    *,
    name: str = "Group A",
    url: str | None = None,
    kind: str = "GROUP",
) -> dict:
    url = url or f"https://www.facebook.com/groups/{uuid.uuid4().hex[:10]}"
    response = await client.post(
        "/api/groups",
        json={"name": name, "url": url, "target_kind": kind},
        headers=auth,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_post(
    client: AsyncClient,
    auth: dict[str, str],
    *,
    text: str = "Hello groups",
    title: str = "Post",
) -> dict:
    response = await client.post("/api/posts", json={"title": title, "content": text}, headers=auth)
    assert response.status_code == 201, response.text
    return response.json()


async def create_campaign(
    client: AsyncClient,
    auth: dict[str, str],
    *,
    post_id: str,
    group_ids: list[str],
    name: str = "Campaign",
    scheduled_at: datetime | None = None,
) -> dict:
    scheduled_at = scheduled_at or (utcnow() + timedelta(hours=1))
    await client.patch(
        f"/api/posts/{post_id}", json={"status": "READY"}, headers=auth
    )
    response = await client.post(
        "/api/campaigns",
        json={
            "name": name,
            "post_id": post_id,
            "group_ids": group_ids,
            "scheduled_at": scheduled_at.isoformat(),
            "timezone": "UTC",
        },
        headers=auth,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def campaign_targets(
    client: AsyncClient, auth: dict[str, str], campaign_id: str
) -> list[dict]:
    response = await client.get(f"/api/campaigns/{campaign_id}/targets", headers=auth)
    assert response.status_code == 200, response.text
    return response.json()


async def get_target(client: AsyncClient, auth: dict[str, str], target_id: str) -> dict:
    response = await client.get(f"/api/executions/targets/{target_id}", headers=auth)
    assert response.status_code == 200, response.text
    return response.json()


async def make_targets_due(factory: async_sessionmaker[AsyncSession]) -> None:
    async with factory() as session:
        await session.execute(
            update(CampaignTarget).values(scheduled_at=utcnow() - timedelta(seconds=5))
        )
        await session.commit()


async def run_engine(factory: async_sessionmaker[AsyncSession], adapter) -> TickReport:
    async with factory() as session:
        engine = PublishEngine(session, PublisherRegistry([adapter]))
        return await engine.tick()
