from functools import lru_cache

from sqlalchemy import Connection, Engine, create_engine, event, text

from app.config import settings


def make_engine(url: str, *, connect_timeout: int, statement_timeout_ms: int, pooler_mode: bool = False) -> Engine:
    """A connection pool that never waits forever: connecting gives up after `connect_timeout` seconds,
    and a single query is cancelled after `statement_timeout_ms`. pool_pre_ping checks a connection is
    still alive before using it, which quietly replaces connections the database dropped.

    pooler_mode is for a database reached through a connection pooler in transaction mode (serverless hosts, for
    example Neon's "-pooler" address). There a connection is shared between visitors, so nothing may be set on the
    connection itself: the query time limit is set inside every transaction instead (set_config with is_local, which ends with
    the transaction, like the business id does), and prepared statements are off (they live on one connection)."""
    if pooler_mode:
        engine = create_engine(
            url,
            pool_pre_ping=True,
            pool_timeout=10,
            connect_args={"connect_timeout": connect_timeout, "prepare_threshold": None},
        )
        limit = int(statement_timeout_ms)

        @event.listens_for(engine, "begin")
        def _limit_this_transaction(conn: Connection) -> None:
            conn.execute(text("SELECT set_config('statement_timeout', :ms, true)"), {"ms": str(limit)})  # true = this transaction only

        return engine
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
        pooler_mode=settings.db_pooler_mode,
    )
