from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, select

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant
from app.modules.campaigns.domain import CampaignStatus, TargetStatus
from app.modules.campaigns.schemas import CampaignPage
from app.modules.campaigns.service import CampaignService
from app.modules.history.export import collect_target_rows, render_csv, render_json
from app.modules.history.models import ActivityLog
from app.modules.history.schemas import ActivityPage, ActivityRead

router = APIRouter(prefix="/history", tags=["history"])


@router.get("/activity", response_model=ActivityPage)
async def list_activity(
    ctx: CurrentTenant,
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ActivityPage:
    conditions = [ActivityLog.tenant_id == ctx.tenant_id]
    total = await db.scalar(select(func.count()).select_from(ActivityLog).where(*conditions)) or 0
    rows = await db.scalars(
        select(ActivityLog)
        .where(*conditions)
        .order_by(ActivityLog.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return ActivityPage(
        items=[ActivityRead.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=max(1, -(-total // page_size)) if total else 0,
    )


@router.get("/campaigns", response_model=CampaignPage)
async def list_campaign_history(
    ctx: CurrentTenant,
    db: DbSession,
    campaign_status: Annotated[CampaignStatus | None, Query(alias="status")] = None,
    scheduled_from: Annotated[datetime | None, Query(alias="from")] = None,
    scheduled_to: Annotated[datetime | None, Query(alias="to")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> CampaignPage:
    return await CampaignService(db).list(
        ctx,
        status=campaign_status,
        scheduled_from=scheduled_from,
        scheduled_to=scheduled_to,
        page=page,
        page_size=page_size,
    )


@router.get("/export")
async def export_history(
    ctx: CurrentTenant,
    db: DbSession,
    format: Literal["csv", "json"] = "csv",
    target_status: Annotated[TargetStatus | None, Query(alias="status")] = None,
    campaign_id: uuid.UUID | None = None,
    scheduled_from: Annotated[datetime | None, Query(alias="from")] = None,
    scheduled_to: Annotated[datetime | None, Query(alias="to")] = None,
) -> Response:
    rows = await collect_target_rows(
        db,
        ctx.tenant_id,
        status=target_status,
        campaign_id=campaign_id,
        scheduled_from=scheduled_from,
        scheduled_to=scheduled_to,
    )
    if format == "json":
        payload = render_json(rows)
        return Response(
            content=payload,
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="grupora-history.json"'},
        )
    payload = render_csv(rows)
    return Response(
        content=payload,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="grupora-history.csv"'},
    )
