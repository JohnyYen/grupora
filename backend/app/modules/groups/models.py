from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import JSON, Enum, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.modules.groups.domain import GroupStatus, TargetKind


class FacebookGroup(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A destination group (or page) the user publishes into."""

    __tablename__ = "facebook_groups"
    __table_args__ = (
        UniqueConstraint("tenant_id", "normalized_url", name="uq_facebook_groups_tenant_url"),
    )

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(255))
    url: Mapped[str] = mapped_column(String(1024))
    normalized_url: Mapped[str] = mapped_column(String(1024))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    categories: Mapped[list[str]] = mapped_column(JSON, default=list)
    status: Mapped[GroupStatus] = mapped_column(
        Enum(GroupStatus, native_enum=False, length=32), default=GroupStatus.ACTIVE
    )
    target_kind: Mapped[TargetKind] = mapped_column(
        Enum(TargetKind, native_enum=False, length=32), default=TargetKind.GROUP
    )
    external_id: Mapped[str | None] = mapped_column(String(255), nullable=True)

    @property
    def is_active(self) -> bool:
        return self.status is GroupStatus.ACTIVE

    def tags(self) -> list[str]:
        value: Any = self.categories
        return list(value or [])
