from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response, status

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant
from app.modules.crm.domain import AppointmentStatus, ContactSource, ContactStatus
from app.modules.crm.export import appointment_row, contact_row, render_csv, render_json
from app.modules.crm.schemas import (
    AppointmentCreate,
    AppointmentPage,
    AppointmentRead,
    AppointmentStatusUpdate,
    AppointmentUpdate,
    ContactCreate,
    ContactPage,
    ContactRead,
    ContactUpdate,
    CrmMetrics,
)
from app.modules.crm.service import CrmService

router = APIRouter(prefix="/crm", tags=["crm"])


@router.get("/contacts", response_model=ContactPage)
async def list_contacts(
    ctx: CurrentTenant,
    db: DbSession,
    q: str | None = None,
    contact_status: Annotated[ContactStatus | None, Query(alias="status")] = None,
    source: ContactSource | None = None,
    campaign_id: uuid.UUID | None = None,
    group_id: uuid.UUID | None = None,
    post_id: uuid.UUID | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ContactPage:
    return await CrmService(db).list_contacts(
        ctx,
        query=q,
        status=contact_status,
        source=source,
        campaign_id=campaign_id,
        group_id=group_id,
        post_id=post_id,
        page=page,
        page_size=page_size,
    )


@router.get("/contacts/export")
async def export_contacts(
    ctx: CurrentTenant, db: DbSession, format: Literal["csv", "json"] = "csv"
) -> Response:
    contacts = await CrmService(db).repo.all_contacts(ctx.tenant_id)
    rows = [contact_row(contact) for contact in contacts]
    if format == "json":
        return Response(
            content=render_json(rows),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="grupora-contacts.json"'},
        )
    return Response(
        content=render_csv(rows),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="grupora-contacts.csv"'},
    )


@router.post("/contacts", response_model=ContactRead, status_code=201)
async def create_contact(data: ContactCreate, ctx: CurrentTenant, db: DbSession) -> ContactRead:
    contact = await CrmService(db).create_contact(ctx, data)
    return ContactRead.model_validate(contact)


@router.get("/contacts/{contact_id}", response_model=ContactRead)
async def get_contact(contact_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> ContactRead:
    contact = await CrmService(db).get_contact(ctx, contact_id)
    return ContactRead.model_validate(contact)


@router.patch("/contacts/{contact_id}", response_model=ContactRead)
async def update_contact(
    contact_id: uuid.UUID, data: ContactUpdate, ctx: CurrentTenant, db: DbSession
) -> ContactRead:
    contact = await CrmService(db).update_contact(ctx, contact_id, data)
    return ContactRead.model_validate(contact)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contact(contact_id: uuid.UUID, ctx: CurrentTenant, db: DbSession) -> Response:
    await CrmService(db).delete_contact(ctx, contact_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/contacts/{contact_id}/appointments", response_model=list[AppointmentRead])
async def list_contact_appointments(
    contact_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> list[AppointmentRead]:
    return await CrmService(db).list_contact_appointments(ctx, contact_id)


@router.post("/contacts/{contact_id}/appointments", response_model=AppointmentRead, status_code=201)
async def create_appointment(
    contact_id: uuid.UUID, data: AppointmentCreate, ctx: CurrentTenant, db: DbSession
) -> AppointmentRead:
    appointment = await CrmService(db).create_appointment(ctx, contact_id, data)
    return AppointmentRead.model_validate(appointment)


@router.get("/appointments", response_model=AppointmentPage)
async def list_appointments(
    ctx: CurrentTenant,
    db: DbSession,
    q: str | None = None,
    appointment_status: Annotated[AppointmentStatus | None, Query(alias="status")] = None,
    contact_id: uuid.UUID | None = None,
    scheduled_from: Annotated[datetime | None, Query(alias="from")] = None,
    scheduled_to: Annotated[datetime | None, Query(alias="to")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AppointmentPage:
    return await CrmService(db).list_appointments(
        ctx,
        query=q,
        status=appointment_status,
        contact_id=contact_id,
        scheduled_from=scheduled_from,
        scheduled_to=scheduled_to,
        page=page,
        page_size=page_size,
    )


@router.get("/appointments/export")
async def export_appointments(
    ctx: CurrentTenant, db: DbSession, format: Literal["csv", "json"] = "csv"
) -> Response:
    appointments = await CrmService(db).repo.all_appointments(ctx.tenant_id)
    rows = [appointment_row(appointment) for appointment in appointments]
    if format == "json":
        return Response(
            content=render_json(rows),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="grupora-appointments.json"'},
        )
    return Response(
        content=render_csv(rows),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="grupora-appointments.csv"'},
    )


@router.get("/appointments/{appointment_id}", response_model=AppointmentRead)
async def get_appointment(
    appointment_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> AppointmentRead:
    appointment = await CrmService(db).get_appointment(ctx, appointment_id)
    return AppointmentRead.model_validate(appointment)


@router.patch("/appointments/{appointment_id}", response_model=AppointmentRead)
async def update_appointment(
    appointment_id: uuid.UUID, data: AppointmentUpdate, ctx: CurrentTenant, db: DbSession
) -> AppointmentRead:
    appointment = await CrmService(db).update_appointment(ctx, appointment_id, data)
    return AppointmentRead.model_validate(appointment)


@router.post("/appointments/{appointment_id}/status", response_model=AppointmentRead)
async def set_appointment_status(
    appointment_id: uuid.UUID, data: AppointmentStatusUpdate, ctx: CurrentTenant, db: DbSession
) -> AppointmentRead:
    appointment = await CrmService(db).set_appointment_status(ctx, appointment_id, data)
    return AppointmentRead.model_validate(appointment)


@router.delete("/appointments/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_appointment(
    appointment_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> Response:
    await CrmService(db).delete_appointment(ctx, appointment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/metrics", response_model=CrmMetrics)
async def metrics(ctx: CurrentTenant, db: DbSession) -> CrmMetrics:
    return await CrmService(db).metrics(ctx)
