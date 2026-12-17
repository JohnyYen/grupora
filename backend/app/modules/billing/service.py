from __future__ import annotations

import uuid
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import NotFoundError
from app.modules.billing.gateway import BillingError, CheckoutSession
from app.modules.billing.models import BillingEvent, Plan, Subscription, SubscriptionStatus
from app.modules.billing.registry import get_billing_gateway
from app.modules.tenancy.context import TenantContext

DEFAULT_PLANS: list[dict[str, Any]] = [
    {
        "code": "self_hosted",
        "name": "Self-hosted",
        "description": "Free plan for installations that run on your own server.",
        "price_cents": 0,
        "currency": "usd",
        "interval": "month",
        "features": ["Unlimited local use", "Bring your own database"],
        "sort_order": 0,
    },
    {
        "code": "starter",
        "name": "Starter",
        "description": "For a single community manager.",
        "price_cents": 1900,
        "currency": "usd",
        "interval": "month",
        "features": ["1 workspace", "50 destinations", "Email support"],
        "sort_order": 10,
    },
    {
        "code": "pro",
        "name": "Pro",
        "description": "For small teams publishing every day.",
        "price_cents": 4900,
        "currency": "usd",
        "interval": "month",
        "features": ["Team members", "Unlimited destinations", "Priority support"],
        "sort_order": 20,
    },
    {
        "code": "scale",
        "name": "Scale",
        "description": "For agencies managing several brands.",
        "price_cents": 9900,
        "currency": "usd",
        "interval": "month",
        "features": ["Multiple workspaces", "Audit export", "Dedicated support"],
        "sort_order": 30,
    },
]


def utcnow() -> datetime:
    return datetime.now(UTC)


async def ensure_default_plans(db: AsyncSession) -> None:
    for item in DEFAULT_PLANS:
        existing = await db.scalar(select(Plan.id).where(Plan.code == item["code"]))
        if existing is None:
            db.add(Plan(**item))
    await db.flush()


_STATUS_MAP = {
    "active": SubscriptionStatus.ACTIVE,
    "trialing": SubscriptionStatus.TRIALING,
    "past_due": SubscriptionStatus.PAST_DUE,
    "canceled": SubscriptionStatus.CANCELED,
    "incomplete": SubscriptionStatus.INCOMPLETE,
    "incomplete_expired": SubscriptionStatus.CANCELED,
    "unpaid": SubscriptionStatus.PAST_DUE,
    "paused": SubscriptionStatus.PAUSED,
}


def _epoch(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    try:
        return datetime.fromtimestamp(int(value), tz=UTC)
    except (TypeError, ValueError):
        return None


class BillingService:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ------------------------------------------------------------------ setup

    async def plans(self) -> list[Plan]:
        rows = await self.db.scalars(
            select(Plan).where(Plan.is_active.is_(True)).order_by(Plan.sort_order.asc())
        )
        return list(rows)

    async def plan_by_code(self, code: str) -> Plan | None:
        return await self.db.scalar(select(Plan).where(Plan.code == code))

    async def subscription(self, tenant_id: uuid.UUID) -> tuple[Subscription, Plan] | None:
        row = (
            await self.db.execute(
                select(Subscription, Plan)
                .join(Plan, Subscription.plan_id == Plan.id)
                .where(Subscription.tenant_id == tenant_id)
            )
        ).first()
        return (row[0], row[1]) if row else None

    async def ensure_self_hosted(self, tenant_id: uuid.UUID) -> Subscription:
        existing = await self.subscription(tenant_id)
        if existing:
            return existing[0]
        await ensure_default_plans(self.db)
        plan = await self.plan_by_code("self_hosted")
        assert plan is not None
        subscription = Subscription(
            tenant_id=tenant_id,
            plan_id=plan.id,
            status=SubscriptionStatus.ACTIVE,
            provider="self_hosted",
            current_period_start=utcnow(),
        )
        self.db.add(subscription)
        await self.db.flush()
        return subscription

    async def ensure_trial(
        self, tenant_id: uuid.UUID, plan_code: str | None = None
    ) -> Subscription:
        existing = await self.subscription(tenant_id)
        if existing:
            return existing[0]
        await ensure_default_plans(self.db)
        plan = await self.plan_by_code(plan_code or settings.default_plan_code)
        if plan is None:
            plan = await self.plan_by_code("starter")
        assert plan is not None
        trial_end = utcnow() + timedelta(days=settings.trial_days)
        subscription = Subscription(
            tenant_id=tenant_id,
            plan_id=plan.id,
            status=SubscriptionStatus.TRIALING,
            provider=settings.billing_provider,
            trial_end=trial_end,
            current_period_start=utcnow(),
            current_period_end=trial_end,
        )
        self.db.add(subscription)
        await self.db.flush()
        return subscription

    async def ensure_for_mode(self, tenant_id: uuid.UUID) -> Subscription:
        if settings.is_saas:
            return await self.ensure_trial(tenant_id)
        return await self.ensure_self_hosted(tenant_id)

    # -------------------------------------------------------------- commands

    async def _current(self, tenant_id: uuid.UUID) -> tuple[Subscription, Plan]:
        row = await self.subscription(tenant_id)
        if row is None:
            raise NotFoundError("This workspace has no subscription")
        return row

    async def start_checkout(self, ctx: TenantContext, plan_code: str) -> CheckoutSession:
        if not settings.is_saas:
            raise BillingError("Billing is disabled in self-hosted mode")
        plan = await self.plan_by_code(plan_code)
        if plan is None or not plan.is_active:
            raise NotFoundError("Plan not found")
        await self._current(ctx.tenant_id)
        gateway = get_billing_gateway()
        return await gateway.create_checkout_session(
            tenant_id=ctx.tenant_id,
            plan=plan,
            customer_email=ctx.user.email,
            success_url=settings.billing_success_url,
            cancel_url=settings.billing_cancel_url,
        )

    async def portal_url(self, ctx: TenantContext) -> str:
        subscription, _plan = await self._current(ctx.tenant_id)
        gateway = get_billing_gateway()
        return await gateway.create_portal_session(
            customer_id=subscription.provider_customer_id,
            return_url=settings.billing_portal_return_url,
        )

    async def cancel(self, ctx: TenantContext) -> tuple[Subscription, Plan]:
        subscription, plan = await self._current(ctx.tenant_id)
        if plan.code == "self_hosted":
            raise BillingError("The self-hosted plan cannot be cancelled")
        subscription.cancel_at_period_end = True
        if subscription.provider_subscription_id and subscription.provider == "stripe":
            await get_billing_gateway("stripe").cancel_subscription(
                subscription.provider_subscription_id
            )
        await self.db.commit()
        await self.db.refresh(subscription)
        return subscription, plan

    # --------------------------------------------------------------- webhook

    async def handle_webhook(
        self, provider: str, payload: bytes, headers: Mapping[str, str]
    ) -> dict[str, Any]:
        gateway = get_billing_gateway(provider)
        event = gateway.verify_webhook(payload, headers)
        external_id = str(event.get("id") or "")
        if not external_id:
            raise BillingError("Webhook event has no id")
        existing = await self.db.scalar(
            select(BillingEvent.id).where(
                BillingEvent.provider == provider, BillingEvent.external_id == external_id
            )
        )
        if existing is not None:
            return {"received": True, "duplicate": True, "event_id": external_id}

        record = BillingEvent(
            provider=provider,
            external_id=external_id,
            event_type=str(event.get("type") or "unknown"),
            payload=event,
        )
        self.db.add(record)
        try:
            await self.db.flush()
        except IntegrityError:
            # A concurrent delivery of the same event won the unique constraint.
            await self.db.rollback()
            return {"received": True, "duplicate": True, "event_id": external_id}
        try:
            await self._dispatch(event)
        except Exception:
            await self.db.rollback()
            raise
        record.processed_at = utcnow()
        await self.db.commit()
        return {
            "received": True,
            "duplicate": False,
            "event_id": external_id,
            "type": record.event_type,
        }

    async def _dispatch(self, event: dict[str, Any]) -> None:
        event_type = str(event.get("type") or "")
        data = (event.get("data") or {}).get("object") or {}
        match event_type:
            case "checkout.session.completed":
                await self._checkout_completed(data)
            case "customer.subscription.created" | "customer.subscription.updated":
                await self._subscription_changed(data)
            case "customer.subscription.deleted":
                await self._subscription_deleted(data)
            case "invoice.payment_failed":
                await self._payment_failed(data)
            case _:
                return

    async def _subscription_from_event(self, data: dict[str, Any]) -> Subscription | None:
        provider_subscription_id = data.get("subscription") or data.get("id")
        if provider_subscription_id:
            found = await self.db.scalar(
                select(Subscription).where(
                    Subscription.provider_subscription_id == str(provider_subscription_id)
                )
            )
            if found is not None:
                return found
        metadata = data.get("metadata") or {}
        tenant_id = metadata.get("tenant_id")
        if tenant_id:
            try:
                row = await self.subscription(uuid.UUID(str(tenant_id)))
            except ValueError:
                return None
            if row is not None:
                return row[0]
        return None

    async def _apply_plan(self, subscription: Subscription, data: dict[str, Any]) -> None:
        metadata = data.get("metadata") or {}
        plan_code = metadata.get("plan_code")
        plan = await self.plan_by_code(plan_code) if plan_code else None
        if plan is None:
            items = ((data.get("items") or {}).get("data")) or []
            price_id = str(((items[0] if items else {}).get("price") or {}).get("id") or "")
            if price_id:
                for candidate in await self.plans():
                    if str((candidate.provider_price_ids or {}).get("stripe")) == price_id:
                        plan = candidate
                        break
        if plan is not None:
            subscription.plan_id = plan.id

    async def _checkout_completed(self, data: dict[str, Any]) -> None:
        subscription = await self._subscription_from_event(data)
        if subscription is None:
            return
        subscription.provider_customer_id = data.get("customer") or (
            subscription.provider_customer_id
        )
        subscription.provider_subscription_id = data.get("subscription") or (
            subscription.provider_subscription_id
        )
        await self._apply_plan(subscription, data)
        subscription.status = SubscriptionStatus.ACTIVE
        subscription.trial_end = None
        subscription.cancel_at_period_end = False
        subscription.current_period_start = utcnow()
        subscription.current_period_end = _epoch(data.get("current_period_end")) or (
            utcnow() + timedelta(days=30)
        )

    async def _subscription_changed(self, data: dict[str, Any]) -> None:
        subscription = await self._subscription_from_event(data)
        if subscription is None:
            return
        subscription.provider_subscription_id = (
            str(data.get("id") or subscription.provider_subscription_id or "") or None
        )
        subscription.provider_customer_id = data.get("customer") or (
            subscription.provider_customer_id
        )
        status = _STATUS_MAP.get(str(data.get("status") or "").lower())
        if status is not None:
            subscription.status = status
        subscription.current_period_start = (
            _epoch(data.get("current_period_start")) or subscription.current_period_start
        )
        subscription.current_period_end = (
            _epoch(data.get("current_period_end")) or subscription.current_period_end
        )
        subscription.trial_end = _epoch(data.get("trial_end")) or subscription.trial_end
        subscription.cancel_at_period_end = bool(
            data.get("cancel_at_period_end", subscription.cancel_at_period_end)
        )
        await self._apply_plan(subscription, data)

    async def _subscription_deleted(self, data: dict[str, Any]) -> None:
        subscription = await self._subscription_from_event(data)
        if subscription is None:
            return
        subscription.status = SubscriptionStatus.CANCELED
        subscription.canceled_at = utcnow()
        subscription.cancel_at_period_end = False

    async def _payment_failed(self, data: dict[str, Any]) -> None:
        subscription = await self._subscription_from_event(data)
        if subscription is not None:
            subscription.status = SubscriptionStatus.PAST_DUE
