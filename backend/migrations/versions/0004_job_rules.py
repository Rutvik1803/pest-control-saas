"""job notes and consistency rules

Revision ID: 0004
Revises: 0003
"""
from pathlib import Path

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0004_job_rules.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    for name in ("jobs_completed_matches_time", "jobs_scheduled_needs_date_and_technician",
                 "jobs_completion_notes_len", "jobs_notes_len"):
        op.execute(f"ALTER TABLE jobs DROP CONSTRAINT IF EXISTS {name}")
    op.execute("ALTER TABLE jobs DROP COLUMN IF EXISTS completion_notes")
