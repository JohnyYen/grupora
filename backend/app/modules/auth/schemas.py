from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    ValidationInfo,
    field_validator,
)

from app.modules.tenancy.models import MembershipRole

# Short denylist of the most common passwords. Compared case-insensitively.
_COMMON_PASSWORDS = frozenset(
    {
        "abc12345",
        "iloveyou",
        "letmein1",
        "password",
        "password1",
        "password123",
        "qwerty123",
        "qwertyuiop",
        "12345678",
        "123456789",
        "11111111",
    }
)


class _AccountCreationRequest(BaseModel):
    """Shared payload for account creation paths, which enforce the password policy."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def _validate_password_policy(cls, value: str, info: ValidationInfo) -> str:
        if not value.strip():
            raise ValueError("Password must not be only whitespace")
        email = info.data.get("email")
        if email is not None and value.casefold() == str(email).casefold():
            raise ValueError("Password must not match the email address")
        if value.casefold() in _COMMON_PASSWORDS:
            raise ValueError("Password is too common")
        return value


class SetupRequest(_AccountCreationRequest):
    tenant_name: str | None = Field(default=None, max_length=255)
    display_name: str | None = Field(default=None, max_length=255)


class RegisterRequest(_AccountCreationRequest):
    organization_name: str | None = Field(default=None, max_length=255)
    display_name: str | None = Field(default=None, max_length=255)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    created_at: datetime


class ContextTenant(BaseModel):
    id: uuid.UUID
    name: str
    slug: str


class AuthContextResponse(BaseModel):
    user: UserResponse
    tenant: ContextTenant
    role: MembershipRole
    deployment_mode: str
    billing_provider: str


class AuthStatusResponse(BaseModel):
    setup_required: bool
