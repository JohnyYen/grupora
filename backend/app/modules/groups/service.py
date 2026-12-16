from __future__ import annotations

import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.errors import ConflictError, NotFoundError
from app.modules.groups.domain import (
    GroupStatus,
    extract_external_id,
    normalize_facebook_url,
    validate_target_url,
)
from app.modules.groups.models import FacebookGroup
from app.modules.groups.repository import GroupRepository
from app.modules.groups.schemas import GroupCreate, GroupPage, GroupRead, GroupUpdate
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext


class GroupService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.groups = GroupRepository(db)

    async def list(
        self,
        ctx: TenantContext,
        *,
        query: str | None = None,
        status: GroupStatus | None = None,
        category: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> GroupPage:
        items, total = await self.groups.list(
            ctx.tenant_id,
            query=query,
            status=status,
            category=category,
            page=page,
            page_size=page_size,
        )
        return GroupPage(
            items=[GroupRead.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=self.groups.pages(total, page_size),
        )

    async def get(self, ctx: TenantContext, group_id: uuid.UUID) -> FacebookGroup:
        group = await self.groups.get(ctx.tenant_id, group_id)
        if group is None:
            raise NotFoundError("Group not found")
        return group

    async def _check_unique(
        self,
        ctx: TenantContext,
        normalized_url: str,
        *,
        exclude_id: uuid.UUID | None = None,
    ) -> None:
        existing = await self.groups.get_by_normalized_url(ctx.tenant_id, normalized_url)
        if existing is not None and existing.id != exclude_id:
            raise ConflictError("A group with the same URL already exists")

    async def create(self, ctx: TenantContext, data: GroupCreate) -> FacebookGroup:
        normalized = normalize_facebook_url(data.url)
        validate_target_url(normalized, data.target_kind)
        await self._check_unique(ctx, normalized)
        group = FacebookGroup(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            name=data.name.strip(),
            url=normalized,
            normalized_url=normalized,
            description=data.description,
            notes=data.notes,
            categories=[tag.strip() for tag in data.categories if tag.strip()],
            target_kind=data.target_kind,
            external_id=extract_external_id(normalized, data.target_kind),
        )
        await self.groups.add(group)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="group",
            entity_id=group.id,
            action="group.created",
            metadata={"name": group.name, "url": group.normalized_url},
        )
        await self.db.commit()
        await self.db.refresh(group)
        return group

    async def update(
        self, ctx: TenantContext, group_id: uuid.UUID, data: GroupUpdate
    ) -> FacebookGroup:
        group = await self.get(ctx, group_id)
        kind = data.target_kind or group.target_kind

        if data.url is not None:
            normalized = normalize_facebook_url(data.url)
            validate_target_url(normalized, kind)
            await self._check_unique(ctx, normalized, exclude_id=group.id)
            group.url = normalized
            group.normalized_url = normalized
            group.external_id = extract_external_id(normalized, kind)
        elif data.target_kind is not None:
            validate_target_url(group.normalized_url, kind)
            group.external_id = extract_external_id(group.normalized_url, kind)

        if data.name is not None:
            group.name = data.name.strip()
        if data.description is not None:
            group.description = data.description
        if data.notes is not None:
            group.notes = data.notes
        if data.categories is not None:
            group.categories = [tag.strip() for tag in data.categories if tag.strip()]
        if data.status is not None:
            group.status = data.status
        if data.target_kind is not None:
            group.target_kind = kind

        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="group",
            entity_id=group.id,
            action="group.updated",
            metadata={"name": group.name},
        )
        await self.db.commit()
        await self.db.refresh(group)
        return group

    async def set_status(
        self, ctx: TenantContext, group_id: uuid.UUID, status: GroupStatus
    ) -> FacebookGroup:
        group = await self.get(ctx, group_id)
        group.status = status
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="group",
            entity_id=group.id,
            action=f"group.{status.value.lower()}",
            metadata={"name": group.name},
        )
        await self.db.commit()
        await self.db.refresh(group)
        return group

    async def delete(self, ctx: TenantContext, group_id: uuid.UUID) -> None:
        group = await self.get(ctx, group_id)
        try:
            await self.groups.delete(group)
            record_activity(
                self.db,
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                entity_type="group",
                entity_id=group.id,
                action="group.deleted",
                metadata={"name": group.name},
            )
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            raise ConflictError(
                "This group has campaign history and cannot be deleted; deactivate it instead"
            ) from exc
