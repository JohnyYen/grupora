from __future__ import annotations

from pydantic import BaseModel


class CampaignOnboardingState(BaseModel):
    dismissed: bool


class CampaignOnboardingUpdate(BaseModel):
    dismissed: bool
