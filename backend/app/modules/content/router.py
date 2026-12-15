from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, File, Query, Response, UploadFile, status
from fastapi.responses import Response as FileResponse

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentUser
from app.modules.content.models import PostStatus
from app.modules.content.schemas import MediaAssetRead, PostCreate, PostPage, PostRead, PostUpdate
from app.modules.content.service import PostService

router = APIRouter(prefix="/posts", tags=["content"])


@router.get("", response_model=PostPage)
async def list_posts(
    user: CurrentUser,
    db: DbSession,
    q: str | None = None,
    post_status: Annotated[PostStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PostPage:
    return await PostService(db).list(
        user.id, query=q, status=post_status, page=page, page_size=page_size
    )


@router.post("", response_model=PostRead, status_code=201)
async def create_post(data: PostCreate, user: CurrentUser, db: DbSession) -> PostRead:
    post = await PostService(db).create(user.id, data)
    return PostRead.model_validate(post)


@router.get("/{post_id}", response_model=PostRead)
async def get_post(post_id: uuid.UUID, user: CurrentUser, db: DbSession) -> PostRead:
    post = await PostService(db).get(user.id, post_id)
    return PostRead.model_validate(post)


@router.patch("/{post_id}", response_model=PostRead)
async def update_post(
    post_id: uuid.UUID, data: PostUpdate, user: CurrentUser, db: DbSession
) -> PostRead:
    post = await PostService(db).update(user.id, post_id, data)
    return PostRead.model_validate(post)


@router.post("/{post_id}/duplicate", response_model=PostRead, status_code=201)
async def duplicate_post(post_id: uuid.UUID, user: CurrentUser, db: DbSession) -> PostRead:
    post = await PostService(db).duplicate(user.id, post_id)
    return PostRead.model_validate(post)


@router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(post_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    await PostService(db).delete(user.id, post_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{post_id}/media", response_model=MediaAssetRead, status_code=201)
async def upload_media(
    post_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File()],
) -> MediaAssetRead:
    data = await file.read()
    asset = await PostService(db).add_media(
        user.id,
        post_id,
        filename=file.filename or "image",
        data=data,
        declared_mime=file.content_type,
    )
    return MediaAssetRead.model_validate(asset)


@router.get("/{post_id}/media/{media_id}/file")
async def download_media(
    post_id: uuid.UUID, media_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> FileResponse:
    asset, data = await PostService(db).get_media_file(user.id, post_id, media_id)
    return FileResponse(
        content=data,
        media_type=asset.mime_type,
        headers={"Content-Disposition": f'inline; filename="{asset.file_name}"'},
    )


@router.delete("/{post_id}/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    post_id: uuid.UUID, media_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> Response:
    await PostService(db).delete_media(user.id, post_id, media_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
