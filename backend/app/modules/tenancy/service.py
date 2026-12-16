from __future__ import annotations

import re
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.errors import NotFoundError, PermissionDeniedError
from app.modules.auth.models import User
from app.modules.tenancy.context import TenantContext
from app.modules.tenancy.models import Membership, MembershipRole, Tenant
from app.modules.tenancy.repository import TenancyRepository

_SLUG_CLEAN = re.compile(r"[^a-z0-9]+")


def slugify(value: str) -> str:
    slug = _SLUG_CLEAN.sub("-", value.lower()).strip("-")
    return slug[:80] or "workspace"


class TenancyService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.tenants = TenancyRepository(db)

    async def _unique_slug(self, name: str) -> str:
        base = slugify(name)
        candidate = base
        while await self.tenants.slug_exists(candidate):
            candidate = f"{base}-{uuid.uuid4().hex[:6]}"
        return candidate

    async def create_tenant(self, name: str) -> Tenant:
        tenant = Tenant(name=name.strip()[:255] or "Workspace", slug=await self._unique_slug(name))
        return await self.tenants.add(tenant)

    async def add_member(
        self, tenant_id: uuid.UUID, user_id: uuid.UUID, role: MembershipRole
    ) -> Membership:
        membership = Membership(tenant_id=tenant_id, user_id=user_id, role=role)
        return await self.tenants.add(membership)

    async def create_owner_tenant(
        self, user: User, name: str | None = None
    ) -> tuple[Tenant, Membership]:
        tenant = await self.create_tenant(name or user.email)
        membership = await self.add_member(tenant.id, user.id, MembershipRole.OWNER)
        return tenant, membership

    async def resolve_context(
        self, user: User, tenant_id: uuid.UUID | None = None
    ) -> TenantContext:
        if tenant_id is not None:
            membership = await self.tenants.membership(user.id, tenant_id)
            if membership is None:
                raise PermissionDeniedError("You are not a member of this workspace")
        else:
            membership = await self.tenants.first_membership(user.id)
            if membership is None:
                raise PermissionDeniedError("No workspace is associated with this user")
        tenant = await self.tenants.tenant(membership.tenant_id)
        if tenant is None:
            raise NotFoundError("Workspace not found")
        return TenantContext(user=user, tenant=tenant, membership=membership)
