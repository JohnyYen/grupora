"""CRM domain: contact and appointment lifecycle rules (pure functions)."""

from __future__ import annotations

from enum import StrEnum


class ContactSource(StrEnum):
    MANUAL = "MANUAL"
    FORM = "FORM"
    IMPORT = "IMPORT"
    META_LEAD_FORM = "META_LEAD_FORM"
    OTHER = "OTHER"


class ContactStatus(StrEnum):
    NEW = "NEW"
    CONTACTED = "CONTACTED"
    QUALIFIED = "QUALIFIED"
    APPOINTMENT_SCHEDULED = "APPOINTMENT_SCHEDULED"
    CONVERTED = "CONVERTED"
    LOST = "LOST"


class AppointmentStatus(StrEnum):
    SCHEDULED = "SCHEDULED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    NO_SHOW = "NO_SHOW"


# Allowed appointment transitions. A cancelled or no-show appointment may be
# rebooked back to SCHEDULED; COMPLETED is terminal. Same-status is a no-op.
APPOINTMENT_TRANSITIONS: dict[AppointmentStatus, frozenset[AppointmentStatus]] = {
    AppointmentStatus.SCHEDULED: frozenset(
        {
            AppointmentStatus.COMPLETED,
            AppointmentStatus.CANCELLED,
            AppointmentStatus.NO_SHOW,
        }
    ),
    AppointmentStatus.CANCELLED: frozenset({AppointmentStatus.SCHEDULED}),
    AppointmentStatus.NO_SHOW: frozenset({AppointmentStatus.SCHEDULED}),
    AppointmentStatus.COMPLETED: frozenset(),
}


def can_transition(current: AppointmentStatus, target: AppointmentStatus) -> bool:
    if current == target:
        return True
    return target in APPOINTMENT_TRANSITIONS.get(current, frozenset())
