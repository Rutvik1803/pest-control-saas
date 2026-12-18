"""technician payout rules

Revision ID: 0006
Revises: 0005
"""
from pathlib import Path

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0006_payouts.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS jobs_payout_idx")
    op.execute("ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_cut_sane")
    op.execute("ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_paid_out_only_when_completed")
