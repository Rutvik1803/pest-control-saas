"""initial schema

Revision ID: 0001
Revises:
"""
from pathlib import Path

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0001_initial_schema.sql"


def upgrade() -> None:
    # Send the file to the database driver untouched. SQLAlchemy's helpers would treat the
    # %I in our format() calls as placeholders. A plain cursor with no parameters does not.
    # The whole file runs inside the migration's transaction, so a failure leaves nothing behind.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    # Dropping the tables also drops their row-level security policies and grants.
    # The app_user role is cluster-wide, so it is left in place.
    for table in [
        "audit_log", "reminders", "invoices", "job_photos", "job_items",
        "jobs", "services", "customers", "users", "businesses",
    ]:
        op.execute(f"DROP TABLE IF EXISTS {table} CASCADE")
