from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import AppError, NotFoundError
from app.core.security.crypto import decrypt_secret, encrypt_secret
from app.modules.accounts.models import (
    ConnectionStatus,
    ConnectionType,
    FacebookAccount,
    FacebookOAuthSession,
)
from app.modules.accounts.repository import AccountRepository
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext

OAUTH_SESSION_TTL = timedelta(minutes=10)
PAGE_LIST_MAX_REQUESTS = 25
FACEBOOK_SCOPES = "pages_show_list,pages_read_engagement,pages_manage_posts"


class FacebookOAuthError(Exception):
    pass


class FacebookOAuthService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.accounts = AccountRepository(db)

    async def create_authorization_url(self, ctx: TenantContext) -> str:
        self._ensure_configured()
        now = datetime.now(UTC)
        await self.db.execute(
            delete(FacebookOAuthSession).where(FacebookOAuthSession.expires_at <= now)
        )
        state = secrets.token_urlsafe(32)
        session = FacebookOAuthSession(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            state_hash=self._state_hash(state),
            expires_at=now + OAUTH_SESSION_TTL,
        )
        self.db.add(session)
        await self.db.commit()

        version = urlsplit(settings.facebook_graph_url).path.rstrip("/").rsplit("/", 1)[-1]
        if not re.fullmatch(r"v\d+\.\d+", version):
            raise AppError("Facebook OAuth is not configured correctly", status_code=503)
        return (
            "https://www.facebook.com/"
            + version
            + "/dialog/oauth?"
            + urlencode(
                {
                    "client_id": settings.facebook_app_id,
                    "redirect_uri": settings.facebook_oauth_redirect_uri,
                    "response_type": "code",
                    "scope": FACEBOOK_SCOPES,
                    "state": state,
                }
            )
        )

    async def callback_redirect(
        self, *, state: str | None, code: str | None, error: str | None
    ) -> str:
        session = await self._consume_state(state)
        if session is None:
            return self._settings_redirect("invalid_state")

        if error == "access_denied":
            await self._delete_session(session)
            return self._settings_redirect("denied")
        if not code:
            await self._delete_session(session)
            return self._settings_redirect("provider_error")

        try:
            pages = await self._fetch_pages(code)
        except FacebookOAuthError:
            await self._delete_session(session)
            return self._settings_redirect("provider_error")

        if not pages:
            await self._delete_session(session)
            return self._settings_redirect("no_pages")

        session.pages_encrypted = encrypt_secret(json.dumps(pages))
        await self.db.commit()
        return self._settings_redirect("", session_id=str(session.id))

    async def list_pages(self, ctx: TenantContext, session_id: uuid.UUID) -> list[dict[str, str]]:
        session = await self._get_pending_session(ctx, session_id)
        pages = self._decrypt_pages(session.pages_encrypted)
        return [{"id": page["id"], "name": page["name"]} for page in pages]

    async def connect_page(
        self, ctx: TenantContext, session_id: uuid.UUID, page_id: str
    ) -> FacebookAccount:
        session = await self._get_pending_session(ctx, session_id)
        page = next(
            (
                item
                for item in self._decrypt_pages(session.pages_encrypted)
                if item["id"] == page_id
            ),
            None,
        )
        if page is None:
            raise NotFoundError("That Page is not available in this Facebook connection.")

        existing = await self.db.scalar(
            select(FacebookAccount).where(
                FacebookAccount.tenant_id == ctx.tenant_id,
                FacebookAccount.connection_type == ConnectionType.PAGE_TOKEN,
                FacebookAccount.external_account_id == page["id"],
            )
        )
        if existing is None:
            account = FacebookAccount(
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                account_name=page["name"],
                connection_type=ConnectionType.PAGE_TOKEN,
                connection_status=ConnectionStatus.CONNECTED,
                external_account_id=page["id"],
                access_token_encrypted=encrypt_secret(page["access_token"]),
            )
            await self.accounts.add(account)
        else:
            account = existing
            account.user_id = ctx.user_id
            account.account_name = page["name"]
            account.connection_status = ConnectionStatus.CONNECTED
            account.external_account_id = page["id"]
            account.access_token_encrypted = encrypt_secret(page["access_token"])

        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="facebook_account",
            entity_id=account.id,
            action="account.facebook_oauth_connected",
            metadata={"account_name": account.account_name},
        )
        await self.db.delete(session)
        await self.db.commit()
        await self.db.refresh(account)
        return account

    async def _fetch_pages(self, code: str) -> list[dict[str, str]]:
        async with httpx.AsyncClient(timeout=10) as client:
            token_payload = await self._graph_get(
                client,
                "/oauth/access_token",
                {
                    "client_id": settings.facebook_app_id,
                    "client_secret": settings.facebook_app_secret,
                    "redirect_uri": settings.facebook_oauth_redirect_uri,
                    "code": code,
                },
            )
            short_lived_token = self._required_string(token_payload, "access_token")
            long_lived_payload = await self._graph_get(
                client,
                "/oauth/access_token",
                {
                    "grant_type": "fb_exchange_token",
                    "client_id": settings.facebook_app_id,
                    "client_secret": settings.facebook_app_secret,
                    "fb_exchange_token": short_lived_token,
                },
            )
            user_token = self._required_string(long_lived_payload, "access_token")
            user = await self._graph_get(
                client, "/me", {"fields": "id,name", "access_token": user_token}
            )
            self._required_string(user, "id")
            return await self._list_pages(client, user_token)

    async def _list_pages(self, client: httpx.AsyncClient, user_token: str) -> list[dict[str, str]]:
        pages: list[dict[str, str]] = []
        cursor: str | None = None
        for _ in range(PAGE_LIST_MAX_REQUESTS):
            params = {"fields": "id,name,access_token", "limit": "100", "access_token": user_token}
            if cursor:
                params["after"] = cursor
            payload = await self._graph_get(client, "/me/accounts", params)
            raw_pages = payload.get("data")
            if not isinstance(raw_pages, list):
                raise FacebookOAuthError
            for raw_page in raw_pages:
                if not isinstance(raw_page, dict):
                    continue
                page_id = raw_page.get("id")
                name = raw_page.get("name")
                token = raw_page.get("access_token")
                if all(isinstance(value, str) and value for value in (page_id, name, token)):
                    pages.append({"id": page_id, "name": name, "access_token": token})

            paging = payload.get("paging")
            cursors = paging.get("cursors") if isinstance(paging, dict) else None
            next_cursor = cursors.get("after") if isinstance(cursors, dict) else None
            if not isinstance(next_cursor, str) or not next_cursor or next_cursor == cursor:
                return pages
            cursor = next_cursor
        raise FacebookOAuthError

    async def _graph_get(
        self, client: httpx.AsyncClient, path: str, params: dict[str, str]
    ) -> dict[str, object]:
        try:
            response = await client.get(
                f"{settings.facebook_graph_url.rstrip('/')}{path}", params=params
            )
            payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise FacebookOAuthError from exc
        if response.status_code >= 400 or not isinstance(payload, dict) or "error" in payload:
            raise FacebookOAuthError
        return payload

    async def _consume_state(self, state: str | None) -> FacebookOAuthSession | None:
        if not state:
            return None
        state_hash = self._state_hash(state)
        session = await self.db.scalar(
            select(FacebookOAuthSession).where(FacebookOAuthSession.state_hash == state_hash)
        )
        if session is None or not hmac.compare_digest(session.state_hash, state_hash):
            return None

        now = datetime.now(UTC)
        if session.expires_at <= now or session.state_consumed_at is not None:
            return None
        result = await self.db.execute(
            update(FacebookOAuthSession)
            .where(
                FacebookOAuthSession.id == session.id,
                FacebookOAuthSession.state_consumed_at.is_(None),
                FacebookOAuthSession.expires_at > now,
            )
            .values(state_consumed_at=now)
        )
        if result.rowcount != 1:
            await self.db.rollback()
            return None
        session.state_consumed_at = now
        await self.db.commit()
        return session

    async def _get_pending_session(
        self, ctx: TenantContext, session_id: uuid.UUID
    ) -> FacebookOAuthSession:
        session = await self.db.scalar(
            select(FacebookOAuthSession).where(
                FacebookOAuthSession.id == session_id,
                FacebookOAuthSession.tenant_id == ctx.tenant_id,
                FacebookOAuthSession.user_id == ctx.user_id,
            )
        )
        if (
            session is None
            or session.expires_at <= datetime.now(UTC)
            or session.pages_encrypted is None
        ):
            raise NotFoundError("Facebook Page selection expired. Connect Facebook again.")
        return session

    async def _delete_session(self, session: FacebookOAuthSession) -> None:
        await self.db.delete(session)
        await self.db.commit()

    def _decrypt_pages(self, encrypted_pages: str | None) -> list[dict[str, str]]:
        try:
            payload = json.loads(decrypt_secret(encrypted_pages or ""))
        except (ValueError, json.JSONDecodeError) as exc:
            raise NotFoundError("Facebook Page selection expired. Connect Facebook again.") from exc
        if not isinstance(payload, list):
            raise NotFoundError("Facebook Page selection expired. Connect Facebook again.")
        pages = [
            page
            for page in payload
            if isinstance(page, dict)
            and all(
                isinstance(page.get(key), str) and page[key]
                for key in ("id", "name", "access_token")
            )
        ]
        return pages

    def _ensure_configured(self) -> None:
        configured = (
            settings.facebook_app_id,
            settings.facebook_app_secret,
            settings.facebook_oauth_redirect_uri,
            settings.frontend_settings_url,
        )
        if not all(configured):
            raise AppError("Facebook OAuth is not configured on this server.", status_code=503)
        callback = urlsplit(settings.facebook_oauth_redirect_uri)
        frontend = urlsplit(settings.frontend_settings_url)
        if callback.scheme not in {"http", "https"} or not callback.netloc:
            raise AppError("Facebook OAuth is not configured correctly.", status_code=503)
        if frontend.scheme not in {"http", "https"} or not frontend.netloc:
            raise AppError("Facebook OAuth is not configured correctly.", status_code=503)
        if settings.environment == "production" and callback.scheme != "https":
            raise AppError(
                "Facebook OAuth requires an HTTPS callback in production.", status_code=503
            )

    def _settings_redirect(self, status_code: str, *, session_id: str | None = None) -> str:
        target = urlsplit(settings.frontend_settings_url)
        query = parse_qsl(target.query, keep_blank_values=True)
        query = [(key, value) for key, value in query if key != "facebook_oauth"]
        query.append(("facebook_oauth", session_id or status_code or "error"))
        return urlunsplit((target.scheme, target.netloc, target.path, urlencode(query), ""))

    @staticmethod
    def _state_hash(state: str) -> str:
        return hashlib.sha256(state.encode("utf-8")).hexdigest()

    @staticmethod
    def _required_string(payload: dict[str, object], key: str) -> str:
        value = payload.get(key)
        if not isinstance(value, str) or not value:
            raise FacebookOAuthError
        return value
