"""Campaign and target lifecycle rules (pure functions)."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.core.exceptions.errors import ValidationError


class CampaignStatus(StrEnum):
    SCHEDULED = "SCHEDULED"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    PARTIAL = "PARTIAL"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class TargetStatus(StrEnum):
    PENDING = "PENDING"
    SCHEDULED = "SCHEDULED"
    PROCESSING = "PROCESSING"
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    REQUIRES_ACTION = "REQUIRES_ACTION"
    UNKNOWN = "UNKNOWN"


TERMINAL_TARGET_STATUSES = frozenset(
    {
        TargetStatus.PUBLISHED,
        TargetStatus.FAILED,
        TargetStatus.CANCELLED,
        TargetStatus.REQUIRES_ACTION,
        TargetStatus.UNKNOWN,
    }
)

# A retry is only safe when we know the previous attempt did NOT publish.
# REQUIRES_ACTION and UNKNOWN must be resolved first: the user may have
# already acted manually, and retrying could duplicate the publication.
RETRYABLE_TARGET_STATUSES = frozenset({TargetStatus.FAILED})
CANCELLABLE_TARGET_STATUSES = frozenset({TargetStatus.PENDING, TargetStatus.SCHEDULED})
RESOLVABLE_TARGET_STATUSES = frozenset({TargetStatus.UNKNOWN, TargetStatus.REQUIRES_ACTION})


def can_retry(status: TargetStatus) -> bool:
    return status in RETRYABLE_TARGET_STATUSES


def can_cancel(status: TargetStatus) -> bool:
    return status in CANCELLABLE_TARGET_STATUSES


def can_resolve(status: TargetStatus) -> bool:
    return status in RESOLVABLE_TARGET_STATUSES


def compute_campaign_status(statuses: list[TargetStatus]) -> CampaignStatus:
    if not statuses:
        return CampaignStatus.SCHEDULED
    if all(status is TargetStatus.CANCELLED for status in statuses):
        return CampaignStatus.CANCELLED
    if any(status is TargetStatus.PROCESSING for status in statuses):
        return CampaignStatus.RUNNING
    if any(status not in TERMINAL_TARGET_STATUSES for status in statuses):
        executed = any(status in TERMINAL_TARGET_STATUSES for status in statuses)
        return CampaignStatus.RUNNING if executed else CampaignStatus.SCHEDULED
    published = sum(1 for status in statuses if status is TargetStatus.PUBLISHED)
    if published == len(statuses):
        return CampaignStatus.COMPLETED
    if published == 0:
        if all(status is TargetStatus.FAILED for status in statuses):
            return CampaignStatus.FAILED
        return CampaignStatus.PARTIAL
    return CampaignStatus.PARTIAL


def parse_timezone(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValidationError(f"Unknown timezone: {tz_name!r}") from exc


def to_utc(value: datetime, tz_name: str) -> datetime:
    """Naive datetimes are interpreted in tz_name; aware ones are converted."""
    tz = parse_timezone(tz_name)
    if value.tzinfo is None:
        return value.replace(tzinfo=tz).astimezone(UTC)
    return value.astimezone(UTC)


def utcnow() -> datetime:
    return datetime.now(UTC)
