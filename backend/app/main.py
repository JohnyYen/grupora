from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config.settings import settings
from app.core.database.session import engine
from app.core.exceptions.handlers import register_exception_handlers
from app.infrastructure.scheduler.runtime import scheduler_runtime
from app.modules.accounts.router import router as accounts_router
from app.modules.auth.router import router as auth_router
from app.modules.billing.router import router as billing_router
from app.modules.campaigns.router import router as campaigns_router
from app.modules.content.router import router as content_router
from app.modules.crm.router import router as crm_router
from app.modules.executions.router import router as executions_router
from app.modules.extension.router import router as extension_router
from app.modules.extension.router import settings_router as extension_settings_router
from app.modules.groups.router import router as groups_router
from app.modules.history.router import router as history_router
from app.modules.onboarding.router import router as onboarding_router
from app.modules.overview.router import router as overview_router
from app.modules.scheduler.internal import router as internal_scheduler_router
from app.modules.scheduler.router import router as scheduler_router
from app.modules.settings.router import router as settings_router
from app.modules.tenancy.router import router as tenancy_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.scheduler = scheduler_runtime
    await scheduler_runtime.start()
    try:
        yield
    finally:
        await scheduler_runtime.stop()
        await engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="1.0.0",
        description="Centralized creation, scheduling and tracking of multi-destination publications.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    api = APIRouter(prefix=settings.api_prefix)

    @api.get("/health", tags=["health"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "app": settings.app_name, "version": "1.0.0"}

    for router in (
        auth_router,
        tenancy_router,
        billing_router,
        accounts_router,
        groups_router,
        content_router,
        campaigns_router,
        executions_router,
        extension_router,
        extension_settings_router,
        crm_router,
        history_router,
        onboarding_router,
        overview_router,
        settings_router,
        scheduler_router,
        internal_scheduler_router,
    ):
        api.include_router(router)

    app.include_router(api)

    @app.get("/", include_in_schema=False)
    async def root() -> dict[str, str]:
        return {
            "name": settings.app_name,
            "tagline": "One post. Every community. One place.",
            "docs": "/docs",
        }

    return app


app = create_app()
