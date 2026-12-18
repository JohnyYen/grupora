from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.errors import NotFoundError, ValidationError
from app.modules.campaigns.domain import parse_timezone, to_utc
from app.modules.campaigns.models import Campaign, CampaignTarget
from app.modules.content.models import Post
from app.modules.crm.domain import AppointmentStatus, ContactStatus, can_transition
from app.modules.crm.models import Appointment, Contact
from app.modules.crm.repository import CrmRepository
from app.modules.crm.schemas import (
    AppointmentCreate,
    AppointmentPage,
    AppointmentRead,
    AppointmentStatusUpdate,
    AppointmentUpdate,
    CampaignMetric,
    ContactCreate,
    ContactPage,
    ContactRead,
    ContactUpdate,
    CrmMetrics,
    SourceMetric,
)
from app.modules.groups.models import FacebookGroup
from app.modules.history.activity import record_activity
from app.modules.tenancy.context import TenantContext

_ATTRIBUTION_FIELDS = ("campaign_id", "post_id", "group_id", "target_id")


class CrmService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = CrmRepository(db)

    # ------------------------------------------------------------- contacts

    async def list_contacts(
        self,
        ctx: TenantContext,
        *,
        query: str | None = None,
        status: ContactStatus | None = None,
        source=None,
        campaign_id: uuid.UUID | None = None,
        group_id: uuid.UUID | None = None,
        post_id: uuid.UUID | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> ContactPage:
        items, total = await self.repo.list_contacts(
            ctx.tenant_id,
            query=query,
            status=status,
            source=source,
            campaign_id=campaign_id,
            group_id=group_id,
            post_id=post_id,
            page=page,
            page_size=page_size,
        )
        return ContactPage(
            items=[ContactRead.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=self.repo.pages(total, page_size),
        )

    async def get_contact(self, ctx: TenantContext, contact_id: uuid.UUID) -> Contact:
        contact = await self.repo.get_contact(ctx.tenant_id, contact_id)
        if contact is None:
            raise NotFoundError("Contact not found")
        return contact

    async def _resolve_attribution(
        self,
        ctx: TenantContext,
        campaign_id: uuid.UUID | None,
        post_id: uuid.UUID | None,
        group_id: uuid.UUID | None,
        target_id: uuid.UUID | None,
    ) -> dict[str, str]:
        """Validate referenced origins belong to the tenant and snapshot their names."""
        snapshot: dict[str, str] = {}
        if campaign_id is not None:
            campaign = await self.db.scalar(
                select(Campaign).where(
                    Campaign.id == campaign_id, Campaign.tenant_id == ctx.tenant_id
                )
            )
            if campaign is None:
                raise NotFoundError("Campaign not found")
            snapshot["campaign_name"] = campaign.name
        if group_id is not None:
            group = await self.db.scalar(
                select(FacebookGroup).where(
                    FacebookGroup.id == group_id, FacebookGroup.tenant_id == ctx.tenant_id
                )
            )
            if group is None:
                raise NotFoundError("Group not found")
            snapshot["group_name"] = group.name
        if post_id is not None:
            post = await self.db.scalar(
                select(Post).where(Post.id == post_id, Post.tenant_id == ctx.tenant_id)
            )
            if post is None:
                raise NotFoundError("Post not found")
            snapshot["post_title"] = post.title
        if target_id is not None:
            target = await self.db.scalar(
                select(CampaignTarget).where(
                    CampaignTarget.id == target_id, CampaignTarget.tenant_id == ctx.tenant_id
                )
            )
            if target is None:
                raise NotFoundError("Target not found")
        return snapshot

    async def create_contact(self, ctx: TenantContext, data: ContactCreate) -> Contact:
        snapshot = await self._resolve_attribution(
            ctx, data.campaign_id, data.post_id, data.group_id, data.target_id
        )
        contact = Contact(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            name=data.name.strip(),
            phone=data.phone,
            email=data.email,
            source=data.source,
            status=data.status,
            campaign_id=data.campaign_id,
            post_id=data.post_id,
            group_id=data.group_id,
            target_id=data.target_id,
            source_snapshot=snapshot,
            notes=data.notes,
            tags=[tag.strip() for tag in data.tags if tag.strip()],
        )
        await self.repo.add_contact(contact)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="contact",
            entity_id=contact.id,
            action="contact.created",
            metadata={
                "name": contact.name,
                "source": contact.source.value,
                "status": contact.status.value,
            },
        )
        await self.db.commit()
        await self.db.refresh(contact)
        return contact

    async def update_contact(
        self, ctx: TenantContext, contact_id: uuid.UUID, data: ContactUpdate
    ) -> Contact:
        contact = await self.get_contact(ctx, contact_id)
        provided = data.model_fields_set

        effective = {
            field: (getattr(data, field) if field in provided else getattr(contact, field))
            for field in _ATTRIBUTION_FIELDS
        }
        snapshot = await self._resolve_attribution(
            ctx,
            effective["campaign_id"],
            effective["post_id"],
            effective["group_id"],
            effective["target_id"],
        )
        for field in _ATTRIBUTION_FIELDS:
            setattr(contact, field, effective[field])
        contact.source_snapshot = snapshot

        if data.name is not None:
            contact.name = data.name.strip()
        if "phone" in provided:
            contact.phone = data.phone
        if "email" in provided:
            contact.email = data.email
        if data.source is not None:
            contact.source = data.source
        if "notes" in provided:
            contact.notes = data.notes
        if data.tags is not None:
            contact.tags = [tag.strip() for tag in data.tags if tag.strip()]

        old_status = contact.status
        if data.status is not None:
            contact.status = data.status

        if contact.status != old_status:
            record_activity(
                self.db,
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                entity_type="contact",
                entity_id=contact.id,
                action="contact.status_changed",
                metadata={
                    "name": contact.name,
                    "old_status": old_status.value,
                    "new_status": contact.status.value,
                },
            )
        else:
            record_activity(
                self.db,
                tenant_id=ctx.tenant_id,
                user_id=ctx.user_id,
                entity_type="contact",
                entity_id=contact.id,
                action="contact.updated",
                metadata={"name": contact.name},
            )
        await self.db.commit()
        await self.db.refresh(contact)
        return contact

    async def delete_contact(self, ctx: TenantContext, contact_id: uuid.UUID) -> None:
        contact = await self.get_contact(ctx, contact_id)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="contact",
            entity_id=contact.id,
            action="contact.deleted",
            metadata={"name": contact.name},
        )
        await self.repo.delete_contact(contact)
        await self.db.commit()

    # ---------------------------------------------------------- appointments

    async def list_appointments(
        self,
        ctx: TenantContext,
        *,
        query: str | None = None,
        status: AppointmentStatus | None = None,
        contact_id: uuid.UUID | None = None,
        scheduled_from=None,
        scheduled_to=None,
        page: int = 1,
        page_size: int = 20,
    ) -> AppointmentPage:
        items, total = await self.repo.list_appointments(
            ctx.tenant_id,
            query=query,
            status=status,
            contact_id=contact_id,
            scheduled_from=scheduled_from,
            scheduled_to=scheduled_to,
            page=page,
            page_size=page_size,
        )
        return AppointmentPage(
            items=[AppointmentRead.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=self.repo.pages(total, page_size),
        )

    async def list_contact_appointments(
        self, ctx: TenantContext, contact_id: uuid.UUID
    ) -> list[AppointmentRead]:
        await self.get_contact(ctx, contact_id)
        rows = await self.repo.list_contact_appointments(ctx.tenant_id, contact_id)
        return [AppointmentRead.model_validate(row) for row in rows]

    async def get_appointment(self, ctx: TenantContext, appointment_id: uuid.UUID) -> Appointment:
        appointment = await self.repo.get_appointment(ctx.tenant_id, appointment_id)
        if appointment is None:
            raise NotFoundError("Appointment not found")
        return appointment

    async def create_appointment(
        self, ctx: TenantContext, contact_id: uuid.UUID, data: AppointmentCreate
    ) -> Appointment:
        contact = await self.get_contact(ctx, contact_id)
        parse_timezone(data.timezone)
        scheduled_at = to_utc(data.scheduled_at, data.timezone)
        appointment = Appointment(
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            contact_id=contact.id,
            scheduled_at=scheduled_at,
            timezone=data.timezone,
            status=AppointmentStatus.SCHEDULED,
            notes=data.notes,
        )
        await self.repo.add_appointment(appointment)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="appointment",
            entity_id=appointment.id,
            action="appointment.scheduled",
            metadata={
                "contact_id": str(contact.id),
                "contact_name": contact.name,
                "scheduled_at": scheduled_at.isoformat(),
                "timezone": data.timezone,
            },
        )
        await self.db.commit()
        await self.db.refresh(appointment)
        return appointment

    async def update_appointment(
        self, ctx: TenantContext, appointment_id: uuid.UUID, data: AppointmentUpdate
    ) -> Appointment:
        appointment = await self.get_appointment(ctx, appointment_id)
        if data.scheduled_at is not None:
            timezone = data.timezone or appointment.timezone
            parse_timezone(timezone)
            appointment.timezone = timezone
            appointment.scheduled_at = to_utc(data.scheduled_at, timezone)
        elif data.timezone is not None:
            # Relabel the same instant for display without moving it.
            parse_timezone(data.timezone)
            appointment.timezone = data.timezone
        if "notes" in data.model_fields_set:
            appointment.notes = data.notes
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="appointment",
            entity_id=appointment.id,
            action="appointment.updated",
            metadata={"scheduled_at": appointment.scheduled_at.isoformat()},
        )
        await self.db.commit()
        await self.db.refresh(appointment)
        return appointment

    async def set_appointment_status(
        self, ctx: TenantContext, appointment_id: uuid.UUID, data: AppointmentStatusUpdate
    ) -> Appointment:
        appointment = await self.get_appointment(ctx, appointment_id)
        if not can_transition(appointment.status, data.status):
            raise ValidationError(
                f"Cannot transition appointment from {appointment.status.value} to {data.status.value}"
            )
        old_status = appointment.status
        appointment.status = data.status
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="appointment",
            entity_id=appointment.id,
            action="appointment.status_changed",
            metadata={"old_status": old_status.value, "new_status": data.status.value},
        )
        await self.db.commit()
        await self.db.refresh(appointment)
        return appointment

    async def delete_appointment(self, ctx: TenantContext, appointment_id: uuid.UUID) -> None:
        appointment = await self.get_appointment(ctx, appointment_id)
        record_activity(
            self.db,
            tenant_id=ctx.tenant_id,
            user_id=ctx.user_id,
            entity_type="appointment",
            entity_id=appointment.id,
            action="appointment.deleted",
            metadata={"contact_id": str(appointment.contact_id)},
        )
        await self.db.delete(appointment)
        await self.db.commit()

    # --------------------------------------------------------------- metrics

    async def metrics(self, ctx: TenantContext) -> CrmMetrics:
        contacts_total = await self.repo.contact_count(ctx.tenant_id, status=None)
        contacts_new = await self.repo.contact_count(ctx.tenant_id, status=ContactStatus.NEW)
        contacts_converted = await self.repo.contact_count(
            ctx.tenant_id, status=ContactStatus.CONVERTED
        )
        appointments_scheduled = await self.repo.appointment_count(
            ctx.tenant_id, status=AppointmentStatus.SCHEDULED
        )

        def rate(converted: int, total: int) -> float:
            return round(converted / total, 4) if total else 0.0

        by_source = [
            SourceMetric(
                source=source,
                total=total,
                converted=converted,
                conversion_rate=rate(converted, total),
            )
            for source, total, converted in await self.repo.contacts_by_source(ctx.tenant_id)
        ]

        campaign_rows = await self.repo.contacts_by_campaign(ctx.tenant_id)
        campaign_ids = [cid for cid, _t, _c in campaign_rows if cid is not None]
        names: dict[uuid.UUID, str] = {}
        if campaign_ids:
            name_rows = await self.db.execute(
                select(Campaign.id, Campaign.name).where(
                    Campaign.tenant_id == ctx.tenant_id, Campaign.id.in_(campaign_ids)
                )
            )
            names = {cid: name for cid, name in name_rows}
        by_campaign = [
            CampaignMetric(
                campaign_id=cid,
                campaign_name=names.get(cid, "Unattributed") if cid else "Unattributed",
                total=total,
                converted=converted,
                conversion_rate=rate(converted, total),
            )
            for cid, total, converted in campaign_rows
        ]

        return CrmMetrics(
            contacts_total=contacts_total,
            contacts_new=contacts_new,
            contacts_converted=contacts_converted,
            appointments_scheduled=appointments_scheduled,
            conversion_rate=rate(contacts_converted, contacts_total),
            by_source=by_source,
            by_campaign=by_campaign,
        )
