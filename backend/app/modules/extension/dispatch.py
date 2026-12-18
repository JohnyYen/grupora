"""Engine-facing helpers for extension-assisted publishing.

Kept separate from the service so the publishing engine can ask a single
cheap question without importing the HTTP or device layers.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.extension.models import ExtensionSettings


async def extension_assist_enabled(db: AsyncSession, tenant_id: uuid.UUID) -> bool:
    row = await db.scalar(select(ExtensionSettings).where(ExtensionSettings.tenant_id == tenant_id))
    return bool(row is not None and row.enabled)
