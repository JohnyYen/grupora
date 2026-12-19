from __future__ import annotations

import time
from collections.abc import Awaitable, Callable

from fastapi import Request

from app.core.exceptions.errors import AppError

_MAX_BUCKETS = 1024

# Fixed-window counters shared by every in-process limiter. The app runs as one
# process; a multi-process deployment would move this to a shared store.
_buckets: dict[str, tuple[float, int]] = {}


def reset_rate_limits() -> None:
    _buckets.clear()


def enforce_fixed_window(
    key: str,
    *,
    max_requests: int,
    window_seconds: int,
    detail: str = "Too many requests",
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
        raise AppError(detail, code="rate_limited", status_code=429)


def rate_limit(
    scope: str,
    *,
    max_requests: int,
    window_seconds: int,
    detail: str = "Too many requests",
) -> Callable[[Request], Awaitable[None]]:
    """Build a FastAPI dependency that limits requests per client IP and scope."""

    async def dependency(request: Request) -> None:
        client = request.client.host if request.client else "unknown"
        enforce_fixed_window(
            f"{scope}:{client}",
            max_requests=max_requests,
            window_seconds=window_seconds,
            detail=detail,
        )

    return dependency
