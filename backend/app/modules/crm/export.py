from __future__ import annotations

import csv
import io
import json
from typing import Any

from app.modules.crm.models import Appointment, Contact


def contact_row(contact: Contact) -> dict[str, Any]:
    snapshot = contact.source_snapshot or {}
    return {
        "id": str(contact.id),
        "name": contact.name,
        "phone": contact.phone or "",
        "email": contact.email or "",
        "source": contact.source.value,
        "status": contact.status.value,
        "campaign_name": snapshot.get("campaign_name", ""),
        "group_name": snapshot.get("group_name", ""),
        "post_title": snapshot.get("post_title", ""),
        "notes": contact.notes or "",
        "tags": ",".join(contact.tags or []),
        "created_at": contact.created_at.isoformat(),
        "updated_at": contact.updated_at.isoformat(),
    }


def appointment_row(appointment: Appointment) -> dict[str, Any]:
    contact = appointment.contact
    return {
        "id": str(appointment.id),
        "contact_id": str(appointment.contact_id),
        "contact_name": contact.name if contact else "",
        "contact_email": contact.email or "" if contact else "",
        "scheduled_at": appointment.scheduled_at.isoformat(),
        "timezone": appointment.timezone,
        "status": appointment.status.value,
        "notes": appointment.notes or "",
        "created_at": appointment.created_at.isoformat(),
        "updated_at": appointment.updated_at.isoformat(),
    }


def render_csv(rows: list[dict[str, Any]]) -> str:
    buffer = io.StringIO()
    if not rows:
        return ""
    writer = csv.DictWriter(buffer, fieldnames=list(rows[0].keys()))
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()


def render_json(rows: list[dict[str, Any]]) -> str:
    return json.dumps(rows, indent=2, ensure_ascii=False)
