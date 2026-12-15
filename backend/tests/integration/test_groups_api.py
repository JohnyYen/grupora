from __future__ import annotations

from httpx import AsyncClient

from tests.helpers import create_group


async def test_group_crud_and_normalized_duplicates(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    group = await create_group(
        client, auth, name="Devs", url="https://www.facebook.com/groups/devs/"
    )
    assert group["normalized_url"] == "https://facebook.com/groups/devs"
    assert group["status"] == "ACTIVE"

    duplicate = await client.post(
        "/api/groups",
        json={"name": "Other", "url": "http://m.facebook.com/groups/devs?ref=share"},
        headers=auth,
    )
    assert duplicate.status_code == 409

    invalid = await client.post(
        "/api/groups", json={"name": "Nope", "url": "https://example.com/groups/1"}, headers=auth
    )
    assert invalid.status_code == 422

    wrong_kind = await client.post(
        "/api/groups",
        json={"name": "Nope", "url": "https://facebook.com/somepage", "target_kind": "GROUP"},
        headers=auth,
    )
    assert wrong_kind.status_code == 422

    updated = await client.patch(
        f"/api/groups/{group['id']}",
        json={"name": "Devs Renamed", "categories": ["tech", "jobs"]},
        headers=auth,
    )
    assert updated.json()["name"] == "Devs Renamed"

    deactivated = await client.post(f"/api/groups/{group['id']}/deactivate", headers=auth)
    assert deactivated.json()["status"] == "INACTIVE"

    reactivated = await client.post(f"/api/groups/{group['id']}/activate", headers=auth)
    assert reactivated.json()["status"] == "ACTIVE"


async def test_group_search_filters_and_pagination(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    await create_group(client, auth, name="Python Argentina", url="https://facebook.com/groups/py1")
    await create_group(client, auth, name="Rust Users", url="https://facebook.com/groups/rs1")
    await create_group(client, auth, name="Python Brasil", url="https://facebook.com/groups/py2")

    search = await client.get("/api/groups", params={"q": "python"}, headers=auth)
    assert search.json()["total"] == 2

    page = await client.get("/api/groups", params={"page_size": 2}, headers=auth)
    body = page.json()
    assert body["total"] == 3
    assert len(body["items"]) == 2
    assert body["pages"] == 2


async def test_group_requires_auth(client: AsyncClient) -> None:
    response = await client.get("/api/groups")
    assert response.status_code == 401
