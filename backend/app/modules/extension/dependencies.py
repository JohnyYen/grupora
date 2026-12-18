from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.database.deps import DbSession
from app.core.exceptions.errors import AppError, AuthenticationError
from app.modules.extension.domain import hash_secret
from app.modules.extension.models import ExtensionDevice
from app.modules.extension.repository import ExtensionRepository

_bearer = HTTPBearer(auto_error=False)

RATE_LIMIT_WINDOW_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 120

# Fixed-window counters keyed by device id. The app runs as one process; a
# multi-process deployment would move this to a shared store.
_buckets: dict[str, tuple[float, int]] = {}


def reset_rate_limits() -> None:
    _buckets.clear()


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
    return DeviceContext(device=device)


async def enforce_device_rate_limit(
    device: Annotated[DeviceContext, Depends(get_current_device)],
) -> DeviceContext:
    key = str(device.device.id)
    now = time.monotonic()
    window_start, count = _buckets.get(key, (now, 0))
    if now - window_start >= RATE_LIMIT_WINDOW_SECONDS:
        window_start, count = now, 0
    count += 1
    _buckets[key] = (window_start, count)
    if count > RATE_LIMIT_MAX_REQUESTS:
        raise AppError("Too many requests from this device", code="rate_limited", status_code=429)
    return device


CurrentDevice = Annotated[DeviceContext, Depends(enforce_device_rate_limit)]
