from alembic import context
from sqlalchemy import create_engine, pool

from app.config import settings

# Migrations run as the table OWNER (pest_owner), not as the app's limited role.
if not settings.migration_database_url:
    raise RuntimeError("Set MIGRATION_DATABASE_URL in backend/.env before running migrations.")

# We write migrations as plain SQL for now, so there are no SQLAlchemy models to compare against.
target_metadata = None


def run_migrations_offline() -> None:
    context.configure(url=settings.migration_database_url, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(settings.migration_database_url, poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
