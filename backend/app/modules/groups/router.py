from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentUser
from app.modules.groups.domain import GroupStatus
from app.modules.groups.schemas import GroupCreate, GroupPage, GroupRead, GroupUpdate
from app.modules.groups.service import GroupService

router = APIRouter(prefix="/groups", tags=["groups"])


@router.get("", response_model=GroupPage)
async def list_groups(
    user: CurrentUser,
    db: DbSession,
    q: str | None = None,
    group_status: Annotated[GroupStatus | None, Query(alias="status")] = None,
    category: str | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> GroupPage:
    return await GroupService(db).list(
        user.id,
        query=q,
        status=group_status,
        category=category,
        page=page,
        page_size=page_size,
    )


@router.get("/categories", response_model=list[str])
async def list_categories(user: CurrentUser, db: DbSession) -> list[str]:
    return await GroupService(db).groups.categories(user.id)


@router.post("", response_model=GroupRead, status_code=201)
async def create_group(data: GroupCreate, user: CurrentUser, db: DbSession) -> GroupRead:
    group = await GroupService(db).create(user.id, data)
    return GroupRead.model_validate(group)


@router.get("/{group_id}", response_model=GroupRead)
async def get_group(group_id: uuid.UUID, user: CurrentUser, db: DbSession) -> GroupRead:
    group = await GroupService(db).get(user.id, group_id)
    return GroupRead.model_validate(group)


@router.patch("/{group_id}", response_model=GroupRead)
async def update_group(
    group_id: uuid.UUID, data: GroupUpdate, user: CurrentUser, db: DbSession
) -> GroupRead:
    group = await GroupService(db).update(user.id, group_id, data)
    return GroupRead.model_validate(group)


@router.post("/{group_id}/activate", response_model=GroupRead)
async def activate_group(group_id: uuid.UUID, user: CurrentUser, db: DbSession) -> GroupRead:
    group = await GroupService(db).set_status(user.id, group_id, GroupStatus.ACTIVE)
    return GroupRead.model_validate(group)


@router.post("/{group_id}/deactivate", response_model=GroupRead)
async def deactivate_group(group_id: uuid.UUID, user: CurrentUser, db: DbSession) -> GroupRead:
    group = await GroupService(db).set_status(user.id, group_id, GroupStatus.INACTIVE)
    return GroupRead.model_validate(group)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(group_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    await GroupService(db).delete(user.id, group_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
