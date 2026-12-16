from __future__ import annotations

from fastapi import APIRouter

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant
from app.modules.overview.schemas import OverviewResponse
from app.modules.overview.service import build_overview

router = APIRouter(prefix="/overview", tags=["overview"])


@router.get("", response_model=OverviewResponse)
async def overview(ctx: CurrentTenant, db: DbSession) -> OverviewResponse:
    return await build_overview(db, ctx.tenant_id)
