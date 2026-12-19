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

    client.cookies.clear()
    no_token = await client.get("/api/auth/me")
    assert no_token.status_code == 401


async def test_short_password_is_rejected(client: AsyncClient) -> None:
    response = await client.post(
        "/api/auth/setup", json={"email": "owner@example.com", "password": "short"}
    )
    assert response.status_code == 422


async def test_session_cookie_authenticates_and_logout_clears_it(client: AsyncClient) -> None:
    setup = await client.post(
        "/api/auth/setup",
        json={"email": "owner@example.com", "password": "supersecret1"},
    )
    assert setup.status_code == 201
    set_cookie = setup.headers.get("set-cookie", "")
    assert "grupora_session=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=lax" in set_cookie
    assert "Path=/" in set_cookie

    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "owner@example.com"

    logout = await client.post("/api/auth/logout")
    assert logout.status_code == 204
    assert "grupora_session=" in logout.headers.get("set-cookie", "")

    me = await client.get("/api/auth/me")
    assert me.status_code == 401


async def test_login_attempts_are_rate_limited(client: AsyncClient) -> None:
    payload = {"email": "owner@example.com", "password": "wrong-password"}
    for _ in range(10):
        response = await client.post("/api/auth/login", json=payload)
        assert response.status_code == 401

    blocked = await client.post("/api/auth/login", json=payload)
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "rate_limited"
