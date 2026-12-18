from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.modules.crm.domain import AppointmentStatus, ContactSource, ContactStatus


class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    phone: str | None = Field(default=None, max_length=64)
    email: str | None = Field(default=None, max_length=255)
    source: ContactSource = ContactSource.MANUAL
    status: ContactStatus = ContactStatus.NEW
    campaign_id: uuid.UUID | None = None
    post_id: uuid.UUID | None = None
    group_id: uuid.UUID | None = None
    target_id: uuid.UUID | None = None
    notes: str | None = Field(default=None, max_length=5000)
    tags: list[str] = Field(default_factory=list, max_length=30)


class ContactUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    phone: str | None = Field(default=None, max_length=64)
    email: str | None = Field(default=None, max_length=255)
    source: ContactSource | None = None
    status: ContactStatus | None = None
    campaign_id: uuid.UUID | None = None
    post_id: uuid.UUID | None = None
    group_id: uuid.UUID | None = None
    target_id: uuid.UUID | None = None
    notes: str | None = Field(default=None, max_length=5000)
    tags: list[str] | None = Field(default=None, max_length=30)


class ContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    phone: str | None
    email: str | None
    source: ContactSource
    status: ContactStatus
    campaign_id: uuid.UUID | None
    post_id: uuid.UUID | None
    group_id: uuid.UUID | None
    target_id: uuid.UUID | None
    source_snapshot: dict[str, Any]
    notes: str | None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class ContactPage(BaseModel):
    items: list[ContactRead]
    total: int
    page: int
    page_size: int
    pages: int


class AppointmentCreate(BaseModel):
    scheduled_at: datetime
    timezone: str = Field(default="UTC", max_length=64)
    notes: str | None = Field(default=None, max_length=5000)


class AppointmentUpdate(BaseModel):
    scheduled_at: datetime | None = None
    timezone: str | None = Field(default=None, max_length=64)
    notes: str | None = Field(default=None, max_length=5000)


class AppointmentStatusUpdate(BaseModel):
    status: AppointmentStatus


class AppointmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    contact_id: uuid.UUID
    scheduled_at: datetime
    timezone: str
    status: AppointmentStatus
    notes: str | None
    created_at: datetime
    updated_at: datetime


class AppointmentPage(BaseModel):
    items: list[AppointmentRead]
    total: int
    page: int
    page_size: int
    pages: int


class SourceMetric(BaseModel):
    source: str
    total: int
    converted: int
    conversion_rate: float


class CampaignMetric(BaseModel):
    campaign_id: uuid.UUID | None
    campaign_name: str
    total: int
    converted: int
    conversion_rate: float


class CrmMetrics(BaseModel):
    contacts_total: int
    contacts_new: int
    contacts_converted: int
    appointments_scheduled: int
    conversion_rate: float
    by_source: list[SourceMetric]
    by_campaign: list[CampaignMetric]
