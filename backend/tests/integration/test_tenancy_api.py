from __future__ import annotations

import uuid

from httpx import AsyncClient

from app.core.config.settings import settings
from app.core.security.passwords import hash_password
from app.modules.auth.models import User
from app.modules.tenancy.models import Membership, MembershipRole
from tests.helpers import create_campaign, create_group, create_post


async def _setup(client: AsyncClient, email: str = "owner@example.com") -> dict[str, str]:
    response = await client.post(
        "/api/auth/setup", json={"email": email, "password": "supersecret1"}
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _register(
    client: AsyncClient, email: str, organization: str = "Acme"
) -> dict[str, str]:
    response = await client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "supersecret1",
            "organization_name": organization,
        },
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _login(client: AsyncClient, email: str) -> dict[str, str]:
    response = await client.post(
        "/api/auth/login", json={"email": email, "password": "supersecret1"}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def _add_member(session_factory, tenant_id: str, email: str) -> None:
    async with session_factory() as session:
        user = User(email=email, password_hash=hash_password("supersecret1"))
        session.add(user)
        await session.flush()
        session.add(
            Membership(
                tenant_id=uuid.UUID(tenant_id),
                user_id=user.id,
                role=MembershipRole.MEMBER,
            )
        )
        await session.commit()


async def test_setup_creates_owner_tenant(client: AsyncClient, auth: dict[str, str]) -> None:
    context = await client.get("/api/auth/context", headers=auth)
    assert context.status_code == 200
    body = context.json()
    assert body["role"] == "OWNER"
    assert body["deployment_mode"] == "self_hosted"
    assert body["tenant"]["name"] == "owner@example.com"

    current = await client.get("/api/tenants/current", headers=auth)
    assert current.json()["member_count"] == 1

    members = await client.get("/api/tenants/current/members", headers=auth)
    assert [(member["email"], member["role"]) for member in members.json()] == [
        ("owner@example.com", "OWNER")
    ]


async def test_registration_is_disabled_in_self_hosted_mode(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    response = await client.post(
        "/api/auth/register",
        json={"email": "second@example.com", "password": "supersecret1"},
    )
    assert response.status_code == 403


async def test_saas_tenants_are_isolated_across_entities(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "deployment_mode", "saas")
    tenant_a = await _setup(client, "a@example.com")
    tenant_b = await _register(client, "b@example.com")

    group_a = await create_group(
        client, tenant_a, name="A group", url="https://facebook.com/groups/tenant-a"
    )
    post_a = await create_post(client, tenant_a, title="A post")
    account_a = await client.post(
        "/api/accounts",
        json={"account_name": "A account", "connection_type": "SESSION"},
        headers=tenant_a,
    )
    assert account_a.status_code == 201
    await client.patch("/api/settings", json={"timezone": "Europe/Madrid"}, headers=tenant_a)
    campaign_a = await create_campaign(
        client, tenant_a, post_id=post_a["id"], group_ids=[group_a["id"]]
    )

    # B sees none of A's rows.
    groups_b = await client.get("/api/groups", headers=tenant_b)
    assert groups_b.json()["total"] == 0
    assert (await client.get(f"/api/groups/{group_a['id']}", headers=tenant_b)).status_code == 404

    posts_b = await client.get("/api/posts", headers=tenant_b)
    assert posts_b.json()["total"] == 0
    assert (await client.get(f"/api/posts/{post_a['id']}", headers=tenant_b)).status_code == 404

    campaigns_b = await client.get("/api/campaigns", headers=tenant_b)
    assert campaigns_b.json()["total"] == 0
    assert (
        await client.get(f"/api/campaigns/{campaign_a['id']}", headers=tenant_b)
    ).status_code == 404

    targets_b = await client.get("/api/executions/targets", headers=tenant_b)
    assert targets_b.json()["total"] == 0

    accounts_b = await client.get("/api/accounts", headers=tenant_b)
    assert accounts_b.json() == []

    settings_b = await client.get("/api/settings", headers=tenant_b)
    assert settings_b.json()["timezone"] == "UTC"

    # Cross-tenant ids are rejected on writes too.
    cross_campaign = await client.post(
        "/api/campaigns",
        json={
            "name": "cross",
            "post_id": post_a["id"],
            "group_ids": [group_a["id"]],
            "scheduled_at": "2030-01-01T00:00:00+00:00",
            "timezone": "UTC",
        },
        headers=tenant_b,
    )
    assert cross_campaign.status_code == 404


async def test_members_of_one_tenant_share_data(
    client: AsyncClient, auth: dict[str, str], session_factory
) -> None:
    group = await create_group(
        client, auth, name="Shared group", url="https://facebook.com/groups/shared"
    )
    context = (await client.get("/api/auth/context", headers=auth)).json()
    await _add_member(session_factory, context["tenant"]["id"], "member@example.com")
    member_auth = await _login(client, "member@example.com")

    member_context = (await client.get("/api/auth/context", headers=member_auth)).json()
    assert member_context["tenant"]["id"] == context["tenant"]["id"]
    assert member_context["role"] == "MEMBER"

    groups = await client.get("/api/groups", headers=member_auth)
    assert [item["id"] for item in groups.json()["items"]] == [group["id"]]

    # A member can create content inside the shared tenant.
    post = await create_post(client, member_auth, title="Member post")
    owner_view = await client.get(f"/api/posts/{post['id']}", headers=auth)
    assert owner_view.status_code == 200
