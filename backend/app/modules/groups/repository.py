from __future__ import annotations

import math
import uuid
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.groups.domain import GroupStatus
from app.modules.groups.models import FacebookGroup


class GroupRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    def _filters(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: GroupStatus | None = None,
        category: str | None = None,
    ) -> list[Any]:
        conditions: list[Any] = [FacebookGroup.tenant_id == tenant_id]
        if query:
            pattern = f"%{query.strip()}%"
            conditions.append(
                or_(FacebookGroup.name.ilike(pattern), FacebookGroup.url.ilike(pattern))
            )
        if status is not None:
            conditions.append(FacebookGroup.status == status)
        if category:
            conditions.append(FacebookGroup.categories.contains([category]))
        return conditions

    async def list(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: GroupStatus | None = None,
        category: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[FacebookGroup], int]:
        conditions = self._filters(tenant_id, query=query, status=status, category=category)
        total = (
            await self.db.scalar(select(func.count()).select_from(FacebookGroup).where(*conditions))
            or 0
        )
        result = await self.db.scalars(
            select(FacebookGroup)
            .where(*conditions)
            .order_by(FacebookGroup.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result), total

    async def categories(self, tenant_id: uuid.UUID) -> list[str]:
        rows = await self.db.scalars(
            select(FacebookGroup.categories).where(FacebookGroup.tenant_id == tenant_id)
        )
        tags = {tag for row in rows for tag in (row or [])}
        return sorted(tags)

    async def get(self, tenant_id: uuid.UUID, group_id: uuid.UUID) -> FacebookGroup | None:
        return await self.db.scalar(
            select(FacebookGroup).where(
                FacebookGroup.id == group_id, FacebookGroup.tenant_id == tenant_id
            )
        )

    async def get_by_normalized_url(
        self, tenant_id: uuid.UUID, normalized_url: str
    ) -> FacebookGroup | None:
        return await self.db.scalar(
            select(FacebookGroup).where(
                FacebookGroup.tenant_id == tenant_id,
                FacebookGroup.normalized_url == normalized_url,
            )
        )

    async def add(self, group: FacebookGroup) -> FacebookGroup:
        self.db.add(group)
        await self.db.flush()
        return group

    async def delete(self, group: FacebookGroup) -> None:
        await self.db.delete(group)

    @staticmethod
    def pages(total: int, page_size: int) -> int:
        return max(1, math.ceil(total / page_size)) if total else 0
