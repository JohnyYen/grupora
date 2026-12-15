from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.groups.domain import GroupStatus, TargetKind


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    url: str = Field(min_length=4, max_length=1024)
    description: str | None = None
    notes: str | None = None
    categories: list[str] = Field(default_factory=list, max_length=20)
    target_kind: TargetKind = TargetKind.GROUP


class GroupUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    url: str | None = Field(default=None, min_length=4, max_length=1024)
    description: str | None = None
    notes: str | None = None
    categories: list[str] | None = Field(default=None, max_length=20)
    status: GroupStatus | None = None
    target_kind: TargetKind | None = None


class GroupRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    url: str
    normalized_url: str
    description: str | None
    notes: str | None
    categories: list[str]
    status: GroupStatus
    target_kind: TargetKind
    external_id: str | None
    created_at: datetime
    updated_at: datetime


class GroupPage(BaseModel):
    items: list[GroupRead]
    total: int
    page: int
    page_size: int
    pages: int
