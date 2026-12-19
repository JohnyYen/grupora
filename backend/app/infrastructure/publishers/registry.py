from __future__ import annotations

from app.infrastructure.publishers.base import PublisherAdapter, PublishRequest
from app.infrastructure.publishers.extension_assist import ExtensionAssistAdapter
from app.infrastructure.publishers.manual_assist import ManualAssistAdapter
from app.infrastructure.publishers.official_graph import OfficialGraphAdapter


class PublisherRegistry:
    """Ordered adapters. The first one that supports a request wins.

    New adapters can be registered without touching the engine. Group
    publishing is only possible through opt-in extension-assist (the owner's own
    browser) or the manual-assist handoff, which remains the guaranteed
    fallback; nothing here bypasses Facebook's controls.
    """

    def __init__(self, adapters: list[PublisherAdapter] | None = None):
        self._adapters: list[PublisherAdapter] = adapters or [
            OfficialGraphAdapter(),
            ExtensionAssistAdapter(),
            ManualAssistAdapter(),
        ]

    def register(self, adapter: PublisherAdapter) -> None:
        self._adapters.insert(0, adapter)

    def names(self) -> list[str]:
        return [adapter.name for adapter in self._adapters]

    def for_request(self, request: PublishRequest) -> PublisherAdapter:
        for adapter in self._adapters:
            if adapter.supports(request):
                return adapter
        raise RuntimeError("No publisher adapter supports this request")


registry = PublisherRegistry()
