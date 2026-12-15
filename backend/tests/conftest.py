from __future__ import annotations

import os
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config.settings import settings
from app.core.database.base import Base
from app.core.database.session import get_db
from app.main import create_app

BASE_URL = os.environ.get(
    "GRUPORA_TEST_DATABASE_URL",
    "postgresql+asyncpg://grupora:grupora@localhost:5432/grupora",
)
_url = make_url(BASE_URL)
TEST_DB = "grupora_test"
TEST_URL = _url.set(database=TEST_DB)
ADMIN_DSN = f"postgresql://{_url.username}:{_url.password}@{_url.host}:{_url.port or 5432}/postgres"


@pytest.fixture(scope="session")
async def engine() -> AsyncIterator[AsyncEngine]:
    connection = await asyncpg.connect(ADMIN_DSN)
    try:
        exists = await connection.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", TEST_DB)
        if not exists:
            await connection.execute(f'CREATE DATABASE "{TEST_DB}"')
    finally:
        await connection.close()

    settings.media_root = Path(tempfile.mkdtemp(prefix="grupora-test-media-"))
    # Pass the URL object: str(URL) masks the password in SQLAlchemy 2.1+.
    test_engine = create_async_engine(TEST_URL, pool_pre_ping=True)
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
