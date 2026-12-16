from __future__ import annotations

import uuid

from fastapi import APIRouter, Response, status

from app.core.database.deps import DbSession
from app.modules.accounts.schemas import (
    AccountCreate,
    AccountRead,
    AccountUpdate,
    ConnectionCheckResponse,
)
from app.modules.accounts.service import AccountService
from app.modules.auth.dependencies import CurrentTenant

router = APIRouter(prefix="/accounts", tags=["accounts"])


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
    status_value, message, checked_at = await AccountService(db).check_connection(
        ctx, account_id
    )
    return ConnectionCheckResponse(status=status_value, message=message, checked_at=checked_at)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(account_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> Response:
    await AccountService(db).delete(ctx, account_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
