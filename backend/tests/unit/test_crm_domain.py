from __future__ import annotations

from app.modules.crm.domain import AppointmentStatus, can_transition


def test_appointment_transitions() -> None:
    s = AppointmentStatus
    assert can_transition(s.SCHEDULED, s.COMPLETED)
    assert can_transition(s.SCHEDULED, s.CANCELLED)
    assert can_transition(s.SCHEDULED, s.NO_SHOW)
    assert can_transition(s.CANCELLED, s.SCHEDULED)
    assert can_transition(s.NO_SHOW, s.SCHEDULED)
    assert not can_transition(s.COMPLETED, s.SCHEDULED)
    assert not can_transition(s.COMPLETED, s.CANCELLED)
    assert not can_transition(s.CANCELLED, s.COMPLETED)
    assert not can_transition(s.NO_SHOW, s.COMPLETED)


def test_appointment_same_status_is_idempotent() -> None:
    for status in AppointmentStatus:
        assert can_transition(status, status)
