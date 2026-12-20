from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.config.settings import settings
from app.core.database.deps import DbSession
from app.core.security.rate_limit import rate_limit
from app.modules.auth.cookies import clear_session_cookie, set_session_cookie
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

_LOGIN_RATE_LIMIT = rate_limit(
    "auth:login",
    max_requests=settings.auth_rate_limit_max_requests,
    window_seconds=settings.auth_rate_limit_window_seconds,
    detail="Too many sign-in attempts. Try again in a few minutes.",
)
_SETUP_RATE_LIMIT = rate_limit(
    "auth:setup",
    max_requests=5,
    window_seconds=5 * 60,
    detail="Too many setup attempts. Try again in a few minutes.",
)
_REGISTER_RATE_LIMIT = rate_limit(
    "auth:register",
    max_requests=5,
    window_seconds=5 * 60,
    detail="Too many registration attempts. Try again in a few minutes.",
)


def _token_response(token: str, expires_at: datetime) -> TokenResponse:
    return TokenResponse(access_token=token, expires_at=expires_at)


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(db: DbSession) -> AuthStatusResponse:
    return AuthStatusResponse(setup_required=await AuthService(db).setup_required())


@router.post(
    "/setup",
    response_model=TokenResponse,
    status_code=201,
    dependencies=[Depends(_SETUP_RATE_LIMIT)],
)
async def setup_owner(
    data: SetupRequest, response: Response, request: Request, db: DbSession
) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).setup(data)
    set_session_cookie(response, request, token, expires_at)
    return _token_response(token, expires_at)


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=201,
    dependencies=[Depends(_REGISTER_RATE_LIMIT)],
)
async def register(
    data: RegisterRequest, response: Response, request: Request, db: DbSession
) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).register(data)
    set_session_cookie(response, request, token, expires_at)
    return _token_response(token, expires_at)


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(_LOGIN_RATE_LIMIT)])
async def login(
    data: LoginRequest, response: Response, request: Request, db: DbSession
) -> TokenResponse:
    _user, token, expires_at = await AuthService(db).login(data)
    set_session_cookie(response, request, token, expires_at)
    return _token_response(token, expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout() -> Response:
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookie(response)
    return response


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
