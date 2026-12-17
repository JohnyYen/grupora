from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Enum, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database.base import (
    Base,
    TimestampMixin,
    UTCDateTime,
    UUIDPrimaryKeyMixin,
)


class ConnectionStatus(StrEnum):
    CONNECTED = "CONNECTED"
    UNAVAILABLE = "UNAVAILABLE"
    DISCONNECTED = "DISCONNECTED"


class ConnectionType(StrEnum):
    SESSION = "SESSION"
    PAGE_TOKEN = "PAGE_TOKEN"


class FacebookAccount(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A configured Facebook account. Secrets are stored encrypted, never in plain text."""

    __tablename__ = "facebook_accounts"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    account_name: Mapped[str] = mapped_column(String(255))
    connection_status: Mapped[ConnectionStatus] = mapped_column(
        Enum(ConnectionStatus, native_enum=False, length=32),
        default=ConnectionStatus.DISCONNECTED,
    )
    connection_type: Mapped[ConnectionType] = mapped_column(
        Enum(ConnectionType, native_enum=False, length=32), default=ConnectionType.SESSION
    )
    external_account_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    access_token_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_checked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class FacebookOAuthSession(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Short-lived tenant-bound OAuth state and encrypted Page choices."""

    __tablename__ = "facebook_oauth_sessions"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    state_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime(), index=True)
    state_consumed_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    pages_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
