from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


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

    secret_key: str = "dev-secret-change-me-in-production-please-0123456789"
    access_token_expire_minutes: int = 60 * 24 * 7
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000"]

    media_root: Path = Path("storage/media")
    media_max_bytes: int = 10 * 1024 * 1024

    scheduler_enabled: bool = True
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

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                return json.loads(text)
            return [item.strip() for item in text.split(",") if item.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
