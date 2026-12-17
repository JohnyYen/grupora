from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, Response, status
from fastapi.responses import RedirectResponse

from app.core.database.deps import DbSession
from app.modules.accounts.facebook_oauth import FacebookOAuthService
from app.modules.accounts.schemas import (
    AccountCreate,
    AccountRead,
    AccountUpdate,
    ConnectionCheckResponse,
    FacebookOAuthAuthorizeResponse,
    FacebookOAuthConnectRequest,
    FacebookOAuthPageRead,
)
from app.modules.accounts.service import AccountService
from app.modules.auth.dependencies import CurrentTenant, TenantAdmin

router = APIRouter(prefix="/accounts", tags=["accounts"])


@router.post("/facebook/oauth/authorize", response_model=FacebookOAuthAuthorizeResponse)
async def facebook_oauth_authorize(
    ctx: TenantAdmin, db: DbSession
) -> FacebookOAuthAuthorizeResponse:
    authorization_url = await FacebookOAuthService(db).create_authorization_url(ctx)
    return FacebookOAuthAuthorizeResponse(authorization_url=authorization_url)


@router.get("/facebook/oauth/callback", include_in_schema=False)
async def facebook_oauth_callback(
    db: DbSession,
    state: str | None = Query(default=None, max_length=512),
    code: str | None = Query(default=None, max_length=4096),
    error: str | None = Query(default=None, max_length=128),
) -> RedirectResponse:
    destination = await FacebookOAuthService(db).callback_redirect(
        state=state, code=code, error=error
    )
    return RedirectResponse(destination, status_code=status.HTTP_302_FOUND)


@router.get(
    "/facebook/oauth/sessions/{session_id}/pages",
    response_model=list[FacebookOAuthPageRead],
)
async def facebook_oauth_pages(
    session_id: uuid.UUID, ctx: TenantAdmin, db: DbSession
) -> list[FacebookOAuthPageRead]:
    pages = await FacebookOAuthService(db).list_pages(ctx, session_id)
    return [FacebookOAuthPageRead(**page) for page in pages]


@router.post(
    "/facebook/oauth/sessions/{session_id}/connect",
    response_model=AccountRead,
    status_code=status.HTTP_201_CREATED,
)
async def facebook_oauth_connect_page(
    session_id: uuid.UUID,
    data: FacebookOAuthConnectRequest,
    ctx: TenantAdmin,
    db: DbSession,
) -> AccountRead:
    account = await FacebookOAuthService(db).connect_page(ctx, session_id, data.page_id)
    return AccountRead.model_validate(account)


@router.get("", response_model=list[AccountRead])
async def list_accounts(ctx: CurrentTenant, db: DbSession) -> list[AccountRead]:
    accounts = await AccountService(db).list(ctx)
    return [AccountRead.model_validate(account) for account in accounts]


@router.post("", response_model=AccountRead, status_code=201)
async def create_account(data: AccountCreate, ctx: CurrentTenant, db: DbSession) -> AccountRead:
    account = await AccountService(db).create(ctx, data)
    return AccountRead.model_validate(account)


@router.get("/{account_id}", response_model=AccountRead)
async def get_account(account_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> AccountRead:
    account = await AccountService(db).get(ctx, account_id)
    return AccountRead.model_validate(account)


@router.patch("/{account_id}", response_model=AccountRead)
async def update_account(
    account_id: uuid.UUID, data: AccountUpdate, ctx: CurrentTenant, db: DbSession
) -> AccountRead:
    account = await AccountService(db).update(ctx, account_id, data)
    return AccountRead.model_validate(account)


@router.post("/{account_id}/disconnect", response_model=AccountRead)
async def disconnect_account(
    account_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> AccountRead:
    account = await AccountService(db).disconnect(ctx, account_id)
    return AccountRead.model_validate(account)


@router.post("/{account_id}/check", response_model=ConnectionCheckResponse)
async def check_account(
    account_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> ConnectionCheckResponse:
    status_value, message, checked_at = await AccountService(db).check_connection(ctx, account_id)
    return ConnectionCheckResponse(status=status_value, message=message, checked_at=checked_at)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(account_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> Response:
    await AccountService(db).delete(ctx, account_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
