"""photos, password changes, customer erasure, payment reminder

Revision ID: 0009
Revises: 0008
"""
from pathlib import Path

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

SQL_FILE = Path(__file__).resolve().parent.parent / "sql" / "0009_finish_backend.sql"


def upgrade() -> None:
    # Plain cursor, no parameters: see 0001 for why.
    with op.get_bind().connection.cursor() as cursor:
        cursor.execute(SQL_FILE.read_text())


def downgrade() -> None:
    op.execute("DELETE FROM reminders WHERE kind = 'payment_due'")  # the old rule would refuse them
    op.execute("ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_kind_check")
    op.execute("ALTER TABLE reminders ADD CONSTRAINT reminders_kind_check "
               "CHECK (kind IN ('job_confirmation', 'followup', 'warranty_expiry'))")
    op.execute("ALTER TABLE customers DROP COLUMN IF EXISTS anonymized_at")
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS password_changed_at")
    op.execute("ALTER TABLE job_photos DROP CONSTRAINT IF EXISTS job_photos_key_unique")
    op.execute("ALTER TABLE job_photos DROP CONSTRAINT IF EXISTS job_photos_uploaded_by_fk")
    for column in ("height", "width", "size_bytes", "content_type", "uploaded_by"):
        op.execute(f"ALTER TABLE job_photos DROP COLUMN IF EXISTS {column}")
