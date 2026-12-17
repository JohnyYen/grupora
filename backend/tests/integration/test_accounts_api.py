from __future__ import annotations

import httpx
import pytest
from httpx import AsyncClient

_REAL_CLIENT = httpx.AsyncClient


def install_graph_mock(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return _REAL_CLIENT(*args, **kwargs)

    monkeypatch.setattr("app.modules.accounts.service.httpx.AsyncClient", factory)


async def test_account_lifecycle_never_exposes_token(
    client: AsyncClient, auth: dict[str, str]
) -> None:
    created = await client.post(
        "/api/accounts",
        json={"account_name": "Personal", "connection_type": "SESSION"},
        headers=auth,
    )
    assert created.status_code == 201
    account = created.json()
    assert account["connection_status"] == "DISCONNECTED"
    assert "access_token" not in account
    assert "access_token_encrypted" not in account

    listed = await client.get("/api/accounts", headers=auth)
    assert len(listed.json()) == 1

    # A browser session cannot be verified server-side; be honest about it.
    check = await client.post(f"/api/accounts/{account['id']}/check", headers=auth)
    assert check.json()["status"] == "UNAVAILABLE"
    assert "browser" in check.json()["message"].lower()

    deleted = await client.delete(f"/api/accounts/{account['id']}", headers=auth)
    assert deleted.status_code == 204
    assert (await client.get("/api/accounts", headers=auth)).json() == []


async def test_page_token_check_with_mocked_graph(
    client: AsyncClient, auth: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    created = await client.post(
        "/api/accounts",
        json={
            "account_name": "Page token",
            "connection_type": "PAGE_TOKEN",
            "access_token": "token-value",
            "external_account_id": "123",
        },
        headers=auth,
    )
    assert created.status_code == 201
    account = created.json()
    assert account["connection_status"] == "CONNECTED"

    install_graph_mock(
        monkeypatch,
        lambda request: httpx.Response(200, json={"id": "123", "name": "My Page"}),
    )
    check = await client.post(f"/api/accounts/{account['id']}/check", headers=auth)
    assert check.json()["status"] == "CONNECTED"
    assert "My Page" in check.json()["message"]

    install_graph_mock(
        monkeypatch,
        lambda request: httpx.Response(
            400,
            json={"error": {"code": 190, "message": "Invalid token-value for token-value"}},
        ),
    )
    check = await client.post(f"/api/accounts/{account['id']}/check", headers=auth)
    assert check.json()["status"] == "UNAVAILABLE"
    assert "expired or invalid" in check.json()["message"]
    assert "token-value" not in check.text

    disconnected = await client.post(f"/api/accounts/{account['id']}/disconnect", headers=auth)
    assert disconnected.json()["connection_status"] == "DISCONNECTED"

    check = await client.post(f"/api/accounts/{account['id']}/check", headers=auth)
    assert check.json()["status"] == "UNAVAILABLE"
    assert "No access token" in check.json()["message"]
