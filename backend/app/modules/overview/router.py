from __future__ import annotations

from fastapi import APIRouter

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentUser
from app.modules.overview.schemas import OverviewResponse
from app.modules.overview.service import build_overview

router = APIRouter(prefix="/overview", tags=["overview"])


@router.get("", response_model=OverviewResponse)
async def overview(user: CurrentUser, db: DbSession) -> OverviewResponse:
    return await build_overview(db, user.id)
