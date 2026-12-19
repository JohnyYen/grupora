from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.core.database.deps import DbSession
from app.core.exceptions.errors import AppError, AuthenticationError
from app.modules.auth.models import User
from app.modules.extension.domain import hash_secret
from app.modules.extension.models import ExtensionDevice
from app.modules.extension.repository import ExtensionRepository
from app.modules.tenancy.models import Membership

_bearer = HTTPBearer(auto_error=False)

RATE_LIMIT_WINDOW_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 120
PAIR_RATE_LIMIT_MAX_REQUESTS = 10
_MAX_BUCKETS = 1024

# Fixed-window counters. The app runs as one process; a multi-process
# deployment would move this to a shared store.
_buckets: dict[str, tuple[float, int]] = {}


def reset_rate_limits() -> None:
    _buckets.clear()


def enforce_fixed_window(
    key: str,
    *,
    max_requests: int,
    window_seconds: int = RATE_LIMIT_WINDOW_SECONDS,
) -> None:
    now = time.monotonic()
    if len(_buckets) > _MAX_BUCKETS:
        for stale in [k for k, (start, _) in _buckets.items() if now - start >= window_seconds]:
            del _buckets[stale]
    window_start, count = _buckets.get(key, (now, 0))
    if now - window_start >= window_seconds:
        window_start, count = now, 0
    count += 1
    _buckets[key] = (window_start, count)
    if count > max_requests:
        raise AppError("Too many requests", code="rate_limited", status_code=429)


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
    enforce_fixed_window(f"device:{device.device.id}", max_requests=RATE_LIMIT_MAX_REQUESTS)
    return device


CurrentDevice = Annotated[DeviceContext, Depends(enforce_device_rate_limit)]
