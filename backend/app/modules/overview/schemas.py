from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel


class GroupStats(BaseModel):
    total: int
    active: int


class PostStats(BaseModel):
    total: int
    drafts: int


class UpcomingCampaign(BaseModel):
    id: uuid.UUID
    name: str
    scheduled_at: datetime
    status: str
    target_count: int


class ActivityEntry(BaseModel):
    id: uuid.UUID
    entity_type: str
    entity_id: uuid.UUID | None
    action: str
    metadata: dict[str, Any]
    created_at: datetime


class OverviewResponse(BaseModel):
    groups: GroupStats
    posts: PostStats
    campaigns: dict[str, int]
    targets: dict[str, int]
    upcoming: list[UpcomingCampaign]
    recent_activity: list[ActivityEntry]
