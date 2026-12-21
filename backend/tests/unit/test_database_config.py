from __future__ import annotations

from app.core.config.settings import settings
from app.core.database.session import build_engine_kwargs, serverless_pooling_enabled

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


def test_auto_pool_mode_follows_the_runtime(monkeypatch) -> None:
    monkeypatch.setattr(settings, "database_pool_mode", "auto")
    monkeypatch.delenv("VERCEL", raising=False)
    assert serverless_pooling_enabled() is False

    monkeypatch.setenv("VERCEL", "1")
    assert serverless_pooling_enabled() is True

    monkeypatch.setattr(settings, "database_pool_mode", "standard")
    assert serverless_pooling_enabled() is False
