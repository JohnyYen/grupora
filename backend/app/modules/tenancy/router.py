from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant, TenantAdmin
from app.modules.tenancy.context import TenantContext
from app.modules.tenancy.repository import TenancyRepository
from app.modules.tenancy.schemas import MemberRead, TenantRead, TenantUpdate

router = APIRouter(prefix="/tenants", tags=["tenants"])


async def _tenant_read(db: AsyncSession, ctx: TenantContext) -> TenantRead:
    members = await TenancyRepository(db).count_members(ctx.tenant_id)
    return TenantRead(
        id=ctx.tenant.id,
        name=ctx.tenant.name,
        slug=ctx.tenant.slug,
        role=ctx.role,
        member_count=members,
        created_at=ctx.tenant.created_at,
    )


@router.get("/current", response_model=TenantRead)
async def current_tenant(ctx: CurrentTenant, db: DbSession) -> TenantRead:
    return await _tenant_read(db, ctx)


@router.patch("/current", response_model=TenantRead)
async def update_tenant(data: TenantUpdate, ctx: TenantAdmin, db: DbSession) -> TenantRead:
    ctx.tenant.name = data.name.strip()
    await db.commit()
    await db.refresh(ctx.tenant)
    return await _tenant_read(db, ctx)


@router.get("/current/members", response_model=list[MemberRead])
async def list_members(ctx: TenantAdmin, db: DbSession) -> list[MemberRead]:
    rows = await TenancyRepository(db).memberships_for_tenant(ctx.tenant_id)
    return [
        MemberRead(
            id=membership.id,
            user_id=user.id,
            email=user.email,
            role=membership.role,
            created_at=membership.created_at,
        )
        for membership, user in rows
    ]
