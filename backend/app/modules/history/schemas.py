from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    entity_type: str
    entity_id: uuid.UUID | None
    action: str
    metadata: dict[str, Any] = Field(validation_alias="meta")
    created_at: datetime


class ActivityPage(BaseModel):
    items: list[ActivityRead]
    total: int
    page: int
    page_size: int
    pages: int
