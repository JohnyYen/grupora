from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.modules.campaigns.domain import CampaignStatus, TargetStatus


class CampaignCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    post_id: uuid.UUID
    group_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    scheduled_at: datetime
    timezone: str = Field(default="UTC", max_length=64)


class CampaignReschedule(BaseModel):
    scheduled_at: datetime
    timezone: str | None = Field(default=None, max_length=64)


class TargetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    group_id: uuid.UUID
    status: TargetStatus
    scheduled_at: datetime
    completed_at: datetime | None
    attempt_count: int
    last_error: str | None
    group_snapshot: dict[str, Any]
    created_at: datetime


class TargetDetail(TargetRead):
    campaign_id: uuid.UUID
    campaign_name: str
    post_id: uuid.UUID
    idempotency_key: uuid.UUID


class CampaignRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    post_id: uuid.UUID
    name: str
    scheduled_at: datetime
    timezone: str
    status: CampaignStatus
    cancelled_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CampaignProgress(BaseModel):
    total: int
    published: int = 0
    failed: int = 0
    cancelled: int = 0
    unknown: int = 0
    requires_action: int = 0
    processing: int = 0
    pending: int = 0


class CampaignDetail(CampaignRead):
    targets: list[TargetRead]
    progress: CampaignProgress


class CampaignPage(BaseModel):
    items: list[CampaignDetail]
    total: int
    page: int
    page_size: int
    pages: int


class CalendarEntry(BaseModel):
    id: uuid.UUID
    name: str
    scheduled_at: datetime
    status: CampaignStatus
    timezone: str
    target_count: int


class CalendarResponse(BaseModel):
    from_: datetime = Field(alias="from")
    to: datetime
    entries: list[CalendarEntry]

    model_config = ConfigDict(populate_by_name=True)


class ManualPackage(BaseModel):
    target_id: uuid.UUID
    campaign_name: str
    group_name: str
    group_url: str
    title: str
    text: str
    media: list[dict[str, Any]]
    prepared_at: datetime
    instructions: list[str]


class TargetResolve(BaseModel):
    outcome: TargetStatus
    note: str | None = Field(default=None, max_length=2000)
