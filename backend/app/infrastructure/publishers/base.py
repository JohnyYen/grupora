"""PublisherAdapter contract.

The publishing engine never talks to Facebook directly: it dispatches through
adapters. Each adapter declares what it supports, validates the request and
reports a result. An adapter must never raise for expected failures.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Protocol, runtime_checkable

from app.modules.accounts.models import FacebookAccount
from app.modules.groups.models import FacebookGroup


class PublishOutcome(StrEnum):
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    UNKNOWN = "UNKNOWN"
    REQUIRES_ACTION = "REQUIRES_ACTION"


@dataclass(frozen=True)
class PublishRequest:
    target_id: uuid.UUID
    idempotency_key: uuid.UUID
    group: FacebookGroup
    account: FacebookAccount | None
    snapshot: dict[str, Any]
    attempt_number: int
    media_root: str = ""
    extension_assist_enabled: bool = False

    def snapshot_text(self) -> str:
        return str(self.snapshot.get("text") or "")

    def snapshot_media(self) -> list[dict[str, Any]]:
        return list(self.snapshot.get("media") or [])


@dataclass(frozen=True)
class PublishResult:
    outcome: PublishOutcome
    message: str = ""
    external_reference: str | None = None
    retryable: bool = False
    details: dict[str, Any] = field(default_factory=dict)


@runtime_checkable
class PublisherAdapter(Protocol):
    name: str

    def supports(self, request: PublishRequest) -> bool:
        """Whether this adapter can handle the destination/content."""
        ...

    def validate(self, request: PublishRequest) -> list[str]:
        """Return human readable validation errors (empty when valid)."""
        ...

    async def publish(self, request: PublishRequest) -> PublishResult:
        """Perform the authorized operation and report the outcome."""
        ...
