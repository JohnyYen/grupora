from __future__ import annotations

from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config.settings import Settings, settings
from app.core.database.session import build_engine_kwargs, serverless_pooling_enabled
from app.core.database.urls import normalize_asyncpg_url

SESSION_POOLER = "postgresql+asyncpg://user:pass@aws-0-region.pooler.supabase.com:5432/postgres"
TRANSACTION_POOLER = "postgresql+asyncpg://user:pass@aws-0-region.pooler.supabase.com:6543/postgres"


def test_serverless_uses_one_connection_per_instance() -> None:
    kwargs = build_engine_kwargs(SESSION_POOLER, serverless=True)

    assert kwargs["pool_size"] == 1
    assert kwargs["max_overflow"] == 0
    assert kwargs["pool_pre_ping"] is True
    assert "connect_args" not in kwargs


def test_transaction_pooler_disables_prepared_statements() -> None:
    kwargs = build_engine_kwargs(TRANSACTION_POOLER, serverless=True)

    assert kwargs["connect_args"] == {
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
    }


def test_session_pooler_keeps_prepared_statements() -> None:
    kwargs = build_engine_kwargs(SESSION_POOLER, serverless=False)

    assert "connect_args" not in kwargs
    assert "pool_size" not in kwargs


def test_sqlite_keeps_its_pool() -> None:
    kwargs = build_engine_kwargs("sqlite+aiosqlite://", serverless=True)

    assert "pool_size" not in kwargs
    assert "connect_args" not in kwargs


def test_sslmode_is_translated_to_the_asyncpg_ssl_argument() -> None:
    raw = (
        "postgresql+asyncpg://postgres.abc:p%40ss@aws-0-region.pooler.supabase.com:5432/"
        "postgres?sslmode=require"
    )

    normalized = normalize_asyncpg_url(raw)

    assert "sslmode" not in normalized
    assert "ssl=require" in normalized
    assert "p%40ss" in normalized  # password stays encoded and intact


def test_ssl_argument_and_other_query_params_are_preserved() -> None:
    raw = "postgresql+asyncpg://u:p@host:5432/db?application_name=grupora&ssl=require"
    assert normalize_asyncpg_url(raw) == raw

    translated = normalize_asyncpg_url(
        "postgresql+asyncpg://u:p@host:5432/db?application_name=grupora&sslmode=require"
    )
    assert "application_name=grupora" in translated
    assert "ssl=require" in translated


def test_settings_normalize_the_database_url() -> None:
    config = Settings(
        _env_file=None,
        database_url="postgresql+asyncpg://u:p@host:5432/db?sslmode=require",
    )
    assert "sslmode" not in config.database_url
    assert "ssl=require" in config.database_url


def test_asyncpg_connect_arguments_never_include_sslmode() -> None:
    config = Settings(
        _env_file=None,
        database_url="postgresql+asyncpg://u:p@host:5432/db?sslmode=require",
    )
    engine = create_async_engine(config.database_url)

    _, connect_kwargs = engine.dialect.create_connect_args(engine.url)

    assert "sslmode" not in connect_kwargs
    assert connect_kwargs["ssl"] == "require"


def test_auto_pool_mode_follows_the_runtime(monkeypatch) -> None:
    monkeypatch.setattr(settings, "database_pool_mode", "auto")
    monkeypatch.delenv("VERCEL", raising=False)
    assert serverless_pooling_enabled() is False

    monkeypatch.setenv("VERCEL", "1")
    assert serverless_pooling_enabled() is True

    monkeypatch.setattr(settings, "database_pool_mode", "standard")
    assert serverless_pooling_enabled() is False
