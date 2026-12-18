from __future__ import annotations

import uuid

from app.infrastructure.publishers.base import PublishOutcome, PublishRequest
from app.infrastructure.publishers.extension_assist import ExtensionAssistAdapter
from app.modules.groups.domain import TargetKind
from app.modules.groups.models import FacebookGroup


def _request(*, enabled: bool = True, kind: TargetKind = TargetKind.GROUP, text="hello"):
    group = FacebookGroup(
        id=uuid.uuid4(),
        name="Group",
        url="https://facebook.com/groups/1",
        normalized_url="https://facebook.com/groups/1",
        categories=[],
        target_kind=kind,
    )
    return PublishRequest(
        target_id=uuid.uuid4(),
        idempotency_key=uuid.uuid4(),
        group=group,
        account=None,
        snapshot={"text": text, "media": []},
        attempt_number=1,
        extension_assist_enabled=enabled,
    )


def test_supports_only_opted_in_group_targets() -> None:
    adapter = ExtensionAssistAdapter()
    assert adapter.supports(_request())
    assert not adapter.supports(_request(enabled=False))
    assert not adapter.supports(_request(kind=TargetKind.PAGE))


async def test_publish_hands_the_target_to_the_extension_queue() -> None:
    result = await ExtensionAssistAdapter().publish(_request())
    assert result.outcome is PublishOutcome.REQUIRES_ACTION
    assert result.details["extension_assist"] is True
    assert result.details["group_url"] == "https://facebook.com/groups/1"


async def test_empty_content_fails_without_queueing() -> None:
    result = await ExtensionAssistAdapter().publish(_request(text=""))
    assert result.outcome is PublishOutcome.FAILED
    assert result.retryable is False
