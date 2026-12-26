"""push subscriptions (notifications to a phone)

Revision ID: 0010
Revises: 0009
"""
from pathlib import Path

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0010_push_subscriptions.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS push_subscriptions")
