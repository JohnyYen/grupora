from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant, TenantAdmin
from app.modules.billing.models import Plan, Subscription
from app.modules.billing.schemas import (
    CheckoutRequest,
    CheckoutResponse,
    PlanRead,
    PortalResponse,
    SubscriptionRead,
)
from app.modules.billing.service import BillingService

router = APIRouter(prefix="/billing", tags=["billing"])


def _subscription_read(row: tuple[Subscription, Plan] | None) -> SubscriptionRead | None:
    if row is None:
        return None
    subscription, plan = row
    return SubscriptionRead(
        status=subscription.status,
        provider=subscription.provider,
        plan=PlanRead.model_validate(plan),
        current_period_start=subscription.current_period_start,
        current_period_end=subscription.current_period_end,
        trial_end=subscription.trial_end,
        cancel_at_period_end=subscription.cancel_at_period_end,
        canceled_at=subscription.canceled_at,
    )


@router.get("/plans", response_model=list[PlanRead])
async def list_plans(ctx: CurrentTenant, db: DbSession) -> list[PlanRead]:
    return [PlanRead.model_validate(plan) for plan in await BillingService(db).plans()]


@router.get("/subscription", response_model=SubscriptionRead | None)
async def current_subscription(ctx: CurrentTenant, db: DbSession) -> SubscriptionRead | None:
    return _subscription_read(await BillingService(db).subscription(ctx.tenant_id))


@router.post("/checkout", response_model=CheckoutResponse)
async def create_checkout(
    data: CheckoutRequest, ctx: TenantAdmin, db: DbSession
) -> CheckoutResponse:
    session = await BillingService(db).start_checkout(ctx, data.plan_code)
    return CheckoutResponse(
        provider=session.provider, session_id=session.session_id, url=session.url
    )


@router.post("/portal", response_model=PortalResponse)
async def create_portal(ctx: TenantAdmin, db: DbSession) -> PortalResponse:
    return PortalResponse(url=await BillingService(db).portal_url(ctx))


@router.post("/cancel", response_model=SubscriptionRead)
async def cancel_subscription(ctx: TenantAdmin, db: DbSession) -> SubscriptionRead:
    row = await BillingService(db).cancel(ctx)
    result = _subscription_read(row)
    assert result is not None
    return result


@router.post("/webhook/{provider}")
async def billing_webhook(provider: str, request: Request, db: DbSession) -> dict:
    payload = await request.body()
    return await BillingService(db).handle_webhook(provider, payload, dict(request.headers))
