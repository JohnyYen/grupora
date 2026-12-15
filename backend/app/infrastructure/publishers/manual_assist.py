"""Manual-assist adapter.

Facebook removed group publishing from the Graph API, so Grupora does not
pretend it can post into groups automatically. This adapter prepares the
approved content and hands control back to the user.
"""

from __future__ import annotations

from app.infrastructure.publishers.base import (
    PublishOutcome,
    PublishRequest,
    PublishResult,
)


class ManualAssistAdapter:
    name = "manual_assist"

    def supports(self, request: PublishRequest) -> bool:
        # Always available as the honest fallback.
        return True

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
                "Content prepared for manual publication. Open the group, publish the "
                "approved text and media yourself, then mark the target as PUBLISHED."
            ),
            details={
                "group_url": request.group.normalized_url,
                "media_count": len(request.snapshot_media()),
            },
        )
