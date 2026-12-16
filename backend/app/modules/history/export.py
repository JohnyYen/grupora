from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.campaigns.domain import TargetStatus
from app.modules.executions.repository import ExecutionRepository

EXPORT_PAGE_SIZE = 200


async def collect_target_rows(
    db: AsyncSession,
    tenant_id: uuid.UUID,
    *,
    status: TargetStatus | None = None,
    campaign_id: uuid.UUID | None = None,
    scheduled_from: datetime | None = None,
    scheduled_to: datetime | None = None,
) -> list[dict[str, Any]]:
    repo = ExecutionRepository(db)
    rows: list[dict[str, Any]] = []
    page = 1
    while True:
        chunk, _total = await repo.list_targets(
            tenant_id,
            status=status,
            campaign_id=campaign_id,
            scheduled_from=scheduled_from,
            scheduled_to=scheduled_to,
            page=page,
            page_size=EXPORT_PAGE_SIZE,
        )
        if not chunk:
            break
        for target, campaign in chunk:
            snapshot = target.group_snapshot or {}
            rows.append(
                {
                    "campaign_id": str(campaign.id),
                    "campaign_name": campaign.name,
                    "target_id": str(target.id),
                    "group_name": snapshot.get("name", ""),
                    "group_url": snapshot.get("url", ""),
                    "target_status": target.status.value,
                    "scheduled_at": target.scheduled_at.isoformat(),
                    "completed_at": target.completed_at.isoformat() if target.completed_at else "",
                    "attempts": target.attempt_count,
                    "last_error": target.last_error or "",
                    "idempotency_key": str(target.idempotency_key),
                }
            )
        page += 1
    return rows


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
