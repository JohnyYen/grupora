from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import Response as FileResponse

from app.core.config.settings import settings
from app.core.database.deps import DbSession
from app.core.exceptions.errors import NotFoundError
from app.infrastructure.storage.media import MediaStorage
from app.modules.auth.dependencies import CurrentTenant
from app.modules.campaigns.domain import TargetStatus
from app.modules.campaigns.repository import CampaignRepository
from app.modules.campaigns.schemas import ManualPackage, TargetDetail, TargetRead, TargetResolve
from app.modules.campaigns.service import CampaignService
from app.modules.executions.models import ExecutionStatus
from app.modules.executions.repository import ExecutionRepository
from app.modules.executions.schemas import (
    ExecutionListPage,
    ExecutionRead,
    ExecutionSummary,
    TargetListPage,
)

router = APIRouter(prefix="/executions", tags=["executions"])


def _detail(target, campaign) -> TargetDetail:
    base = TargetRead.model_validate(target)
    return TargetDetail(
        **base.model_dump(),
        campaign_id=campaign.id,
        campaign_name=campaign.name,
        post_id=campaign.post_id,
        idempotency_key=target.idempotency_key,
    )


@router.get("/targets", response_model=TargetListPage)
async def list_targets(
    ctx: CurrentTenant,
    db: DbSession,
    target_status: Annotated[TargetStatus | None, Query(alias="status")] = None,
    campaign_id: uuid.UUID | None = None,
    group_id: uuid.UUID | None = None,
    scheduled_from: datetime | None = None,
    scheduled_to: datetime | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> TargetListPage:
    repo = ExecutionRepository(db)
    rows, total = await repo.list_targets(
        ctx.tenant_id,
        status=target_status,
        campaign_id=campaign_id,
        group_id=group_id,
        scheduled_from=scheduled_from,
        scheduled_to=scheduled_to,
        page=page,
        page_size=page_size,
    )
    return TargetListPage(
        items=[_detail(target, campaign) for target, campaign in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=repo.pages(total, page_size),
    )


@router.get("/attempts", response_model=ExecutionListPage)
async def list_attempts(
    ctx: CurrentTenant,
    db: DbSession,
    target_id: uuid.UUID | None = None,
    execution_status: Annotated[ExecutionStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ExecutionListPage:
    repo = ExecutionRepository(db)
    items, total = await repo.list_attempts(
        ctx.tenant_id, target_id=target_id, status=execution_status, page=page, page_size=page_size
    )
    return ExecutionListPage(
        items=[ExecutionRead.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        pages=repo.pages(total, page_size),
    )


@router.get("/summary", response_model=ExecutionSummary)
async def summary(ctx: CurrentTenant, db: DbSession) -> ExecutionSummary:
    counts = await CampaignRepository(db).counts_by_status(ctx.tenant_id)
    targets = {status.value: counts.get(status, 0) for status in TargetStatus}
    _, attempts_total = await ExecutionRepository(db).list_attempts(ctx.tenant_id, page_size=1)
    attempts = {"total": attempts_total}
    for status in ExecutionStatus:
        _, count = await ExecutionRepository(db).list_attempts(
            ctx.tenant_id, status=status, page_size=1
        )
        attempts[status.value] = count
    return ExecutionSummary(targets=targets, attempts=attempts)


@router.get("/targets/{target_id}", response_model=TargetDetail)
async def get_target(target_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> TargetDetail:
    return await CampaignService(db).target_detail(ctx, target_id)


@router.post("/targets/{target_id}/retry", response_model=TargetDetail)
async def retry_target(target_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> TargetDetail:
    return await CampaignService(db).retry_target(ctx, target_id)


@router.post("/targets/{target_id}/cancel", response_model=TargetDetail)
async def cancel_target(target_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> TargetDetail:
    return await CampaignService(db).cancel_target(ctx, target_id)


@router.post("/targets/{target_id}/resolve", response_model=TargetDetail)
async def resolve_target(
    target_id: uuid.UUID, data: TargetResolve, ctx: CurrentTenant, db: DbSession
) -> TargetDetail:
    return await CampaignService(db).resolve_target(ctx, target_id, data.outcome, data.note)


@router.get("/targets/{target_id}/package", response_model=ManualPackage)
async def manual_package(target_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> ManualPackage:
    return await CampaignService(db).manual_package(ctx, target_id)


@router.get("/targets/{target_id}/media/{index}")
async def snapshot_media(
    target_id: uuid.UUID, index: int, ctx: CurrentTenant, db: DbSession
) -> FileResponse:
    _target, campaign = await CampaignService(db).get_target(ctx, target_id)
    media = list((campaign.content_snapshot or {}).get("media") or [])
    if index < 0 or index >= len(media):
        raise NotFoundError("Media not found in the approved snapshot")
    item = media[index]
    storage = MediaStorage(settings.media_root)
    data = storage.read(item["path"])
    if not storage.verify(item["path"], item.get("checksum", "")):
        raise NotFoundError("Snapshot media is corrupted (checksum mismatch)")
    return FileResponse(
        content=data,
        media_type=item.get("mime_type", "application/octet-stream"),
        headers={"Content-Disposition": f'inline; filename="snapshot-{index}"'},
    )
