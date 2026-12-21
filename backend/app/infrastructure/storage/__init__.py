"""Media storage provider selection."""

from __future__ import annotations

from app.core.config.settings import settings
from app.infrastructure.storage.media import (
    MediaStorage,
    MediaStorageProvider,
    SupabaseMediaStorage,
)

__all__ = ["MediaStorage", "MediaStorageProvider", "SupabaseMediaStorage", "get_media_storage"]


def get_media_storage() -> MediaStorageProvider:
    """Build the provider configured for this deployment.

    Constructed per use instead of cached so tests and settings changes take
    effect immediately; both providers are cheap to instantiate.
    """

    if settings.storage_provider == "supabase":
        return SupabaseMediaStorage(
            settings.supabase_url,
            settings.supabase_service_role_key,
            settings.supabase_storage_bucket,
        )
    return MediaStorage(settings.media_root)
