from functools import lru_cache

from sqlalchemy import Engine, create_engine

from app.config import settings


@lru_cache
def get_engine() -> Engine:
    """The app's connection pool. Always connects as the limited `app_user` role."""
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL is not set (see backend/.env.example).")
    return create_engine(settings.database_url, pool_pre_ping=True)
