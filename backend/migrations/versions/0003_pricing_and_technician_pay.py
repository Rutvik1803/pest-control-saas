"""pricing limits and per-technician pay

Revision ID: 0003
Revises: 0002
"""
from pathlib import Path

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0003_pricing_and_technician_pay.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("ALTER TABLE job_items DROP CONSTRAINT IF EXISTS job_items_area_sane")
    op.execute("ALTER TABLE services DROP CONSTRAINT IF EXISTS services_rate_sane")
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS job_cut")
