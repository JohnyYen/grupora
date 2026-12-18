from __future__ import annotations

import math
import uuid
from datetime import datetime

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.modules.crm.domain import AppointmentStatus, ContactSource, ContactStatus
from app.modules.crm.models import Appointment, Contact


class CrmRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ------------------------------------------------------------- contacts

    def _contact_filters(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: ContactStatus | None = None,
        source: ContactSource | None = None,
        campaign_id: uuid.UUID | None = None,
        group_id: uuid.UUID | None = None,
        post_id: uuid.UUID | None = None,
    ) -> list:
        conditions: list = [Contact.tenant_id == tenant_id]
        if query:
            pattern = f"%{query.strip()}%"
            conditions.append(
                or_(
                    Contact.name.ilike(pattern),
                    Contact.email.ilike(pattern),
                    Contact.phone.ilike(pattern),
                )
            )
        if status is not None:
            conditions.append(Contact.status == status)
        if source is not None:
            conditions.append(Contact.source == source)
        if campaign_id is not None:
            conditions.append(Contact.campaign_id == campaign_id)
        if group_id is not None:
            conditions.append(Contact.group_id == group_id)
        if post_id is not None:
            conditions.append(Contact.post_id == post_id)
        return conditions

    async def list_contacts(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: ContactStatus | None = None,
        source: ContactSource | None = None,
        campaign_id: uuid.UUID | None = None,
        group_id: uuid.UUID | None = None,
        post_id: uuid.UUID | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Contact], int]:
        conditions = self._contact_filters(
            tenant_id,
            query=query,
            status=status,
            source=source,
            campaign_id=campaign_id,
            group_id=group_id,
            post_id=post_id,
        )
        total = (
            await self.db.scalar(select(func.count()).select_from(Contact).where(*conditions)) or 0
        )
        rows = await self.db.scalars(
            select(Contact)
            .where(*conditions)
            .order_by(Contact.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(rows), total

    async def get_contact(self, tenant_id: uuid.UUID, contact_id: uuid.UUID) -> Contact | None:
        return await self.db.scalar(
            select(Contact).where(Contact.id == contact_id, Contact.tenant_id == tenant_id)
        )

    async def add_contact(self, contact: Contact) -> Contact:
        self.db.add(contact)
        await self.db.flush()
        return contact

    async def delete_contact(self, contact: Contact) -> None:
        await self.db.delete(contact)

    # ---------------------------------------------------------- appointments

    async def list_appointments(
        self,
        tenant_id: uuid.UUID,
        *,
        query: str | None = None,
        status: AppointmentStatus | None = None,
        contact_id: uuid.UUID | None = None,
        scheduled_from: datetime | None = None,
        scheduled_to: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Appointment], int]:
        conditions: list = [Appointment.tenant_id == tenant_id]
        if contact_id is not None:
            conditions.append(Appointment.contact_id == contact_id)
        if status is not None:
            conditions.append(Appointment.status == status)
        if scheduled_from is not None:
            conditions.append(Appointment.scheduled_at >= scheduled_from)
        if scheduled_to is not None:
            conditions.append(Appointment.scheduled_at <= scheduled_to)
        if query:
            pattern = f"%{query.strip()}%"
            conditions.append(or_(Contact.name.ilike(pattern), Contact.email.ilike(pattern)))
        total = (
            await self.db.scalar(
                select(func.count())
                .select_from(Appointment)
                .join(Contact, Appointment.contact_id == Contact.id)
                .where(*conditions)
            )
            or 0
        )
        rows = await self.db.scalars(
            select(Appointment)
            .join(Contact, Appointment.contact_id == Contact.id)
            .where(*conditions)
            .order_by(Appointment.scheduled_at.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(rows), total

    async def list_contact_appointments(
        self, tenant_id: uuid.UUID, contact_id: uuid.UUID
    ) -> list[Appointment]:
        rows = await self.db.scalars(
            select(Appointment)
            .where(Appointment.tenant_id == tenant_id, Appointment.contact_id == contact_id)
            .order_by(Appointment.scheduled_at.asc())
        )
        return list(rows)

    async def get_appointment(
        self, tenant_id: uuid.UUID, appointment_id: uuid.UUID
    ) -> Appointment | None:
        return await self.db.scalar(
            select(Appointment).where(
                Appointment.id == appointment_id, Appointment.tenant_id == tenant_id
            )
        )

    async def add_appointment(self, appointment: Appointment) -> Appointment:
        self.db.add(appointment)
        await self.db.flush()
        return appointment

    async def all_contacts(self, tenant_id: uuid.UUID) -> list[Contact]:
        rows = await self.db.scalars(
            select(Contact).where(Contact.tenant_id == tenant_id).order_by(Contact.created_at)
        )
        return list(rows)

    async def all_appointments(self, tenant_id: uuid.UUID) -> list[Appointment]:
        rows = await self.db.scalars(
            select(Appointment)
            .options(joinedload(Appointment.contact))
            .where(Appointment.tenant_id == tenant_id)
            .order_by(Appointment.scheduled_at)
        )
        return list(rows.unique())

    # -------------------------------------------------------------- metrics

    async def contact_count(self, tenant_id: uuid.UUID, *, status: ContactStatus | None) -> int:
        conditions = [Contact.tenant_id == tenant_id]
        if status is not None:
            conditions.append(Contact.status == status)
        return (
            await self.db.scalar(select(func.count()).select_from(Contact).where(*conditions)) or 0
        )

    async def appointment_count(
        self, tenant_id: uuid.UUID, *, status: AppointmentStatus | None
    ) -> int:
        conditions = [Appointment.tenant_id == tenant_id]
        if status is not None:
            conditions.append(Appointment.status == status)
        return (
            await self.db.scalar(select(func.count()).select_from(Appointment).where(*conditions))
            or 0
        )

    async def contacts_by_source(self, tenant_id: uuid.UUID) -> list[tuple[str, int, int]]:
        """(source, total, converted) per source."""
        converted = func.sum(case((Contact.status == ContactStatus.CONVERTED, 1), else_=0))
        rows = await self.db.execute(
            select(Contact.source, func.count(), converted)
            .where(Contact.tenant_id == tenant_id)
            .group_by(Contact.source)
            .order_by(Contact.source)
        )
        return [(str(source), int(total), int(conv or 0)) for source, total, conv in rows]

    async def contacts_by_campaign(
        self, tenant_id: uuid.UUID
    ) -> list[tuple[uuid.UUID | None, int, int]]:
        """(campaign_id, total, converted) per campaign; None bucket for unattributed."""
        converted = func.sum(case((Contact.status == ContactStatus.CONVERTED, 1), else_=0))
        rows = await self.db.execute(
            select(Contact.campaign_id, func.count(), converted)
            .where(Contact.tenant_id == tenant_id)
            .group_by(Contact.campaign_id)
        )
        return [(campaign_id, int(total), int(conv or 0)) for campaign_id, total, conv in rows]

    @staticmethod
    def pages(total: int, page_size: int) -> int:
        return max(1, math.ceil(total / page_size)) if total else 0
