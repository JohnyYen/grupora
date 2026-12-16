from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.billing.models import SubscriptionStatus


class PlanRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    description: str
    price_cents: int
    currency: str
    interval: str
    features: list[str]
    sort_order: int


class SubscriptionRead(BaseModel):
    status: SubscriptionStatus
    provider: str
    plan: PlanRead | None
    current_period_start: datetime | None
    current_period_end: datetime | None
    trial_end: datetime | None
    cancel_at_period_end: bool
    canceled_at: datetime | None


class CheckoutRequest(BaseModel):
    plan_code: str = Field(min_length=1, max_length=64)


class CheckoutResponse(BaseModel):
    provider: str
    session_id: str
    url: str


class PortalResponse(BaseModel):
    url: str
