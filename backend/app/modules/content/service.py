from __future__ import annotations

import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import ConflictError, NotFoundError, ValidationError
from app.infrastructure.storage.media import MediaStorage
from app.modules.content.models import MediaAsset, Post, PostStatus
from app.modules.content.repository import PostRepository
from app.modules.content.schemas import PostCreate, PostPage, PostUpdate
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext

MAX_MEDIA_PER_POST = 10


class PostService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.posts = PostRepository(db)
        self.storage = MediaStorage(settings.media_root)

    async def list(
        self,
        ctx: TenantContext,
        *,
        query: str | None = None,
        status: PostStatus | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> PostPage:
        items, total = await self.posts.list(
            ctx.tenant_id, query=query, status=status, page=page, page_size=page_size
        )
        return PostPage(
            items=items,  # type: ignore[arg-type]
            total=total,
            page=page,
            page_size=page_size,
            pages=self.posts.pages(total, page_size),
        )

    async def get(self, ctx: TenantContext, post_id: uuid.UUID) -> Post:
        post = await self.posts.get(ctx.tenant_id, post_id)
        if post is None:
            raise NotFoundError("Post not found")
        return post

    async def create(self, ctx: TenantContext, data: PostCreate) -> Post:
        post = Post(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            title=data.title.strip(),
            content=data.content,
        )
        await self.posts.add(post)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="post",
            entity_id=post.id,
            action="post.created",
            metadata={"title": post.title},
        )
        await self.db.commit()
        return await self.get(ctx, post.id)

    async def update(self, ctx: TenantContext, post_id: uuid.UUID, data: PostUpdate) -> Post:
        post = await self.get(ctx, post_id)
        if data.title is not None:
            post.title = data.title.strip()
        if data.content is not None:
            post.content = data.content
        if data.status is not None:
            post.status = data.status
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="post",
            entity_id=post.id,
            action="post.updated",
            metadata={"title": post.title},
        )
        await self.db.commit()
        return await self.get(ctx, post.id)

    async def duplicate(self, ctx: TenantContext, post_id: uuid.UUID) -> Post:
        source = await self.get(ctx, post_id)
        copy = Post(
            id=uuid.uuid4(),
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            title=f"{source.title} (copy)"[:255],
            content=source.content,
            content_type=source.content_type,
            status=PostStatus.DRAFT,
        )
        for asset in source.media:
            new_path = self.storage.copy(asset.file_path, str(copy.id))
            copy.media.append(
                MediaAsset(
                    file_name=asset.file_name,
                    file_path=new_path,
                    mime_type=asset.mime_type,
                    file_size=asset.file_size,
                    checksum=asset.checksum,
                )
            )
        copy.refresh_content_type()
        await self.posts.add(copy)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="post",
            entity_id=copy.id,
            action="post.duplicated",
            metadata={"source_id": str(source.id)},
        )
        await self.db.commit()
        return await self.get(ctx, copy.id)

    async def delete(self, ctx: TenantContext, post_id: uuid.UUID) -> None:
        post = await self.get(ctx, post_id)
        paths = [asset.file_path for asset in post.media]
        try:
            await self.posts.delete(post)
            record_activity(
                self.db,
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                entity_type="post",
                entity_id=post.id,
                action="post.deleted",
                metadata={"title": post.title},
            )
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            raise ConflictError(
                "This post is referenced by a campaign and cannot be deleted; archive it instead"
            ) from exc
        for path in paths:
            self.storage.delete(path)

    async def add_media(
        self,
        ctx: TenantContext,
        post_id: uuid.UUID,
        *,
        filename: str,
        data: bytes,
        declared_mime: str | None,
    ) -> MediaAsset:
        post = await self.get(ctx, post_id)
        if len(post.media) >= MAX_MEDIA_PER_POST:
            raise ValidationError(f"A post can have at most {MAX_MEDIA_PER_POST} images")
        if len(data) > settings.media_max_bytes:
            raise ValidationError(
                f"File exceeds the maximum size of {settings.media_max_bytes} bytes"
            )
        stored = self.storage.save(post.id, filename, data, declared_mime)
        asset = MediaAsset(
            file_name=stored.file_name,
            file_path=stored.relative_path,
            mime_type=stored.mime_type,
            file_size=stored.file_size,
            checksum=stored.checksum,
        )
        post.media.append(asset)
        post.refresh_content_type()
        await self.db.commit()
        await self.db.refresh(asset)
        return asset

    async def get_media_file(
        self, ctx: TenantContext, post_id: uuid.UUID, media_id: uuid.UUID
    ) -> tuple[MediaAsset, bytes]:
        await self.get(ctx, post_id)
        asset = await self.posts.get_media(post_id, media_id)
        if asset is None:
            raise NotFoundError("Media not found")
        data = self.storage.read(asset.file_path)
        if not self.storage.verify(asset.file_path, asset.checksum):
            raise ConflictError("Stored media is corrupted (checksum mismatch)")
        return asset, data

    async def delete_media(
        self, ctx: TenantContext, post_id: uuid.UUID, media_id: uuid.UUID
    ) -> None:
        post = await self.get(ctx, post_id)
        asset = await self.posts.get_media(post_id, media_id)
        if asset is None:
            raise NotFoundError("Media not found")
        path = asset.file_path
        post.media.remove(asset)
        post.refresh_content_type()
        await self.db.commit()
        self.storage.delete(path)
