"""payout receipts

Revision ID: 0007
Revises: 0006
"""
from pathlib import Path

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0007_payout_receipts.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_paid_matches_payout")
    op.execute("ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_payout_fk")
    op.execute("ALTER TABLE jobs DROP COLUMN IF EXISTS payout_id")
    op.execute("DROP TABLE IF EXISTS payout_items")
    op.execute("DROP TABLE IF EXISTS payouts")
    op.execute("ALTER TABLE businesses DROP COLUMN IF EXISTS payout_seq")
