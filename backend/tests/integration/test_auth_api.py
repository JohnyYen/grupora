from __future__ import annotations

from httpx import AsyncClient


async def test_setup_is_one_time_and_login_works(client: AsyncClient) -> None:
    status = await client.get("/api/auth/status")
    assert status.json() == {"setup_required": True}

    setup = await client.post(
        "/api/auth/setup",
        json={"email": "owner@example.com", "password": "supersecret1"},
    )
    assert setup.status_code == 201
    token = setup.json()["access_token"]

    status = await client.get("/api/auth/status")
    assert status.json() == {"setup_required": False}

    again = await client.post(
        "/api/auth/setup",
        json={"email": "other@example.com", "password": "supersecret1"},
    )
    assert again.status_code == 409

    bad_login = await client.post(
        "/api/auth/login", json={"email": "owner@example.com", "password": "wrong-pass"}
    )
    assert bad_login.status_code == 401
    assert bad_login.json()["code"] == "invalid_credentials"

    login = await client.post(
        "/api/auth/login", json={"email": "owner@example.com", "password": "supersecret1"}
    )
    assert login.status_code == 200

    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "owner@example.com"

    no_token = await client.get("/api/auth/me")
    assert no_token.status_code == 401


async def test_short_password_is_rejected(client: AsyncClient) -> None:
    response = await client.post(
        "/api/auth/setup", json={"email": "owner@example.com", "password": "short"}
    )
    assert response.status_code == 422
