"""invoice counter and payment consistency rules

Revision ID: 0005
Revises: 0004
"""
from pathlib import Path

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0005_invoicing.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_unpaid_has_no_payment")
    op.execute("ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_paid_consistent")
    op.execute("ALTER TABLE businesses DROP COLUMN IF EXISTS invoice_seq")
