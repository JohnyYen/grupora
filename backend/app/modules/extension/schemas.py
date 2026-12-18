from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.campaigns.domain import TargetStatus
from app.modules.extension.domain import ReportOutcome


class PairingCodeRead(BaseModel):
    code: str
    expires_at: datetime


class PairRequest(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    device_name: str = Field(min_length=1, max_length=120)


class PairResponse(BaseModel):
    device_token: str
    device_id: uuid.UUID


class DeviceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    last_seen_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime
    online: bool


class ExtensionSettingsUpdate(BaseModel):
    enabled: bool | None = None
    max_per_hour: int | None = Field(default=None, ge=1, le=100)
    max_per_day: int | None = Field(default=None, ge=1, le=500)
    min_delay_s: int | None = Field(default=None, ge=0, le=3600)
    max_delay_s: int | None = Field(default=None, ge=0, le=3600)


class ExtensionSettingsRead(BaseModel):
    enabled: bool
    max_per_hour: int
    max_per_day: int
    min_delay_s: int
    max_delay_s: int
    cooldown_until: datetime | None


class EffectiveCaps(BaseModel):
    enabled: bool
    max_per_hour: int
    max_per_day: int
    min_delay_s: int
    max_delay_s: int
    cooldown_until: datetime | None


class UsageRead(BaseModel):
    hour: int
    day: int


class HeartbeatRead(BaseModel):
    device_id: uuid.UUID
    online: bool
    server_time: datetime
    caps: EffectiveCaps
    usage: UsageRead
    expired_claims: int


class JobGroup(BaseModel):
    id: uuid.UUID
    name: str
    url: str


class JobMedia(BaseModel):
    id: int
    file_name: str
    mime_type: str
    file_size: int
    checksum: str


class JobPost(BaseModel):
    text: str
    media: list[JobMedia]


class ExtensionJob(BaseModel):
    target_id: uuid.UUID
    lease_expires_at: datetime
    group: JobGroup
    post: JobPost


class ReportRequest(BaseModel):
    outcome: ReportOutcome
    reason: str | None = Field(default=None, max_length=2000)

    @field_validator("outcome", mode="before")
    @classmethod
    def _upper_outcome(cls, value: object) -> object:
        return value.upper() if isinstance(value, str) else value


class JobReportRead(BaseModel):
    target_id: uuid.UUID
    status: TargetStatus
    cooldown_until: datetime | None
