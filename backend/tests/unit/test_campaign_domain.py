from __future__ import annotations

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import pytest

from app.core.exceptions.errors import ValidationError
from app.modules.campaigns.domain import (
    CampaignStatus,
    TargetStatus,
    can_cancel,
    can_resolve,
    can_retry,
    compute_campaign_status,
    to_utc,
)

S = TargetStatus


@pytest.mark.parametrize(
    ("statuses", "expected"),
    [
        ([S.SCHEDULED], CampaignStatus.SCHEDULED),
        ([S.SCHEDULED, S.SCHEDULED], CampaignStatus.SCHEDULED),
        ([S.PROCESSING, S.SCHEDULED], CampaignStatus.RUNNING),
        ([S.PUBLISHED, S.PUBLISHED], CampaignStatus.COMPLETED),
        ([S.PUBLISHED, S.SCHEDULED], CampaignStatus.RUNNING),
        ([S.PUBLISHED, S.FAILED], CampaignStatus.PARTIAL),
        ([S.PUBLISHED, S.CANCELLED], CampaignStatus.PARTIAL),
        ([S.FAILED, S.FAILED], CampaignStatus.FAILED),
        ([S.UNKNOWN, S.FAILED], CampaignStatus.PARTIAL),
        ([S.REQUIRES_ACTION], CampaignStatus.PARTIAL),
        ([S.CANCELLED, S.CANCELLED], CampaignStatus.CANCELLED),
        ([S.CANCELLED, S.PUBLISHED], CampaignStatus.PARTIAL),
        ([S.PUBLISHED, S.CANCELLED, S.FAILED], CampaignStatus.PARTIAL),
    ],
)
def test_compute_campaign_status(statuses: list[TargetStatus], expected: CampaignStatus) -> None:
    assert compute_campaign_status(statuses) is expected


def test_retry_rules_never_allow_unknown() -> None:
    assert can_retry(S.FAILED)
    assert not can_retry(S.REQUIRES_ACTION)
    assert not can_retry(S.UNKNOWN)
    assert not can_retry(S.PROCESSING)
    assert not can_retry(S.PUBLISHED)
    assert not can_retry(S.SCHEDULED)


def test_cancel_rules() -> None:
    assert can_cancel(S.PENDING)
    assert can_cancel(S.SCHEDULED)
    for status in (S.PROCESSING, S.PUBLISHED, S.FAILED, S.UNKNOWN, S.REQUIRES_ACTION):
        assert not can_cancel(status)


def test_resolve_rules() -> None:
    assert can_resolve(S.UNKNOWN)
    assert can_resolve(S.REQUIRES_ACTION)
    assert not can_resolve(S.PUBLISHED)
    assert not can_resolve(S.SCHEDULED)


def test_to_utc_interprets_naive_in_timezone() -> None:
    value = datetime(2026, 1, 15, 10, 0)
    result = to_utc(value, "America/Argentina/Buenos_Aires")
    assert result == datetime(2026, 1, 15, 13, 0, tzinfo=UTC)


def test_to_utc_converts_aware_values() -> None:
    value = datetime(2026, 1, 15, 10, 0, tzinfo=ZoneInfo("Europe/Madrid"))
    assert to_utc(value, "UTC") == datetime(2026, 1, 15, 9, 0, tzinfo=UTC)


def test_to_utc_rejects_unknown_timezone() -> None:
    with pytest.raises(ValidationError):
        to_utc(datetime(2026, 1, 1), "Mars/Olympus")
