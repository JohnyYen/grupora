from __future__ import annotations

import os
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config.settings import settings
from app.core.database.base import Base
from app.core.database.session import get_db
from app.core.security.rate_limit import reset_rate_limits
from app.main import create_app

# SQLite is the default so the suite runs locally without Docker or Postgres.
# Point GRUPORA_TEST_DATABASE_URL at postgresql+asyncpg://user:pass@host:port/db
# to run the same tests against PostgreSQL instead.
DEFAULT_TEST_URL = "sqlite+aiosqlite://"
BASE_URL = os.environ.get("GRUPORA_TEST_DATABASE_URL", DEFAULT_TEST_URL)
_url = make_url(BASE_URL)
IS_POSTGRES = _url.get_backend_name() == "postgresql"
TEST_DB = "grupora_test"


def _enable_sqlite_foreign_keys(engine: AsyncEngine) -> None:
    """SQLite ignores foreign keys unless the pragma is set on every connection."""

    @event.listens_for(engine.sync_engine, "connect")
    def _fk_pragma(dbapi_connection, _record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> None:
    reset_rate_limits()


async def _postgres_test_url() -> URL:
    """Create the grupora_test database on the server if it does not exist yet."""

    import asyncpg

    admin_dsn = (
        f"postgresql://{_url.username}:{_url.password}@{_url.host}:{_url.port or 5432}/postgres"
    )
    connection = await asyncpg.connect(admin_dsn)
    try:
        exists = await connection.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", TEST_DB)
        if not exists:
            await connection.execute(f'CREATE DATABASE "{TEST_DB}"')
    finally:
        await connection.close()
    return _url.set(database=TEST_DB)


@pytest.fixture(scope="session")
async def engine(tmp_path_factory: pytest.TempPathFactory) -> AsyncIterator[AsyncEngine]:
    if IS_POSTGRES:
        test_url = await _postgres_test_url()
    elif _url.database:
        test_url = _url
    else:
        db_path = tmp_path_factory.mktemp("sqlite") / "grupora_test.db"
        test_url = make_url(f"sqlite+aiosqlite:///{db_path}")

    settings.media_root = Path(tempfile.mkdtemp(prefix="grupora-test-media-"))
    # Pass the URL object: str(URL) masks the password in SQLAlchemy 2.1+.
    test_engine = create_async_engine(test_url, pool_pre_ping=True)
    if test_engine.dialect.name == "sqlite":
        _enable_sqlite_foreign_keys(test_engine)
    async with test_engine.begin() as connection:
        await connection.run_sync(Base.metadata.drop_all)
        await connection.run_sync(Base.metadata.create_all)
    yield test_engine
    await test_engine.dispose()


@pytest.fixture
async def session_factory(
    engine: AsyncEngine,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    yield factory
    async with engine.begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            await connection.execute(table.delete())


@pytest.fixture
async def client(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncClient]:
    app = create_app()

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()


@pytest.fixture
async def auth(client: AsyncClient) -> dict[str, str]:
    response = await client.post(
        "/api/auth/setup",
        json={"email": "owner@example.com", "password": "supersecret1"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}
