"""Extension-assisted publishing rules (pure functions and constants).

The Chrome extension publishes through the owner's live browser session. The
backend never holds Facebook credentials: it only pairs devices, hands out
jobs and records their outcome.
"""

from __future__ import annotations

import hashlib
import random
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

HEARTBEAT_FRESH_SECONDS = 60
CLAIM_LEASE_MINUTES = 15
PAIRING_CODE_TTL_MINUTES = 10
CHECKPOINT_COOLDOWN_SECONDS = 15 * 60

DEFAULT_MAX_PER_HOUR = 10
DEFAULT_MAX_PER_DAY = 50
DEFAULT_MIN_DELAY_S = 30
DEFAULT_MAX_DELAY_S = 120

EXTENSION_ASSIST_ADAPTER = "extension_assist"

# Unambiguous alphabet: no 0/O, 1/I/L.
PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PAIRING_CODE_LENGTH = 8


class ReportOutcome(StrEnum):
    """What the extension observed for one claimed job.

    ``REQUIRES_ACTION`` is the extension's generic stopping outcome (login wall,
    composer failure, interrupted job); it shares the checkpoint semantics.
    """

    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    CHECKPOINT = "CHECKPOINT"
    TIMEOUT = "TIMEOUT"
    REQUIRES_ACTION = "REQUIRES_ACTION"

    @property
    def stops_queue(self) -> bool:
        """A checkpoint/warning/timeout must stop the queue, never continue through it."""
        return self is not ReportOutcome.PUBLISHED and self is not ReportOutcome.FAILED


CLAIM_EXPIRED_STATUS = "EXPIRED"


def hash_secret(value: str) -> str:
    """Hash a high-entropy secret for storage.

    Device tokens and pairing codes carry enough entropy that a fast digest is
    both safe and indexable; Argon2 is reserved for low-entropy passwords
    (see app.core.security.passwords).
    """
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def generate_device_token() -> str:
    return secrets.token_urlsafe(32)


def generate_pairing_code() -> str:
    raw = "".join(secrets.choice(PAIRING_CODE_ALPHABET) for _ in range(PAIRING_CODE_LENGTH))
    return f"{raw[:4]}-{raw[4:]}"


def normalize_pairing_code(code: str) -> str:
    return code.strip().upper().replace("-", "").replace(" ", "")


@dataclass(frozen=True)
class EffectiveLimits:
    enabled: bool = False
    max_per_hour: int = DEFAULT_MAX_PER_HOUR
    max_per_day: int = DEFAULT_MAX_PER_DAY
    min_delay_s: int = DEFAULT_MIN_DELAY_S
    max_delay_s: int = DEFAULT_MAX_DELAY_S
    cooldown_until: datetime | None = None


def heartbeat_is_fresh(last_seen_at: datetime | None, now: datetime) -> bool:
    if last_seen_at is None:
        return False
    return now - last_seen_at <= timedelta(seconds=HEARTBEAT_FRESH_SECONDS)


def claim_lease(now: datetime) -> datetime:
    return now + timedelta(minutes=CLAIM_LEASE_MINUTES)


def caps_reached(limits: EffectiveLimits, *, hourly: int, daily: int) -> bool:
    return hourly >= limits.max_per_hour or daily >= limits.max_per_day


def next_pacing_delay(limits: EffectiveLimits, rng: random.Random | None = None) -> timedelta:
    """Randomized delay between groups (humanized pacing)."""
    rng = rng or random
    low, high = sorted((limits.min_delay_s, limits.max_delay_s))
    return timedelta(seconds=rng.uniform(low, high))


def checkpoint_cooldown(limits: EffectiveLimits, now: datetime) -> datetime:
    """A checkpoint/rate-limit interstitial pauses the whole queue."""
    seconds = max(CHECKPOINT_COOLDOWN_SECONDS, limits.max_delay_s)
    return now + timedelta(seconds=seconds)
