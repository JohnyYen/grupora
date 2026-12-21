from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from app.core.database.urls import normalize_asyncpg_url

DEFAULT_SECRET_KEY = "dev-secret-change-me-in-production-please-0123456789"
MIN_SECRET_KEY_LENGTH = 32


def running_on_serverless() -> bool:
    """Whether this process runs inside a Vercel Function."""

    return bool(os.environ.get("VERCEL"))


class Settings(BaseSettings):
    """Runtime configuration, sourced from environment variables (GRUPORA_*) or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="GRUPORA_",
        extra="ignore",
    )

    app_name: str = "Grupora"
    environment: Literal["development", "production", "test"] = "development"
    api_prefix: str = "/api"
    debug: bool = False

    database_url: str = "postgresql+asyncpg://grupora:grupora@localhost:5432/grupora"
    # auto: one connection per instance when running on Vercel (serverless),
    # SQLAlchemy defaults elsewhere. standard/serverless force the choice.
    database_pool_mode: Literal["auto", "standard", "serverless"] = "auto"

    secret_key: str = DEFAULT_SECRET_KEY
    access_token_expire_minutes: int = 60 * 24 * 7
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000"]

    # Per-IP fixed-window limit for auth endpoints. The e2e suite raises the
    # request budget through GRUPORA_AUTH_RATE_LIMIT_MAX_REQUESTS.
    auth_rate_limit_max_requests: int = Field(default=10, ge=1)
    auth_rate_limit_window_seconds: int = Field(default=300, ge=1)

    media_root: Path = Path("storage/media")
    media_max_bytes: int = 10 * 1024 * 1024

    # Media backend: the local filesystem (development/Docker) or a private
    # Supabase Storage bucket (serverless). The secret key never leaves the API.
    storage_provider: Literal["local", "supabase"] = "local"
    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_storage_bucket: str = "grupora-media"

    # scheduler_enabled turns scheduled publication processing on at all;
    # scheduler_inline_enabled only controls the in-process APScheduler loop.
    # Serverless deployments keep processing enabled and the inline loop off,
    # driving ticks through the protected internal endpoint or the worker CLI.
    scheduler_enabled: bool = True
    scheduler_inline_enabled: bool = True
    # Shared secret for /api/internal/scheduler/*. Empty disables the endpoint.
    scheduler_secret: str = ""
    scheduler_interval_seconds: int = 15
    scheduler_batch_size: int = 10
    processing_timeout_minutes: int = 10

    default_timezone: str = "UTC"
    default_max_attempts: int = 3
    retry_backoff_seconds: int = 60

    facebook_graph_url: str = "https://graph.facebook.com/v27.0"
    facebook_app_id: str = ""
    facebook_app_secret: str = ""
    facebook_oauth_redirect_uri: str = ""
    frontend_settings_url: str = "http://localhost:3000/settings"

    # SaaS / multi-tenancy
    deployment_mode: Literal["self_hosted", "saas"] = "self_hosted"
    billing_provider: Literal["mock", "stripe"] = "mock"
    billing_webhook_secret: str = "whsec_dev_change_me"
    billing_webhook_tolerance_seconds: int = 300
    stripe_secret_key: str = ""
    stripe_api_url: str = "https://api.stripe.com/v1"
    billing_success_url: str = "http://localhost:3000/settings?billing=success"
    billing_cancel_url: str = "http://localhost:3000/settings?billing=cancel"
    billing_portal_return_url: str = "http://localhost:3000/settings"
    default_plan_code: str = "pro"
    trial_days: int = 14
    billing_enforcement: bool = False

    @property
    def is_saas(self) -> bool:
        return self.deployment_mode == "saas"

    @property
    def media_storage_label(self) -> str:
        """Human-readable storage backend shown by the settings API."""

        if self.storage_provider == "supabase":
            return f"supabase://{self.supabase_storage_bucket}"
        return str(self.media_root)

    @field_validator("database_url")
    @classmethod
    def _normalize_database_url(cls, value: str) -> str:
        return normalize_asyncpg_url(value)

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                return json.loads(text)
            return [item.strip() for item in text.split(",") if item.strip()]
        return value

    @model_validator(mode="after")
    def _require_storage_settings(self) -> Settings:
        if self.storage_provider == "supabase":
            missing = [
                name
                for name, value in (
                    ("GRUPORA_SUPABASE_URL", self.supabase_url),
                    ("GRUPORA_SUPABASE_SERVICE_ROLE_KEY", self.supabase_service_role_key),
                    ("GRUPORA_SUPABASE_STORAGE_BUCKET", self.supabase_storage_bucket),
                )
                if not value.strip()
            ]
            if missing:
                raise ValueError("GRUPORA_STORAGE_PROVIDER=supabase requires " + ", ".join(missing))
        return self

    @model_validator(mode="after")
    def _refuse_insecure_secrets(self) -> Settings:
        """Refuse placeholder credentials in production or SaaS deployments."""
        if self.environment != "production" and not self.is_saas:
            return self

        secret_key = self.secret_key.strip()
        if (
            not secret_key
            or secret_key == DEFAULT_SECRET_KEY
            or len(secret_key) < MIN_SECRET_KEY_LENGTH
        ):
            raise ValueError(
                "GRUPORA_SECRET_KEY must be a unique, non-default secret of at least "
                f"{MIN_SECRET_KEY_LENGTH} characters in production or SaaS deployments; "
                "generate one with: openssl rand -hex 32"
            )

        if self.billing_provider == "stripe" and (
            not self.billing_webhook_secret.strip()
            or self.billing_webhook_secret.startswith("whsec_dev")
        ):
            raise ValueError(
                "GRUPORA_BILLING_WEBHOOK_SECRET must be a real Stripe webhook secret "
                "when GRUPORA_BILLING_PROVIDER=stripe in production or SaaS deployments"
            )

        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
