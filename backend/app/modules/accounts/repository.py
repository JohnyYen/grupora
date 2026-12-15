from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.models import FacebookAccount


class AccountRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list_by_user(self, user_id: uuid.UUID) -> list[FacebookAccount]:
        result = await self.db.scalars(
            select(FacebookAccount)
            .where(FacebookAccount.user_id == user_id)
            .order_by(FacebookAccount.created_at.desc())
        )
        return list(result)

    async def get(self, user_id: uuid.UUID, account_id: uuid.UUID) -> FacebookAccount | None:
        return await self.db.scalar(
            select(FacebookAccount).where(
                FacebookAccount.id == account_id, FacebookAccount.user_id == user_id
            )
        )

    async def add(self, account: FacebookAccount) -> FacebookAccount:
        self.db.add(account)
        await self.db.flush()
        return account

    async def delete(self, account: FacebookAccount) -> None:
        await self.db.delete(account)
