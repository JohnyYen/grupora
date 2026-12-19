from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.core.exceptions.errors import AppError
from app.core.security.rate_limit import reset_rate_limits
from app.modules.extension.dependencies import (
    RATE_LIMIT_MAX_REQUESTS,
    DeviceContext,
    enforce_device_rate_limit,
)
from app.modules.extension.domain import (
    EffectiveLimits,
    ReportOutcome,
    caps_reached,
    checkpoint_cooldown,
    claim_lease,
    generate_pairing_code,
    hash_secret,
    heartbeat_is_fresh,
    next_pacing_delay,
    normalize_pairing_code,
)
from app.modules.extension.models import ExtensionDevice


def test_pairing_code_is_normalized_before_hashing() -> None:
    code = generate_pairing_code()
    assert len(code) == 9 and code[4] == "-"
    assert normalize_pairing_code(code.lower()) == normalize_pairing_code(code)
    assert hash_secret(normalize_pairing_code(code)) == hash_secret(
        normalize_pairing_code(f" {code.lower()} ")
    )


def test_hash_secret_never_returns_plaintext() -> None:
    token = "super-secret-device-token"
    digest = hash_secret(token)
    assert len(digest) == 64
    assert token not in digest
    assert hash_secret(token) == digest


def test_heartbeat_freshness_window() -> None:
    now = datetime.now(UTC)
    assert heartbeat_is_fresh(now - timedelta(seconds=30), now)
    assert heartbeat_is_fresh(now - timedelta(seconds=60), now)
    assert not heartbeat_is_fresh(now - timedelta(seconds=61), now)
    assert not heartbeat_is_fresh(None, now)


def test_checkpoint_and_timeout_stop_the_queue() -> None:
    assert ReportOutcome.CHECKPOINT.stops_queue
    assert ReportOutcome.TIMEOUT.stops_queue
    assert not ReportOutcome.PUBLISHED.stops_queue
    assert not ReportOutcome.FAILED.stops_queue


def test_caps_pacing_and_lease() -> None:
    limits = EffectiveLimits(max_per_hour=2, max_per_day=5, min_delay_s=10, max_delay_s=10)
    assert caps_reached(limits, hourly=2, daily=0)
    assert caps_reached(limits, hourly=0, daily=5)
    assert not caps_reached(limits, hourly=1, daily=1)

    assert next_pacing_delay(limits) == timedelta(seconds=10)

    now = datetime.now(UTC)
    assert claim_lease(now) == now + timedelta(minutes=15)
    assert checkpoint_cooldown(limits, now) >= now + timedelta(minutes=15)


async def test_device_rate_limit_rejects_after_the_budget() -> None:
    reset_rate_limits()
    device = DeviceContext(
        device=ExtensionDevice(
            id=uuid.uuid4(),
            tenant_id=uuid.uuid4(),
            user_id=uuid.uuid4(),
            name="Chrome",
            token_hash="hash",
        )
    )
    for _ in range(RATE_LIMIT_MAX_REQUESTS):
        await enforce_device_rate_limit(device)
    with pytest.raises(AppError) as excinfo:
        await enforce_device_rate_limit(device)
    assert excinfo.value.status_code == 429
    reset_rate_limits()
