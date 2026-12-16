from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant
from app.modules.groups.domain import GroupStatus
from app.modules.groups.schemas import GroupCreate, GroupPage, GroupRead, GroupUpdate
from app.modules.groups.service import GroupService

router = APIRouter(prefix="/groups", tags=["groups"])


@router.get("", response_model=GroupPage)
async def list_groups(
    ctx: CurrentTenant,
    db: DbSession,
    q: str | None = None,
    group_status: Annotated[GroupStatus | None, Query(alias="status")] = None,
    category: str | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> GroupPage:
    return await GroupService(db).list(
        ctx,
        query=q,
        status=group_status,
        category=category,
        page=page,
        page_size=page_size,
    )


@router.get("/categories", response_model=list[str])
async def list_categories(ctx: CurrentTenant, db: DbSession) -> list[str]:
    return await GroupService(db).groups.categories(ctx.tenant_id)


@router.post("", response_model=GroupRead, status_code=201)
async def create_group(data: GroupCreate, ctx: CurrentTenant, db: DbSession) -> GroupRead:
    group = await GroupService(db).create(ctx, data)
    return GroupRead.model_validate(group)


@router.get("/{group_id}", response_model=GroupRead)
async def get_group(group_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> GroupRead:
    group = await GroupService(db).get(ctx, group_id)
    return GroupRead.model_validate(group)


@router.patch("/{group_id}", response_model=GroupRead)
async def update_group(
    group_id: uuid.UUID, data: GroupUpdate, ctx: CurrentTenant, db: DbSession
) -> GroupRead:
    group = await GroupService(db).update(ctx, group_id, data)
    return GroupRead.model_validate(group)


@router.post("/{group_id}/activate", response_model=GroupRead)
async def activate_group(group_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> GroupRead:
    group = await GroupService(db).set_status(ctx, group_id, GroupStatus.ACTIVE)
    return GroupRead.model_validate(group)


@router.post("/{group_id}/deactivate", response_model=GroupRead)
async def deactivate_group(group_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> GroupRead:
    group = await GroupService(db).set_status(ctx, group_id, GroupStatus.INACTIVE)
    return GroupRead.model_validate(group)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(group_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> Response:
    await GroupService(db).delete(ctx, group_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
