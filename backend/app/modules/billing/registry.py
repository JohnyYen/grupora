from __future__ import annotations

from app.core.config.settings import settings
from app.modules.billing.gateway import (
    BillingGateway,
    MockBillingGateway,
    StripeBillingGateway,
)

_GATEWAYS: dict[str, type[BillingGateway]] = {
    "mock": MockBillingGateway,
    "stripe": StripeBillingGateway,
}


def get_billing_gateway(provider: str | None = None) -> BillingGateway:
    name = provider or settings.billing_provider
    gateway = _GATEWAYS.get(name)
    if gateway is None:
        raise ValueError(f"Unsupported billing provider: {name}")
    return gateway()


def billing_provider_names() -> list[str]:
    return sorted(_GATEWAYS)
