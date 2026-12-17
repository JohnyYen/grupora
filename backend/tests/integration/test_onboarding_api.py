from __future__ import annotations

from httpx import AsyncClient


async def test_campaign_onboarding_state_is_persisted_per_tenant(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    initial = await client.get("/api/onboarding/campaigns", headers=auth)
    assert initial.status_code == 200
    assert initial.json() == {"dismissed": False}

    dismissed = await client.put(
        "/api/onboarding/campaigns", json={"dismissed": True}, headers=auth
    )
    assert dismissed.status_code == 200
    assert dismissed.json() == {"dismissed": True}

    restored = await client.get("/api/onboarding/campaigns", headers=auth)
    assert restored.status_code == 200
    assert restored.json() == {"dismissed": True}

    replayed = await client.put(
        "/api/onboarding/campaigns", json={"dismissed": False}, headers=auth
    )
    assert replayed.status_code == 200
    assert replayed.json() == {"dismissed": False}


async def test_campaign_onboarding_state_requires_authentication(client: AsyncClient) -> None:
    response = await client.get("/api/onboarding/campaigns")
    assert response.status_code == 401
