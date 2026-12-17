from __future__ import annotations

import uuid

import httpx
import pytest

from app.core.security.crypto import encrypt_secret
from app.infrastructure.publishers import official_graph
from app.infrastructure.publishers.base import PublishOutcome, PublishRequest
from app.infrastructure.publishers.official_graph import OfficialGraphAdapter
from app.modules.accounts.models import ConnectionStatus, ConnectionType, FacebookAccount
from app.modules.groups.domain import TargetKind
from app.modules.groups.models import FacebookGroup


def _request() -> PublishRequest:
    group = FacebookGroup(
        id=uuid.uuid4(),
        name="My Page",
        url="https://facebook.com/MyPage",
        normalized_url="https://facebook.com/MyPage",
        categories=[],
        target_kind=TargetKind.PAGE,
        external_id="123",
    )
    account = FacebookAccount(
        id=uuid.uuid4(),
        account_name="page token",
        connection_type=ConnectionType.PAGE_TOKEN,
        connection_status=ConnectionStatus.CONNECTED,
        external_account_id="123",
        access_token_encrypted=encrypt_secret("secret-token"),
    )
    return PublishRequest(
        target_id=uuid.uuid4(),
        idempotency_key=uuid.uuid4(),
        group=group,
        account=account,
        snapshot={"text": "hello page", "media": []},
        attempt_number=1,
    )


def _install_transport(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return real_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(official_graph.httpx, "AsyncClient", factory)


async def test_publishes_page_post(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["body"] = request.content
        return httpx.Response(200, json={"id": "123_456"})

    _install_transport(monkeypatch, handler)
    result = await OfficialGraphAdapter().publish(_request())
    assert result.outcome is PublishOutcome.PUBLISHED
    assert result.external_reference == "123_456"
    assert captured["path"].endswith("/123/feed")
    assert b"message=hello+page" in captured["body"] or b"message=hello%20page" in captured["body"]
    assert b"secret-token" in captured["body"]


async def test_graph_400_is_permanent_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": {"message": "Invalid parameter"}})

    _install_transport(monkeypatch, handler)
    result = await OfficialGraphAdapter().publish(_request())
    assert result.outcome is PublishOutcome.FAILED
    assert result.retryable is False
    assert result.message == "Facebook Graph API returned HTTP 400"


async def test_graph_error_never_echoes_a_token(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400,
            json={"error": {"code": 190, "message": "Rejected secret-token-value"}},
        )

    _install_transport(monkeypatch, handler)
    result = await OfficialGraphAdapter().publish(_request())
    assert result.outcome is PublishOutcome.FAILED
    assert "expired or invalid" in result.message
    assert "secret-token-value" not in result.message


async def test_timeout_is_unknown(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    _install_transport(monkeypatch, handler)
    result = await OfficialGraphAdapter().publish(_request())
    assert result.outcome is PublishOutcome.UNKNOWN


async def test_connection_error_is_retryable(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    _install_transport(monkeypatch, handler)
    result = await OfficialGraphAdapter().publish(_request())
    assert result.outcome is PublishOutcome.FAILED
    assert result.retryable is True


def test_supports_only_page_destinations() -> None:
    request = _request()
    assert OfficialGraphAdapter().supports(request)

    group = FacebookGroup(
        id=uuid.uuid4(),
        name="Group",
        url="https://facebook.com/groups/1",
        normalized_url="https://facebook.com/groups/1",
        categories=[],
        target_kind=TargetKind.GROUP,
        external_id="1",
    )
    group_request = PublishRequest(
        target_id=uuid.uuid4(),
        idempotency_key=uuid.uuid4(),
        group=group,
        account=request.account,
        snapshot=request.snapshot,
        attempt_number=1,
    )
    assert not OfficialGraphAdapter().supports(group_request)
