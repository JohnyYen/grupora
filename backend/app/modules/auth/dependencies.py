from __future__ import annotations

import uuid
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.database.deps import DbSession
from app.core.exceptions.errors import AuthenticationError, PermissionDeniedError
from app.core.security.tokens import decode_access_token
from app.modules.auth.cookies import SESSION_COOKIE_NAME
from app.modules.auth.models import User
from app.modules.tenancy.context import TenantContext
from app.modules.tenancy.models import MembershipRole
from app.modules.tenancy.service import TenancyService

_bearer = HTTPBearer(auto_error=False)


async def get_token_payload(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> dict:
    # Web sessions live in an httpOnly cookie; API clients keep using the
    # bearer header, which wins when both are present.
    token = credentials.credentials if credentials else request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise AuthenticationError("Authentication required")
    try:
        return decode_access_token(token)
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid or expired token") from exc


async def get_current_user(
    db: DbSession,
    payload: Annotated[dict, Depends(get_token_payload)],
) -> User:
    subject = payload.get("sub")
    if not subject:
        raise AuthenticationError("Invalid token subject")
    try:
        user_id = uuid.UUID(subject)
    except ValueError as exc:
        raise AuthenticationError("Invalid token subject") from exc
    user = await db.get(User, user_id)
    if user is None:
        raise AuthenticationError("User no longer exists")
    if not user.is_active:
        raise AuthenticationError("User account is disabled")
    return user


async def get_current_context(
    db: DbSession,
    payload: Annotated[dict, Depends(get_token_payload)],
    user: Annotated[User, Depends(get_current_user)],
) -> TenantContext:
    raw_tenant = payload.get("tid")
    tenant_id: uuid.UUID | None = None
    if raw_tenant:
        try:
            tenant_id = uuid.UUID(str(raw_tenant))
        except ValueError as exc:
            raise AuthenticationError("Invalid tenant claim") from exc
    return await TenancyService(db).resolve_context(user, tenant_id)


CurrentUser = Annotated[User, Depends(get_current_user)]
CurrentTenant = Annotated[TenantContext, Depends(get_current_context)]


def require_roles(*roles: MembershipRole):
    async def dependency(ctx: CurrentTenant) -> TenantContext:
        if ctx.role not in roles:
            raise PermissionDeniedError(
                f"This action requires one of these roles: {', '.join(r.value for r in roles)}"
            )
        return ctx

    return dependency


TenantAdmin = Annotated[
    TenantContext, Depends(require_roles(MembershipRole.OWNER, MembershipRole.ADMIN))
]
TenantOwner = Annotated[TenantContext, Depends(require_roles(MembershipRole.OWNER))]
