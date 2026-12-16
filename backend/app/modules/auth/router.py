from __future__ import annotations

from fastapi import APIRouter

from app.core.config.settings import settings
from app.core.database.deps import DbSession
from app.modules.auth.dependencies import CurrentTenant, CurrentUser
from app.modules.auth.schemas import (
    AuthContextResponse,
    AuthStatusResponse,
    ContextTenant,
    LoginRequest,
    RegisterRequest,
    SetupRequest,
    TokenResponse,
    UserResponse,
)
from app.modules.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


def _token_response(token: str, expires_at) -> TokenResponse:
    return TokenResponse(access_token=token, expires_at=expires_at)


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(db: DbSession) -> AuthStatusResponse:
    return AuthStatusResponse(setup_required=await AuthService(db).setup_required())


@router.post("/setup", response_model=TokenResponse, status_code=201)
async def setup_owner(data: SetupRequest, db: DbSession) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).setup(data)
    return _token_response(token, expires_at)


@router.post("/register", response_model=TokenResponse, status_code=201)
async def register(data: RegisterRequest, db: DbSession) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).register(data)
    return _token_response(token, expires_at)


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, db: DbSession) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).login(data)
    return _token_response(token, expires_at)


@router.get("/me", response_model=UserResponse)
async def me(user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(user)


@router.get("/context", response_model=AuthContextResponse)
async def context(ctx: CurrentTenant) -> AuthContextResponse:
    return AuthContextResponse(
        user=UserResponse.model_validate(ctx.user),
        tenant=ContextTenant(id=ctx.tenant.id, name=ctx.tenant.name, slug=ctx.tenant.slug),
        role=ctx.role,
        deployment_mode=settings.deployment_mode,
        billing_provider=settings.billing_provider,
    )
