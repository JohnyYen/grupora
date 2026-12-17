from __future__ import annotations

import hashlib
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core.config.settings import settings
from app.core.security.crypto import decrypt_secret
from app.modules.accounts.models import FacebookAccount, FacebookOAuthSession

_REAL_CLIENT = httpx.AsyncClient


def configure_facebook_oauth(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(settings.__dict__, "facebook_app_id", "test-app-id")
    monkeypatch.setitem(settings.__dict__, "facebook_app_secret", "test-app-secret")
    monkeypatch.setitem(
        settings.__dict__,
        "facebook_oauth_redirect_uri",
        "https://api.example.test/api/accounts/facebook/oauth/callback",
    )
    monkeypatch.setitem(
        settings.__dict__, "frontend_settings_url", "https://app.example.test/settings"
    )
    monkeypatch.setitem(settings.__dict__, "facebook_graph_url", "https://graph.facebook.com/v27.0")


def install_graph_mock(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return _REAL_CLIENT(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", factory)


async def test_oauth_connect_lists_pages_and_encrypts_only_selected_page_token(
    client: AsyncClient,
    auth: dict[str, str],
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure_facebook_oauth(monkeypatch)
    authorize = await client.post("/api/accounts/facebook/oauth/authorize", headers=auth)
    assert authorize.status_code == 200
    assert "test-app-secret" not in authorize.text
    authorize_url = urlparse(authorize.json()["authorization_url"])
    authorize_params = parse_qs(authorize_url.query)
    state = authorize_params["state"][0]
    assert authorize_url.hostname == "www.facebook.com"
    assert set(authorize_params["scope"][0].split(",")) == {
        "pages_show_list",
        "pages_read_engagement",
        "pages_manage_posts",
    }
    assert authorize_params["redirect_uri"] == [settings.facebook_oauth_redirect_uri]

    seen_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        if request.url.path.endswith("/oauth/access_token"):
            if request.url.params.get("grant_type") == "fb_exchange_token":
                return httpx.Response(
                    200, json={"access_token": "long-lived-user-token", "expires_in": 5184000}
                )
            return httpx.Response(
                200, json={"access_token": "short-lived-user-token", "expires_in": 3600}
            )
        if request.url.path.endswith("/me/accounts"):
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"id": "page-1", "name": "First Page", "access_token": "page-token-1"},
                        {"id": "page-2", "name": "Second Page", "access_token": "page-token-2"},
                    ]
                },
            )
        if request.url.path.endswith("/me"):
            return httpx.Response(200, json={"id": "user-1", "name": "Page Owner"})
        return httpx.Response(404, json={"error": {"message": "unexpected request"}})

    install_graph_mock(monkeypatch, handler)
    callback = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"code": "one-time-code", "state": state},
        follow_redirects=False,
    )
    assert callback.status_code == 302
    callback_location = callback.headers["location"]
    assert callback_location.startswith("https://app.example.test/settings?")
    assert "test-app-secret" not in callback_location
    assert "short-lived-user-token" not in callback_location
    assert "long-lived-user-token" not in callback_location
    assert "page-token" not in callback_location
    session_id = parse_qs(urlparse(callback_location).query)["facebook_oauth"][0]
    assert len(seen_requests) == 4

    pages_response = await client.get(
        f"/api/accounts/facebook/oauth/sessions/{session_id}/pages", headers=auth
    )
    assert pages_response.status_code == 200
    assert pages_response.json() == [
        {"id": "page-1", "name": "First Page"},
        {"id": "page-2", "name": "Second Page"},
    ]
    assert "page-token" not in pages_response.text
    assert "long-lived-user-token" not in pages_response.text

    connected = await client.post(
        f"/api/accounts/facebook/oauth/sessions/{session_id}/connect",
        json={"page_id": "page-2"},
        headers=auth,
    )
    assert connected.status_code == 201
    account = connected.json()
    assert account["account_name"] == "Second Page"
    assert account["connection_type"] == "PAGE_TOKEN"
    assert account["connection_status"] == "CONNECTED"
    assert account["external_account_id"] == "page-2"
    assert "page-token-2" not in connected.text
    assert "access_token_encrypted" not in account
    assert "test-app-secret" not in connected.text

    async with session_factory() as session:
        stored = await session.scalar(
            select(FacebookAccount).where(FacebookAccount.external_account_id == "page-2")
        )
        assert stored is not None
        assert stored.access_token_encrypted != "page-token-2"
        assert decrypt_secret(stored.access_token_encrypted) == "page-token-2"

    replay = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"code": "replayed-code", "state": state},
        follow_redirects=False,
    )
    assert "facebook_oauth=invalid_state" in replay.headers["location"]


async def test_oauth_denial_and_invalid_state_return_safe_ui_statuses(
    client: AsyncClient,
    auth: dict[str, str],
    session_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure_facebook_oauth(monkeypatch)
    authorize = await client.post("/api/accounts/facebook/oauth/authorize", headers=auth)
    state = parse_qs(urlparse(authorize.json()["authorization_url"]).query)["state"][0]

    denied = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"error": "access_denied", "error_description": "User denied", "state": state},
        follow_redirects=False,
    )
    assert "facebook_oauth=denied" in denied.headers["location"]
    assert "User denied" not in denied.headers["location"]

    next_authorize = await client.post("/api/accounts/facebook/oauth/authorize", headers=auth)
    expired_state = parse_qs(urlparse(next_authorize.json()["authorization_url"]).query)["state"][0]
    async with session_factory() as session:
        oauth_session = await session.scalar(
            select(FacebookOAuthSession).where(
                FacebookOAuthSession.state_hash
                == hashlib.sha256(expired_state.encode("utf-8")).hexdigest()
            )
        )
        assert oauth_session is not None
        oauth_session.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        await session.commit()
    expired = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"code": "expired-code", "state": expired_state},
        follow_redirects=False,
    )
    assert "facebook_oauth=invalid_state" in expired.headers["location"]

    invalid = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"code": "code", "state": "not-the-issued-state"},
        follow_redirects=False,
    )
    assert "facebook_oauth=invalid_state" in invalid.headers["location"]


async def test_oauth_without_accessible_pages_returns_safe_ui_status(
    client: AsyncClient,
    auth: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure_facebook_oauth(monkeypatch)
    authorize = await client.post("/api/accounts/facebook/oauth/authorize", headers=auth)
    state = parse_qs(urlparse(authorize.json()["authorization_url"]).query)["state"][0]

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/oauth/access_token"):
            token = (
                "long-lived-user-token"
                if request.url.params.get("grant_type") == "fb_exchange_token"
                else "short-lived-user-token"
            )
            return httpx.Response(200, json={"access_token": token})
        if request.url.path.endswith("/me/accounts"):
            return httpx.Response(200, json={"data": []})
        if request.url.path.endswith("/me"):
            return httpx.Response(200, json={"id": "user-1", "name": "Page Owner"})
        return httpx.Response(404, json={"error": {"message": "unexpected request"}})

    install_graph_mock(monkeypatch, handler)
    callback = await client.get(
        "/api/accounts/facebook/oauth/callback",
        params={"code": "one-time-code", "state": state},
        follow_redirects=False,
    )
    location = callback.headers["location"]
    assert "facebook_oauth=no_pages" in location
    assert "user-token" not in location
