from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentUser
from app.modules.campaigns.domain import CampaignStatus
from app.modules.campaigns.schemas import (
    CalendarEntry,
    CalendarResponse,
    CampaignCreate,
    CampaignDetail,
    CampaignPage,
    CampaignReschedule,
    TargetRead,
)
from app.modules.campaigns.service import CampaignService

router = APIRouter(prefix="/campaigns", tags=["campaigns"])


@router.get("", response_model=CampaignPage)
async def list_campaigns(
    user: CurrentUser,
    db: DbSession,
    campaign_status: Annotated[CampaignStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> CampaignPage:
    return await CampaignService(db).list(
        user.id, status=campaign_status, page=page, page_size=page_size
    )


@router.get("/calendar", response_model=CalendarResponse)
async def calendar(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[datetime, Query(alias="from")],
    end: Annotated[datetime, Query(alias="to")],
) -> CalendarResponse:
    campaigns = await CampaignService(db).calendar(user.id, start, end)
    return CalendarResponse(
        **{"from": start},
        to=end,
        entries=[
            CalendarEntry(
                id=campaign.id,
                name=campaign.name,
                scheduled_at=campaign.scheduled_at,
                status=campaign.status,
                timezone=campaign.timezone,
                target_count=len(campaign.targets),
            )
            for campaign in campaigns
        ],
    )


@router.post("", response_model=CampaignDetail, status_code=201)
async def create_campaign(data: CampaignCreate, user: CurrentUser, db: DbSession) -> CampaignDetail:
    return await CampaignService(db).create(user.id, data)


@router.get("/{campaign_id}", response_model=CampaignDetail)
async def get_campaign(campaign_id: uuid.UUID, user: CurrentUser, db: DbSession) -> CampaignDetail:
    return await CampaignService(db).get_detail(user.id, campaign_id)


@router.get("/{campaign_id}/targets", response_model=list[TargetRead])
async def list_targets(
    campaign_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> list[TargetRead]:
    campaign = await CampaignService(db).get(user.id, campaign_id)
    return [TargetRead.model_validate(target) for target in campaign.targets]


@router.post("/{campaign_id}/cancel", response_model=CampaignDetail)
async def cancel_campaign(
    campaign_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> CampaignDetail:
    return await CampaignService(db).cancel(user.id, campaign_id)


@router.post("/{campaign_id}/reschedule", response_model=CampaignDetail)
async def reschedule_campaign(
    campaign_id: uuid.UUID, data: CampaignReschedule, user: CurrentUser, db: DbSession
) -> CampaignDetail:
    return await CampaignService(db).reschedule(user.id, campaign_id, data)
