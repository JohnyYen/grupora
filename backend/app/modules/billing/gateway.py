"""Billing gateway abstraction.

Stripe is the default provider; MercadoPago can be added later as another
implementation without touching the subscription domain.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.core.config.settings import settings
from app.core.exceptions.errors import AppError
from app.modules.billing.models import Plan


class BillingError(AppError):
    code = "billing_error"
    status_code = 400


class BillingSignatureError(BillingError):
    code = "invalid_webhook_signature"


class BillingConfigurationError(BillingError):
    code = "billing_not_configured"
    status_code = 503


@dataclass(frozen=True)
class CheckoutSession:
    provider: str
    session_id: str
    url: str


def _parse_signature(header: str) -> tuple[int | None, list[str]]:
    timestamp: int | None = None
    signatures: list[str] = []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            try:
                timestamp = int(value)
            except ValueError:
                timestamp = None
        elif key in {"v1", "sig"} and value:
            signatures.append(value)
    return timestamp, signatures


def verify_signed_payload(
    payload: bytes,
    header: str | None,
    *,
    secret: str,
    tolerance_seconds: int,
) -> None:
    """Verify a Stripe-style `t=<unix>,v1=<hex hmac>` signature."""
    if not header:
        raise BillingSignatureError("Missing webhook signature header")
    timestamp, signatures = _parse_signature(header)
    if timestamp is None or not signatures:
        raise BillingSignatureError("Malformed webhook signature header")
    if tolerance_seconds and abs(time.time() - timestamp) > tolerance_seconds:
        raise BillingSignatureError("Webhook signature timestamp is outside the tolerance")
    signed = f"{timestamp}.".encode() + payload
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, candidate) for candidate in signatures):
        raise BillingSignatureError("Invalid webhook signature")


def sign_payload(payload: bytes, secret: str, timestamp: int | None = None) -> str:
    """Helper used by the mock provider and by tests to produce a valid header."""
    timestamp = timestamp if timestamp is not None else int(time.time())
    signed = f"{timestamp}.".encode() + payload
    digest = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return f"t={timestamp},v1={digest}"


def _header(headers: Mapping[str, str], name: str) -> str | None:
    lowered = {key.lower(): value for key, value in headers.items()}
    return lowered.get(name)


class BillingGateway(ABC):
    name: str

    @abstractmethod
    def verify_webhook(self, payload: bytes, headers: Mapping[str, str]) -> dict[str, Any]:
        """Verify authenticity and return the parsed event."""

    @abstractmethod
    async def create_checkout_session(
        self,
        *,
        tenant_id: uuid.UUID,
        plan: Plan,
        customer_email: str,
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession: ...

    @abstractmethod
    async def create_portal_session(
        self, *, customer_id: str | None, return_url: str
    ) -> str: ...

    async def cancel_subscription(self, provider_subscription_id: str) -> None:
        return None


class MockBillingGateway(BillingGateway):
    """Fully local provider for development and tests. No network, no keys."""

    name = "mock"

    def verify_webhook(self, payload: bytes, headers: Mapping[str, str]) -> dict[str, Any]:
        header = _header(headers, "x-billing-signature") or _header(headers, "stripe-signature")
        verify_signed_payload(
            payload,
            header,
            secret=settings.billing_webhook_secret,
            tolerance_seconds=settings.billing_webhook_tolerance_seconds,
        )
        return json.loads(payload)

    async def create_checkout_session(
        self,
        *,
        tenant_id: uuid.UUID,
        plan: Plan,
        customer_email: str,
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession:
        session_id = f"cs_mock_{uuid.uuid4().hex}"
        separator = "&" if "?" in success_url else "?"
        url = f"{success_url}{separator}mock_checkout=1&session_id={session_id}&plan={plan.code}"
        return CheckoutSession(provider=self.name, session_id=session_id, url=url)

    async def create_portal_session(
        self, *, customer_id: str | None, return_url: str
    ) -> str:
        return return_url


class StripeBillingGateway(BillingGateway):
    """Stripe provider using its REST API and webhook signature scheme."""

    name = "stripe"

    def verify_webhook(self, payload: bytes, headers: Mapping[str, str]) -> dict[str, Any]:
        verify_signed_payload(
            payload,
            _header(headers, "stripe-signature"),
            secret=settings.billing_webhook_secret,
            tolerance_seconds=settings.billing_webhook_tolerance_seconds,
        )
        return json.loads(payload)

    def _require_key(self) -> str:
        if not settings.stripe_secret_key:
            raise BillingConfigurationError(
                "Stripe is selected but GRUPORA_STRIPE_SECRET_KEY is not configured"
            )
        return settings.stripe_secret_key

    async def _post(self, path: str, data: dict[str, Any]) -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                f"{settings.stripe_api_url}{path}",
                data=data,
                auth=(self._require_key(), ""),
            )
        if response.status_code >= 400:
            raise BillingError(f"Stripe rejected the request: {response.status_code}")
        return response.json()

    async def create_checkout_session(
        self,
        *,
        tenant_id: uuid.UUID,
        plan: Plan,
        customer_email: str,
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession:
        price_id = str((plan.provider_price_ids or {}).get("stripe") or "")
        if not price_id:
            raise BillingConfigurationError(f"Plan {plan.code} has no Stripe price id")
        payload = await self._post(
            "/checkout/sessions",
            {
                "mode": "subscription",
                "line_items[0][price]": price_id,
                "line_items[0][quantity]": 1,
                "success_url": success_url,
                "cancel_url": cancel_url,
                "customer_email": customer_email,
                "client_reference_id": str(tenant_id),
                "metadata[tenant_id]": str(tenant_id),
                "metadata[plan_code]": plan.code,
                "subscription_data[metadata][tenant_id]": str(tenant_id),
                "subscription_data[metadata][plan_code]": plan.code,
            },
        )
        return CheckoutSession(provider=self.name, session_id=str(payload["id"]), url=payload["url"])

    async def create_portal_session(
        self, *, customer_id: str | None, return_url: str
    ) -> str:
        if not customer_id:
            raise BillingError("This tenant has no Stripe customer yet")
        payload = await self._post(
            "/billing_portal/sessions", {"customer": customer_id, "return_url": return_url}
        )
        return str(payload["url"])

    async def cancel_subscription(self, provider_subscription_id: str) -> None:
        await self._post(
            f"/subscriptions/{provider_subscription_id}", {"cancel_at_period_end": "true"}
        )


def stripe_timestamp_to_datetime(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    try:
        return datetime.fromtimestamp(int(value), tz=UTC)
    except (TypeError, ValueError):
        return None


def provisional_period_end(days: int = 30) -> datetime:
    return datetime.now(UTC) + timedelta(days=days)
