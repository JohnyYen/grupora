from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.modules.tenancy.models import MembershipRole


class TenantRead(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    role: MembershipRole
    member_count: int
    created_at: datetime


class MemberRead(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    email: EmailStr
    role: MembershipRole
    created_at: datetime


class TenantUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class TenantContextRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tenant: TenantRead
    user_id: uuid.UUID
    role: MembershipRole
