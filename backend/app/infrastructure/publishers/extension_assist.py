"""Extension-assist adapter.

The actual publication happens in the owner's browser through the paired
Chrome extension (see the extension module). This adapter hands the target to
that queue: the engine records REQUIRES_ACTION and the extension claims,
executes and reports the job.
"""

from __future__ import annotations

from app.infrastructure.publishers.base import (
    PublishOutcome,
    PublishRequest,
    PublishResult,
)
from app.modules.groups.domain import TargetKind


class ExtensionAssistAdapter:
    name = "extension_assist"

    def supports(self, request: PublishRequest) -> bool:
        return request.extension_assist_enabled and request.group.target_kind is TargetKind.GROUP

    def validate(self, request: PublishRequest) -> list[str]:
        errors: list[str] = []
        if not request.snapshot_text().strip() and not request.snapshot_media():
            errors.append("The approved content is empty")
        return errors

    async def publish(self, request: PublishRequest) -> PublishResult:
        errors = self.validate(request)
        if errors:
            return PublishResult(
                outcome=PublishOutcome.FAILED,
                message="; ".join(errors),
                retryable=False,
            )
        return PublishResult(
            outcome=PublishOutcome.REQUIRES_ACTION,
            message=(
                "Browser extension assist is enabled: the Grupora extension will publish "
                "this target while the browser is open. It stays queued until a paired "
                "device claims it."
            ),
            details={
                "extension_assist": True,
                "group_url": request.group.normalized_url,
                "media_count": len(request.snapshot_media()),
            },
        )
