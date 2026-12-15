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
from app.modules.auth.dependencies import CurrentUser

router = APIRouter(prefix="/accounts", tags=["accounts"])


@router.get("", response_model=list[AccountRead])
async def list_accounts(user: CurrentUser, db: DbSession) -> list[AccountRead]:
    accounts = await AccountService(db).list(user.id)
    return [AccountRead.model_validate(account) for account in accounts]


@router.post("", response_model=AccountRead, status_code=201)
async def create_account(data: AccountCreate, user: CurrentUser, db: DbSession) -> AccountRead:
    account = await AccountService(db).create(user.id, data)
    return AccountRead.model_validate(account)


@router.get("/{account_id}", response_model=AccountRead)
async def get_account(account_id: uuid.UUID, user: CurrentUser, db: DbSession) -> AccountRead:
    account = await AccountService(db).get(user.id, account_id)
    return AccountRead.model_validate(account)


@router.patch("/{account_id}", response_model=AccountRead)
async def update_account(
    account_id: uuid.UUID, data: AccountUpdate, user: CurrentUser, db: DbSession
) -> AccountRead:
    account = await AccountService(db).update(user.id, account_id, data)
    return AccountRead.model_validate(account)


@router.post("/{account_id}/disconnect", response_model=AccountRead)
async def disconnect_account(
    account_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> AccountRead:
    account = await AccountService(db).disconnect(user.id, account_id)
    return AccountRead.model_validate(account)


@router.post("/{account_id}/check", response_model=ConnectionCheckResponse)
async def check_account(
    account_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> ConnectionCheckResponse:
    status_value, message, checked_at = await AccountService(db).check_connection(
        user.id, account_id
    )
    return ConnectionCheckResponse(status=status_value, message=message, checked_at=checked_at)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(account_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    await AccountService(db).delete(user.id, account_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
