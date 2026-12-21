"""whatsapp reminders

Revision ID: 0008
Revises: 0007
"""
from pathlib import Path

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0008_reminders.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS reminders_one_per_job_kind")
    op.execute("ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_pending_unhandled")
    op.execute("ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_sent_has_time")
    op.execute("ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_handled_by_fk")
    op.execute("ALTER TABLE reminders DROP COLUMN IF EXISTS handled_by")
    op.execute("ALTER TABLE customers DROP COLUMN IF EXISTS whatsapp_opt_out")
