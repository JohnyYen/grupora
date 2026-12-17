from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class NotificationPrefs(BaseModel):
    on_failure: bool = True
    on_requires_action: bool = True
    on_completion: bool = False


class AdapterParams(BaseModel):
    official_graph_enabled: bool = True
    manual_assist_enabled: bool = True


class SettingsUpdate(BaseModel):
    language: Literal["en", "es"] | None = None
    timezone: str | None = Field(default=None, max_length=64)
    max_attempts: int | None = Field(default=None, ge=1, le=10)
    retry_backoff_seconds: int | None = Field(default=None, ge=0, le=86400)
    notifications: NotificationPrefs | None = None
    adapter_params: AdapterParams | None = None
    scheduler_interval_seconds: int | None = Field(default=None, ge=5, le=3600)


class StorageInfo(BaseModel):
    media_root: str
    max_bytes: int


class SchedulerStatus(BaseModel):
    enabled: bool
    running: bool
    interval_seconds: int


class SettingsRead(BaseModel):
    language: Literal["en", "es"] | None = None
    timezone: str
    max_attempts: int
    retry_backoff_seconds: int
    notifications: dict[str, bool]
    adapter_params: dict[str, bool]
    scheduler_interval_seconds: int
    storage: StorageInfo
    scheduler: SchedulerStatus
    adapters: list[str]
