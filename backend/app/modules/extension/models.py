from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database.base import (
    Base,
    TimestampMixin,
    UTCDateTime,
    UUIDPrimaryKeyMixin,
    utcnow,
)
from app.modules.extension.domain import (
    DEFAULT_MAX_PER_DAY,
    DEFAULT_MAX_PER_HOUR,
    DEFAULT_MAX_DELAY_S,
    DEFAULT_MIN_DELAY_S,
)


class ExtensionDevice(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A paired Chrome extension install.

    Only the SHA-256 hash of the device token is stored: the plaintext token
    exists once in the pairing response and then only in chrome.storage.local.
    """

    __tablename__ = "extension_devices"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class ExtensionPairingCode(UUIDPrimaryKeyMixin, Base):
    """Single-use code that turns into a device token. Stored hashed."""

    __tablename__ = "extension_pairing_codes"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    code_hash: Mapped[str] = mapped_column(String(64), index=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime(), index=True)
    consumed_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class ExtensionClaim(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """The extension's lease over one campaign target.

    One row per target (``uq_extension_claims_target_id``): a target is only
    ever worked by one device at a time. The row holds the current attempt's
    report; a re-claim after a human retry reuses and resets it (history lives
    in the activity log and publishing executions).
    """

    __tablename__ = "extension_claims"
    __table_args__ = (UniqueConstraint("target_id", name="uq_extension_claims_target_id"),)

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    target_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("campaign_targets.id", ondelete="CASCADE")
    )
    device_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("extension_devices.id", ondelete="CASCADE"), index=True
    )
    lease_expires_at: Mapped[datetime] = mapped_column(UTCDateTime(), index=True)
    # A ReportOutcome value (domain.ReportOutcome) or domain.CLAIM_EXPIRED_STATUS.
    report_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    report_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reported_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class ExtensionSettings(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Per-tenant opt-in, caps, pacing and queue cooldown."""

    __tablename__ = "extension_settings"
    __table_args__ = (UniqueConstraint("tenant_id", name="uq_extension_settings_tenant_id"),)

    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"))
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    max_per_hour: Mapped[int] = mapped_column(Integer, default=DEFAULT_MAX_PER_HOUR)
    max_per_day: Mapped[int] = mapped_column(Integer, default=DEFAULT_MAX_PER_DAY)
    min_delay_s: Mapped[int] = mapped_column(Integer, default=DEFAULT_MIN_DELAY_S)
    max_delay_s: Mapped[int] = mapped_column(Integer, default=DEFAULT_MAX_DELAY_S)
    cooldown_until: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
