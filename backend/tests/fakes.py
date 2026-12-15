from __future__ import annotations

from collections.abc import Callable

from app.infrastructure.publishers.base import (
    PublishOutcome,
    PublishRequest,
    PublishResult,
)


class FakeAdapter:
    name = "fake"

    def __init__(
        self,
        outcome: PublishOutcome
        | Callable[[PublishRequest], PublishOutcome] = PublishOutcome.PUBLISHED,
        *,
        retryable: bool = False,
        message: str = "fake result",
    ):
        self._outcome = outcome
        self.retryable = retryable
        self.message = message
        self.requests: list[PublishRequest] = []

    def supports(self, request: PublishRequest) -> bool:
        return True

    def validate(self, request: PublishRequest) -> list[str]:
        return []

    async def publish(self, request: PublishRequest) -> PublishResult:
        self.requests.append(request)
        outcome = self._outcome(request) if callable(self._outcome) else self._outcome
        return PublishResult(
            outcome=outcome,
            message=self.message,
            retryable=self.retryable,
            external_reference="fake-ref" if outcome is PublishOutcome.PUBLISHED else None,
        )
