from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy import event
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config.settings import running_on_serverless, settings


def serverless_pooling_enabled() -> bool:
    if settings.database_pool_mode == "serverless":
        return True
    if settings.database_pool_mode == "standard":
        return False
    return running_on_serverless()


def build_engine_kwargs(database_url: str | URL, *, serverless: bool) -> dict:
    """Pool options for the deployment shape and the connection string.

    Creating an engine does not open a connection, so importing the API never
    touches the database.
    """

    url = database_url if isinstance(database_url, URL) else make_url(database_url)
    kwargs: dict = {"pool_pre_ping": True}

    # Serverless freezes instances between requests and scales horizontally.
    # One connection per instance keeps the Supabase pooler within its limits.
    if serverless and url.get_backend_name() != "sqlite":
        kwargs.update(pool_size=1, max_overflow=0, pool_recycle=300, pool_timeout=10)

    connect_args: dict = {}
    if url.get_backend_name() == "postgresql" and url.port == 6543:
        # Supabase transaction pooler (port 6543) cannot keep prepared
        # statements across transactions; the session pooler (5432) can.
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_cache_size"] = 0
    if connect_args:
        kwargs["connect_args"] = connect_args

    return kwargs


engine = create_async_engine(
    settings.database_url,
    **build_engine_kwargs(settings.database_url, serverless=serverless_pooling_enabled()),
)

if engine.dialect.name == "sqlite":

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _record) -> None:
        """SQLite ignores foreign keys unless the pragma is set on every connection."""

        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionFactory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionFactory() as session:
        yield session
