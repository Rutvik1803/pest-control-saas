from functools import lru_cache

from sqlalchemy import Engine, create_engine

from app.config import settings


def make_engine(url: str, *, connect_timeout: int, statement_timeout_ms: int) -> Engine:
    """A connection pool that never waits forever: connecting gives up after `connect_timeout` seconds,
    and a single query is cancelled after `statement_timeout_ms`. pool_pre_ping checks a connection is
    still alive before using it, which quietly replaces connections the database dropped."""
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_timeout=10,  # waiting for a free connection from the pool
        connect_args={"connect_timeout": connect_timeout, "options": f"-c statement_timeout={statement_timeout_ms}"},
    )


@lru_cache
def get_engine() -> Engine:
    """The app's connection pool. Always connects as the limited `app_user` role."""
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL is not set (see backend/.env.example).")
    return make_engine(
        settings.database_url,
        connect_timeout=settings.db_connect_timeout_seconds,
        statement_timeout_ms=settings.db_statement_timeout_ms,
    )
