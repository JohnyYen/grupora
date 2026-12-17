from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.accounts.models import ConnectionStatus, ConnectionType


class AccountCreate(BaseModel):
    account_name: str = Field(min_length=1, max_length=255)
    connection_type: ConnectionType = ConnectionType.SESSION
    external_account_id: str | None = Field(default=None, max_length=255)
    access_token: str | None = Field(default=None, min_length=8)


class AccountUpdate(BaseModel):
    account_name: str | None = Field(default=None, min_length=1, max_length=255)
    connection_type: ConnectionType | None = None
    external_account_id: str | None = Field(default=None, max_length=255)
    access_token: str | None = Field(default=None, min_length=8)


class AccountRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    account_name: str
    connection_status: ConnectionStatus
    connection_type: ConnectionType
    external_account_id: str | None
    last_checked_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ConnectionCheckResponse(BaseModel):
    status: ConnectionStatus
    message: str
    checked_at: datetime


class FacebookOAuthAuthorizeResponse(BaseModel):
    authorization_url: str


class FacebookOAuthPageRead(BaseModel):
    id: str
    name: str


class FacebookOAuthConnectRequest(BaseModel):
    page_id: str = Field(min_length=1, max_length=255)
