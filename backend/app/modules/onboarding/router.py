from __future__ import annotations

from fastapi import APIRouter

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant
from app.modules.onboarding.schemas import CampaignOnboardingState, CampaignOnboardingUpdate
from app.modules.onboarding.service import OnboardingService

router = APIRouter(prefix="/onboarding", tags=["onboarding"])


@router.get("/campaigns", response_model=CampaignOnboardingState)
async def campaign_onboarding_state(
    ctx: CurrentTenant, db: DbSession
) -> CampaignOnboardingState:
    dismissed = await OnboardingService(db).campaign_state(ctx.tenant_id)
    return CampaignOnboardingState(dismissed=dismissed)


@router.put("/campaigns", response_model=CampaignOnboardingState)
async def set_campaign_onboarding_state(
    data: CampaignOnboardingUpdate, ctx: CurrentTenant, db: DbSession
) -> CampaignOnboardingState:
    dismissed = await OnboardingService(db).set_campaign_dismissed(
        ctx.tenant_id, ctx.user_id, data.dismissed
    )
    return CampaignOnboardingState(dismissed=dismissed)
