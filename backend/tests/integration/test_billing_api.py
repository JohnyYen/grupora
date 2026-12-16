from __future__ import annotations

import json
import time
import uuid

from httpx import AsyncClient

from app.core.config.settings import settings
from app.core.security.passwords import hash_password
from app.modules.auth.models import User
from app.modules.billing.gateway import sign_payload
from app.modules.tenancy.models import Membership, MembershipRole


async def _setup(client: AsyncClient) -> dict[str, str]:
    response = await client.post(
        "/api/auth/setup", json={"email": "owner@example.com", "password": "supersecret1"}
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _signed(event: dict, secret: str | None = None, timestamp: int | None = None):
    raw = json.dumps(event, separators=(",", ":")).encode()
    header = sign_payload(raw, secret or settings.billing_webhook_secret, timestamp)
    return raw, {"X-Billing-Signature": header}


async def _webhook(client: AsyncClient, event: dict, **kwargs):
    raw, headers = _signed(event, **kwargs)
    return await client.post("/api/billing/webhook/mock", content=raw, headers=headers)


async def test_self_hosted_setup_gets_free_active_subscription(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    subscription = await client.get("/api/billing/subscription", headers=auth)
    body = subscription.json()
    assert body["status"] == "ACTIVE"
    assert body["plan"]["code"] == "self_hosted"
    assert body["provider"] == "self_hosted"
    assert body["current_period_end"] is None

    plans = await client.get("/api/billing/plans", headers=auth)
    assert {plan["code"] for plan in plans.json()} >= {
        "self_hosted",
        "starter",
        "pro",
        "scale",
    }

    checkout = await client.post(
        "/api/billing/checkout", json={"plan_code": "pro"}, headers=auth
    )
    assert checkout.status_code == 400


async def test_saas_trial_checkout_and_signed_webhook_lifecycle(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "deployment_mode", "saas")
    auth = await _setup(client)
    context = (await client.get("/api/auth/context", headers=auth)).json()
    tenant_id = context["tenant"]["id"]

    trial = (await client.get("/api/billing/subscription", headers=auth)).json()
    assert trial["status"] == "TRIALING"
    assert trial["plan"]["code"] == "pro"
    assert trial["trial_end"] is not None

    checkout = await client.post(
        "/api/billing/checkout", json={"plan_code": "starter"}, headers=auth
    )
    assert checkout.status_code == 200, checkout.text
    assert checkout.json()["provider"] == "mock"
    assert "plan=starter" in checkout.json()["url"]

    completed = {
        "id": "evt_checkout_1",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "metadata": {"tenant_id": tenant_id, "plan_code": "starter"},
                "subscription": "sub_test_1",
                "customer": "cus_test_1",
                "current_period_end": 1893456000,
            }
        },
    }
    response = await _webhook(client, completed)
    assert response.status_code == 200, response.text
    assert response.json()["duplicate"] is False

    active = (await client.get("/api/billing/subscription", headers=auth)).json()
    assert active["status"] == "ACTIVE"
    assert active["plan"]["code"] == "starter"

    duplicate = await _webhook(client, completed)
    assert duplicate.status_code == 200
    assert duplicate.json()["duplicate"] is True

    past_due = {
        "id": "evt_subscription_2",
        "type": "customer.subscription.updated",
        "data": {
            "object": {
                "id": "sub_test_1",
                "status": "past_due",
                "metadata": {"tenant_id": tenant_id, "plan_code": "starter"},
                "current_period_end": 1893542400,
                "cancel_at_period_end": False,
            }
        },
    }
    assert (await _webhook(client, past_due)).status_code == 200
    assert (await client.get("/api/billing/subscription", headers=auth)).json()[
        "status"
    ] == "PAST_DUE"

    deleted = {
        "id": "evt_subscription_3",
        "type": "customer.subscription.deleted",
        "data": {"object": {"id": "sub_test_1", "status": "canceled"}},
    }
    assert (await _webhook(client, deleted)).status_code == 200
    canceled = (await client.get("/api/billing/subscription", headers=auth)).json()
    assert canceled["status"] == "CANCELED"
    assert canceled["canceled_at"] is not None


async def test_webhook_rejects_bad_or_stale_signatures(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    payload = json.dumps({"id": "evt_bad", "type": "checkout.session.completed"}).encode()

    missing = await client.post("/api/billing/webhook/mock", content=payload)
    assert missing.status_code == 400

    forged = await client.post(
        "/api/billing/webhook/mock",
        content=payload,
        headers={"X-Billing-Signature": "t=9999999999,v1=deadbeef"},
    )
    assert forged.status_code == 400

    stale = await _webhook(
        client,
        {"id": "evt_stale", "type": "checkout.session.completed"},
        timestamp=int(time.time()) - 10_000,
    )
    assert stale.status_code == 400

    wrong_secret = await _webhook(
        client,
        {"id": "evt_wrong_secret", "type": "checkout.session.completed"},
        secret="whsec_another_secret",
    )
    assert wrong_secret.status_code == 400


async def test_only_admins_can_manage_billing(
    client: AsyncClient, monkeypatch, session_factory
) -> None:
    monkeypatch.setattr(settings, "deployment_mode", "saas")
    auth = await _setup(client)
    context = (await client.get("/api/auth/context", headers=auth)).json()

    async with session_factory() as session:
        user = User(email="member@example.com", password_hash=hash_password("supersecret1"))
        session.add(user)
        await session.flush()
        session.add(
            Membership(
                tenant_id=uuid.UUID(context["tenant"]["id"]),
                user_id=user.id,
                role=MembershipRole.MEMBER,
            )
        )
        await session.commit()

    login = await client.post(
        "/api/auth/login",
        json={"email": "member@example.com", "password": "supersecret1"},
    )
    member_auth = {"Authorization": f"Bearer {login.json()['access_token']}"}

    assert (await client.get("/api/billing/subscription", headers=member_auth)).status_code == 200
    checkout = await client.post(
        "/api/billing/checkout", json={"plan_code": "pro"}, headers=member_auth
    )
    assert checkout.status_code == 403
    cancel = await client.post("/api/billing/cancel", headers=member_auth)
    assert cancel.status_code == 403
