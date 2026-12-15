from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.modules.campaigns.domain import TargetStatus
from app.modules.campaigns.schemas import TargetDetail
from app.modules.executions.models import ExecutionStatus


class TargetListPage(BaseModel):
    items: list[TargetDetail]
    total: int
    page: int
    page_size: int
    pages: int


class ExecutionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    campaign_target_id: uuid.UUID
    adapter: str
    attempt_number: int
    status: ExecutionStatus
    started_at: datetime
    finished_at: datetime | None
    error_message: str | None
    external_reference: str | None


class ExecutionListPage(BaseModel):
    items: list[ExecutionRead]
    total: int
    page: int
    page_size: int
    pages: int


class ExecutionSummary(BaseModel):
    targets: dict[str, int]
    attempts: dict[str, int]


class MediaIndexEntry(BaseModel):
    index: int
    file_name: str
    mime_type: str
    file_size: int
    checksum: str


class TargetStatusFilter(BaseModel):
    status: TargetStatus
