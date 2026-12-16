from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.models import User
from app.modules.tenancy.models import Membership, Tenant


class TenancyRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def first_membership(self, user_id: uuid.UUID) -> Membership | None:
        return await self.db.scalar(
            select(Membership)
            .where(Membership.user_id == user_id)
            .order_by(Membership.created_at.asc())
            .limit(1)
        )

    async def membership(
        self, user_id: uuid.UUID, tenant_id: uuid.UUID
    ) -> Membership | None:
        return await self.db.scalar(
            select(Membership).where(
                Membership.user_id == user_id, Membership.tenant_id == tenant_id
            )
        )

    async def tenant(self, tenant_id: uuid.UUID) -> Tenant | None:
        return await self.db.get(Tenant, tenant_id)

    async def memberships_for_tenant(
        self, tenant_id: uuid.UUID
    ) -> list[tuple[Membership, User]]:
        rows = await self.db.execute(
            select(Membership, User)
            .join(User, Membership.user_id == User.id)
            .where(Membership.tenant_id == tenant_id)
            .order_by(Membership.created_at.asc())
        )
        return [(row[0], row[1]) for row in rows]

    async def count_members(self, tenant_id: uuid.UUID) -> int:
        from sqlalchemy import func

        return (
            await self.db.scalar(
                select(func.count()).select_from(Membership).where(
                    Membership.tenant_id == tenant_id
                )
            )
            or 0
        )

    async def slug_exists(self, slug: str) -> bool:
        return await self.db.scalar(select(Tenant.id).where(Tenant.slug == slug)) is not None

    async def add(self, entity):
        self.db.add(entity)
        await self.db.flush()
        return entity
