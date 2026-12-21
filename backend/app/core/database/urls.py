"""Connection-string helpers shared by the API and Alembic."""

from __future__ import annotations

from sqlalchemy.engine import make_url


def normalize_asyncpg_url(database_url: str) -> str:
    """Translate libpq-style ``sslmode`` into the ``ssl`` argument asyncpg accepts.

    asyncpg parses ``sslmode`` only when it parses a DSN itself. SQLAlchemy
    passes every URL query parameter as a keyword to ``asyncpg.connect()``,
    whose parameter is named ``ssl``; leaving ``sslmode`` in place raises
    ``TypeError: connect() got an unexpected keyword argument 'sslmode'``.
    """

    try:
        url = make_url(database_url)
    except Exception:
        # Not a URL we can parse: let the engine report its own error.
        return database_url

    if "sslmode" not in url.query:
        return database_url

    query = dict(url.query)
    sslmode = query.pop("sslmode")
    query.setdefault("ssl", sslmode)
    return url.set(query=query).render_as_string(hide_password=False)
