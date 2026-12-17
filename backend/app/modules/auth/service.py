from __future__ import annotations

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config.settings import settings
from app.core.exceptions.errors import (
    AuthenticationError,
    ConflictError,
    PermissionDeniedError,
)
from app.core.security.passwords import hash_password, verify_password
from app.core.security.tokens import create_access_token
from app.modules.auth.models import User
from app.modules.auth.repository import UserRepository
from app.modules.auth.schemas import LoginRequest, RegisterRequest, SetupRequest
from app.modules.billing.service import BillingService
from app.modules.tenancy.repository import TenancyRepository
from app.modules.tenancy.service import TenancyService


class AuthService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.users = UserRepository(db)
        self.tenants = TenancyRepository(db)
        self.tenancy = TenancyService(db)
        self.billing = BillingService(db)

    async def setup_required(self) -> bool:
        return await self.users.count() == 0

    async def _issue_token(self, user: User) -> tuple[str, datetime]:
        membership = await self.tenants.first_membership(user.id)
        tenant_id = str(membership.tenant_id) if membership else None
        return create_access_token(str(user.id), tenant_id=tenant_id)

    async def setup(self, data: SetupRequest) -> tuple[User, str, datetime]:
        if not await self.setup_required():
            raise ConflictError("The owner account has already been created")
        user = User(
            email=str(data.email),
            password_hash=hash_password(data.password),
            display_name=data.display_name,
        )
        await self.users.add(user)
        tenant, _membership = await self.tenancy.create_owner_tenant(user, data.tenant_name)
        await self.billing.ensure_for_mode(tenant.id)
        await self.db.commit()
        await self.db.refresh(user)
        token, expires_at = await self._issue_token(user)
        return user, token, expires_at

    async def register(self, data: RegisterRequest) -> tuple[User, str, datetime]:
        if not settings.is_saas:
            raise PermissionDeniedError("Registration is disabled in self-hosted mode")
        if await self.users.get_by_email(str(data.email)) is not None:
            raise ConflictError("An account with this email already exists")
        user = User(
            email=str(data.email),
            password_hash=hash_password(data.password),
            display_name=data.display_name,
        )
        await self.users.add(user)
        tenant, _membership = await self.tenancy.create_owner_tenant(
            user, data.organization_name
        )
        await self.billing.ensure_trial(tenant.id)
        await self.db.commit()
        await self.db.refresh(user)
        token, expires_at = await self._issue_token(user)
        return user, token, expires_at

    async def login(self, data: LoginRequest) -> tuple[User, str, datetime]:
        user = await self.users.get_by_email(str(data.email))
        if user is None or not verify_password(data.password, user.password_hash):
            raise AuthenticationError(
                "Invalid email or password", code="invalid_credentials"
            )
        if not user.is_active:
            raise AuthenticationError("User account is disabled")
        token, expires_at = await self._issue_token(user)
        return user, token, expires_at
