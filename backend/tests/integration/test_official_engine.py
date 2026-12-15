"""Official Graph adapter driven through the real engine with a mocked Meta API."""

from __future__ import annotations

import httpx
import pytest
from httpx import AsyncClient

from app.infrastructure.publishers import official_graph
from app.modules.publishing.engine import PublishEngine
from tests.helpers import (
    create_campaign,
    create_group,
    create_post,
    get_target,
    make_targets_due,
)


def install_graph(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return real_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(official_graph.httpx, "AsyncClient", factory)


async def _page_campaign(client: AsyncClient, auth: dict[str, str]) -> dict:
    group = await create_group(
        client, auth, name="My Page", url="https://facebook.com/MyPage", kind="PAGE"
    )
    await client.post(
        "/api/accounts",
        json={
            "account_name": "Page token",
            "connection_type": "PAGE_TOKEN",
            "access_token": "token-value",
            "external_account_id": "123",
        },
        headers=auth,
    )
    post = await create_post(client, auth, text="Page content")
    return await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])


async def test_engine_publishes_page_post_through_official_adapter(
    client: AsyncClient,
    auth: dict[str, str],
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    campaign = await _page_campaign(client, auth)
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        return httpx.Response(200, json={"id": "123_456"})

    install_graph(monkeypatch, handler)
    await make_targets_due(session_factory)

    async with session_factory() as session:
        await PublishEngine(session).tick()

    assert seen and seen[0].endswith("/123/feed")
    target = await get_target(client, auth, campaign["targets"][0]["id"])
    assert target["status"] == "PUBLISHED"

    attempts = await client.get(
        "/api/executions/attempts",
        params={"target_id": campaign["targets"][0]["id"]},
        headers=auth,
    )
    attempt = attempts.json()["items"][0]
    assert attempt["adapter"] == "official_graph"
    assert attempt["external_reference"] == "123_456"


async def test_engine_marks_graph_timeout_as_unknown(
    client: AsyncClient,
    auth: dict[str, str],
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    campaign = await _page_campaign(client, auth)

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    install_graph(monkeypatch, handler)
    await make_targets_due(session_factory)

    async with session_factory() as session:
        await PublishEngine(session).tick()

    target_id = campaign["targets"][0]["id"]
    target = await get_target(client, auth, target_id)
    assert target["status"] == "UNKNOWN"

    retry = await client.post(f"/api/executions/targets/{target_id}/retry", headers=auth)
    assert retry.status_code == 409


async def test_engine_keeps_group_on_manual_assist_even_with_page_token(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    group = await create_group(client, auth, name="Group", url="https://facebook.com/groups/1")
    await client.post(
        "/api/accounts",
        json={
            "account_name": "Page token",
            "connection_type": "PAGE_TOKEN",
            "access_token": "token-value",
            "external_account_id": "123",
        },
        headers=auth,
    )
    post = await create_post(client, auth)
    campaign = await create_campaign(client, auth, post_id=post["id"], group_ids=[group["id"]])
    await make_targets_due(session_factory)

    async with session_factory() as session:
        await PublishEngine(session).tick()

    target = await get_target(client, auth, campaign["targets"][0]["id"])
    assert target["status"] == "REQUIRES_ACTION"
