from __future__ import annotations

import math
import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.content.models import MediaAsset, Post, PostStatus


class PostRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: PostStatus | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Post], int]:
        conditions = [Post.tenant_id == tenant_id]
        if query:
            pattern = f"%{query.strip()}%"
            conditions.append(or_(Post.title.ilike(pattern), Post.content.ilike(pattern)))
        if status is not None:
            conditions.append(Post.status == status)
        total = await self.db.scalar(select(func.count()).select_from(Post).where(*conditions)) or 0
        result = await self.db.scalars(
            select(Post)
            .where(*conditions)
            .order_by(Post.updated_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.unique()), total

    async def get(self, tenant_id: uuid.UUID, post_id: uuid.UUID) -> Post | None:
        return await self.db.scalar(
            select(Post).where(Post.id == post_id, Post.tenant_id == tenant_id)
        )

    async def get_media(self, post_id: uuid.UUID, media_id: uuid.UUID) -> MediaAsset | None:
        return await self.db.scalar(
            select(MediaAsset).where(MediaAsset.id == media_id, MediaAsset.post_id == post_id)
        )

    async def add(self, post: Post) -> Post:
        self.db.add(post)
        await self.db.flush()
        return post

    async def delete(self, post: Post) -> None:
        await self.db.delete(post)

    @staticmethod
    def pages(total: int, page_size: int) -> int:
        return max(1, math.ceil(total / page_size)) if total else 0
