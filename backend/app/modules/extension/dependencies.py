from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.core.database.deps import DbSession
from app.core.exceptions.errors import AuthenticationError
from app.core.security.rate_limit import enforce_fixed_window
from app.modules.auth.models import User
from app.modules.extension.domain import hash_secret
from app.modules.extension.models import ExtensionDevice
from app.modules.extension.repository import ExtensionRepository
from app.modules.tenancy.models import Membership

_bearer = HTTPBearer(auto_error=False)

RATE_LIMIT_WINDOW_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 120
PAIR_RATE_LIMIT_MAX_REQUESTS = 10


@dataclass(frozen=True)
class DeviceContext:
    device: ExtensionDevice

    @property
    def tenant_id(self) -> uuid.UUID:
        return self.device.tenant_id

    @property
    def user_id(self) -> uuid.UUID:
        return self.device.user_id


async def get_current_device(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> DeviceContext:
    if credentials is None:
        raise AuthenticationError("Device authentication required")
    device = await ExtensionRepository(db).device_by_token_hash(
        hash_secret(credentials.credentials)
    )
    if device is None or device.revoked_at is not None:
        raise AuthenticationError("Invalid or revoked device token")
    # A device token is a long-lived bearer credential: it must obey the same
    # account-status invariants as a JWT (disabled user or lost membership ends access).
    user = await db.get(User, device.user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("Invalid or revoked device token")
    membership = await db.scalar(
        select(Membership).where(
            Membership.user_id == device.user_id,
            Membership.tenant_id == device.tenant_id,
        )
    )
    if membership is None:
        raise AuthenticationError("Invalid or revoked device token")
    return DeviceContext(device=device)


async def enforce_device_rate_limit(
    device: Annotated[DeviceContext, Depends(get_current_device)],
) -> DeviceContext:
    enforce_fixed_window(
        f"device:{device.device.id}",
        max_requests=RATE_LIMIT_MAX_REQUESTS,
        window_seconds=RATE_LIMIT_WINDOW_SECONDS,
    )
    return device


CurrentDevice = Annotated[DeviceContext, Depends(enforce_device_rate_limit)]
