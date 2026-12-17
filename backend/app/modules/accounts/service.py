from __future__ import annotations

import uuid
from datetime import UTC, datetime

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import NotFoundError
from app.core.security.crypto import decrypt_secret, encrypt_secret
from app.modules.accounts.models import ConnectionStatus, ConnectionType, FacebookAccount
from app.modules.accounts.repository import AccountRepository
from app.modules.accounts.schemas import AccountCreate, AccountUpdate
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext


class AccountService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.accounts = AccountRepository(db)

    async def list(self, ctx: TenantContext) -> list[FacebookAccount]:
        return await self.accounts.list_by_tenant(ctx.tenant_id)

    async def get(self, ctx: TenantContext, account_id: uuid.UUID) -> FacebookAccount:
        account = await self.accounts.get(ctx.tenant_id, account_id)
        if account is None:
            raise NotFoundError("Account not found")
        return account

    async def create(self, ctx: TenantContext, data: AccountCreate) -> FacebookAccount:
        account = FacebookAccount(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            account_name=data.account_name,
            connection_type=data.connection_type,
            external_account_id=data.external_account_id,
            connection_status=ConnectionStatus.DISCONNECTED,
        )
        if data.access_token:
            account.access_token_encrypted = encrypt_secret(data.access_token)
            account.connection_status = ConnectionStatus.CONNECTED
        self.accounts.db.add(account)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="facebook_account",
            entity_id=account.id,
            action="account.created",
            metadata={"account_name": account.account_name},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return account

    async def update(
        self, ctx: TenantContext, account_id: uuid.UUID, data: AccountUpdate
    ) -> FacebookAccount:
        account = await self.get(ctx, account_id)
        if data.account_name is not None:
            account.account_name = data.account_name
        if data.connection_type is not None:
            account.connection_type = data.connection_type
        if data.external_account_id is not None:
            account.external_account_id = data.external_account_id
        if data.access_token is not None:
            account.access_token_encrypted = encrypt_secret(data.access_token)
            account.connection_status = ConnectionStatus.CONNECTED
        await self.db.commit()
        await self.db.refresh(account)
        return account

    async def disconnect(self, ctx: TenantContext, account_id: uuid.UUID) -> FacebookAccount:
        account = await self.get(ctx, account_id)
        account.connection_status = ConnectionStatus.DISCONNECTED
        account.access_token_encrypted = None
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="facebook_account",
            entity_id=account.id,
            action="account.disconnected",
        )
        await self.db.commit()
        await self.db.refresh(account)
        return account

    async def delete(self, ctx: TenantContext, account_id: uuid.UUID) -> None:
        account = await self.get(ctx, account_id)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="facebook_account",
            entity_id=account.id,
            action="account.deleted",
            metadata={"account_name": account.account_name},
        )
        await self.accounts.delete(account)
        await self.db.commit()

    async def check_connection(
        self, ctx: TenantContext, account_id: uuid.UUID
    ) -> tuple[ConnectionStatus, str, datetime]:
        account = await self.get(ctx, account_id)
        now = datetime.now(UTC)

        if account.connection_type == ConnectionType.SESSION:
            status = ConnectionStatus.UNAVAILABLE
            message = (
                "Session-based connections are validated in the browser, not by the server. "
                "Open Facebook to confirm the session is still active."
            )
        elif not account.access_token_encrypted:
            status = ConnectionStatus.UNAVAILABLE
            message = "No access token stored for this account."
        else:
            token = decrypt_secret(account.access_token_encrypted)
            try:
                async with httpx.AsyncClient(timeout=10) as client:
                    response = await client.get(
                        f"{settings.facebook_graph_url}/me",
                        params={"fields": "id,name", "access_token": token},
                    )
                try:
                    payload = response.json()
                except ValueError:
                    payload = {}
                if not isinstance(payload, dict):
                    payload = {}
                if response.status_code == 200:
                    status = ConnectionStatus.CONNECTED
                    message = f"Connected as {payload.get('name', payload.get('id', 'unknown'))}."
                    if payload.get("id"):
                        account.external_account_id = str(payload["id"])
                else:
                    status = ConnectionStatus.UNAVAILABLE
                    error = payload.get("error", {})
                    if not isinstance(error, dict):
                        error = {}
                    if str(error.get("code")) == "190":
                        message = (
                            "The Facebook access token is expired or invalid. Reconnect this Page."
                        )
                    else:
                        message = f"Facebook could not verify this connection (HTTP {response.status_code})."
            except httpx.HTTPError:
                status = ConnectionStatus.UNAVAILABLE
                message = "Could not reach the Facebook Graph API. Please try again."

        account.connection_status = status
        account.last_checked_at = now
        await self.db.commit()
        await self.db.refresh(account)
        return status, message, now
