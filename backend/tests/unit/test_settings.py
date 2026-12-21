from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config.settings import DEFAULT_SECRET_KEY, Settings

STRONG_SECRET = "8f4c2a1e9b7d6c5f0a3e8d1b4c7f2a5e"


def make_settings(**overrides: object) -> Settings:
    """Build Settings in isolation from the local .env file."""
    return Settings(_env_file=None, **overrides)


def test_default_secret_key_is_rejected_in_production() -> None:
    with pytest.raises(ValidationError, match="GRUPORA_SECRET_KEY"):
        make_settings(environment="production", secret_key=DEFAULT_SECRET_KEY)


def test_default_secret_key_is_accepted_in_development() -> None:
    config = make_settings(environment="development", secret_key=DEFAULT_SECRET_KEY)
    assert config.secret_key == DEFAULT_SECRET_KEY


@pytest.mark.parametrize("secret_key", ["", "   ", "too-short-secret"])
def test_weak_secret_key_is_rejected_in_production(secret_key: str) -> None:
    with pytest.raises(ValidationError, match="GRUPORA_SECRET_KEY"):
        make_settings(environment="production", secret_key=secret_key)


def test_strong_secret_key_is_accepted_in_production() -> None:
    config = make_settings(environment="production", secret_key=STRONG_SECRET)
    assert config.secret_key == STRONG_SECRET


def test_default_secret_key_is_rejected_in_saas_deployment() -> None:
    with pytest.raises(ValidationError, match="GRUPORA_SECRET_KEY"):
        make_settings(
            environment="development",
            deployment_mode="saas",
            secret_key=DEFAULT_SECRET_KEY,
        )


def test_trivial_stripe_webhook_secret_is_rejected_in_production() -> None:
    with pytest.raises(ValidationError, match="GRUPORA_BILLING_WEBHOOK_SECRET"):
        make_settings(
            environment="production",
            secret_key=STRONG_SECRET,
            billing_provider="stripe",
            billing_webhook_secret="whsec_dev_change_me",
        )


def test_trivial_webhook_secret_is_ignored_without_stripe() -> None:
    config = make_settings(
        environment="production",
        secret_key=STRONG_SECRET,
        billing_provider="mock",
        billing_webhook_secret="whsec_dev_change_me",
    )
    assert config.billing_provider == "mock"


def test_real_stripe_webhook_secret_is_accepted_in_production() -> None:
    config = make_settings(
        environment="production",
        secret_key=STRONG_SECRET,
        billing_provider="stripe",
        billing_webhook_secret="whsec_9d8f7a6b5c4d3e2f1a0b",
    )
    assert config.billing_provider == "stripe"


def test_supabase_storage_requires_credentials() -> None:
    with pytest.raises(ValidationError, match="GRUPORA_SUPABASE_URL"):
        make_settings(storage_provider="supabase")


def test_supabase_storage_accepts_a_complete_configuration() -> None:
    config = make_settings(
        storage_provider="supabase",
        supabase_url="https://project.supabase.co",
        supabase_service_role_key="secret",
        supabase_storage_bucket="media",
    )
    assert config.media_storage_label == "supabase://media"


def test_local_storage_label_is_the_media_root() -> None:
    config = make_settings(media_root="/srv/grupora/media")
    assert config.media_storage_label == "/srv/grupora/media"
