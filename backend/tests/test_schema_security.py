"""Tenant isolation and database security tests.

These run against the real local Postgres (docker compose up -d db, then alembic upgrade head).
They connect as `app_user` exactly like the running app will, so they prove that the DATABASE,
not just our Python code, keeps one business away from another's data.
"""
import uuid
from contextlib import contextmanager

import psycopg
import pytest
from psycopg import errors

from app.config import settings


def _dsn(url: str) -> str:
    # SQLAlchemy URLs say "postgresql+psycopg://", plain psycopg wants "postgresql://".
    return url.replace("postgresql+psycopg", "postgresql", 1)


pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


@contextmanager
def app_conn(business_id):
    """A connection as the limited app role, scoped to one business like a real request."""
    with psycopg.connect(_dsn(settings.database_url)) as conn:
        if business_id is not None:
            conn.execute("SELECT set_config('app.business_id', %s, true)", (str(business_id),))
        yield conn
        conn.rollback()  # nothing a test does through this connection is ever kept


@pytest.fixture
def two_businesses():
    """Two businesses, one customer each, created as the owner (who bypasses row-level security)."""
    tag = uuid.uuid4().hex[:8]
    with psycopg.connect(_dsn(settings.migration_database_url), autocommit=True) as owner:
        ids = {}
        for key in ("a", "b"):
            business_id = owner.execute(
                "INSERT INTO businesses (name) VALUES (%s) RETURNING id", (f"test-{key}-{tag}",)
            ).fetchone()[0]
            customer_id = owner.execute(
                "INSERT INTO customers (business_id, name, phone) VALUES (%s, %s, %s) RETURNING id",
                (business_id, f"Customer {key.upper()}", "0000000000"),
            ).fetchone()[0]
            ids[key] = business_id
            ids[f"customer_{key}"] = customer_id
        try:
            yield ids
        finally:
            business_ids = [ids["a"], ids["b"]]
            for table in ("audit_log", "reminders", "invoices", "job_photos", "job_items",
                          "jobs", "services", "customers", "users"):
                owner.execute(f"DELETE FROM {table} WHERE business_id = ANY(%s)", (business_ids,))
            owner.execute("DELETE FROM businesses WHERE id = ANY(%s)", (business_ids,))


def test_each_business_sees_only_its_own_customers(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        rows = conn.execute("SELECT id FROM customers").fetchall()
    assert rows == [(two_businesses["customer_a"],)]

    with app_conn(two_businesses["b"]) as conn:
        rows = conn.execute("SELECT id FROM customers").fetchall()
    assert rows == [(two_businesses["customer_b"],)]


def test_no_business_set_means_no_rows(two_businesses):
    """If the app ever forgets to set the business, it must see nothing (fail closed)."""
    with app_conn(None) as conn:
        assert conn.execute("SELECT count(*) FROM customers").fetchone()[0] == 0


def test_cannot_read_another_business_by_id(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        row = conn.execute(
            "SELECT id FROM customers WHERE id = %s", (two_businesses["customer_b"],)
        ).fetchone()
    assert row is None


def test_cannot_insert_a_row_for_another_business(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute(
                "INSERT INTO customers (business_id, name, phone) VALUES (%s, 'Sneaky', '1')",
                (two_businesses["b"],),
            )


def test_cannot_update_another_business_row(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        cur = conn.execute(
            "UPDATE customers SET name = 'hacked' WHERE id = %s", (two_businesses["customer_b"],)
        )
        assert cur.rowcount == 0


def test_cannot_delete_another_business_row(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        cur = conn.execute(
            "DELETE FROM customers WHERE id = %s", (two_businesses["customer_b"],)
        )
        assert cur.rowcount == 0


def test_job_cannot_point_at_another_business_customer(two_businesses):
    """Composite foreign key: even a correctly scoped insert can't link across businesses."""
    with app_conn(two_businesses["a"]) as conn:
        with pytest.raises(errors.ForeignKeyViolation):
            conn.execute(
                "INSERT INTO jobs (business_id, customer_id) VALUES (%s, %s)",
                (two_businesses["a"], two_businesses["customer_b"]),
            )


def test_audit_log_can_be_added_to(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        conn.execute(
            "INSERT INTO audit_log (business_id, action) VALUES (%s, 'test_event')",
            (two_businesses["a"],),
        )


def test_audit_log_cannot_be_edited_or_deleted(two_businesses):
    with app_conn(two_businesses["a"]) as conn:
        conn.execute(
            "INSERT INTO audit_log (business_id, action) VALUES (%s, 'test_event')",
            (two_businesses["a"],),
        )
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute("UPDATE audit_log SET action = 'tampered'")
    with app_conn(two_businesses["a"]) as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute("DELETE FROM audit_log")


def test_app_role_is_not_privileged():
    with app_conn(None) as conn:
        is_super, bypass = conn.execute(
            "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"
        ).fetchone()
    assert (is_super, bypass) == (False, False)


def test_app_role_cannot_touch_migration_bookkeeping():
    with app_conn(None) as conn:
        with pytest.raises(errors.InsufficientPrivilege):
            conn.execute("SELECT * FROM alembic_version")


def test_every_table_with_business_id_has_forced_row_level_security():
    """Guardrail for the future: add a business table without row-level security and this fails.
    `users` is the one deliberate exception (login must look a user up before it knows the business)."""
    with psycopg.connect(_dsn(settings.migration_database_url)) as owner:
        unprotected = owner.execute(
            """
            SELECT c.relname
            FROM pg_class c
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'business_id' AND NOT a.attisdropped
            WHERE c.relkind = 'r'
              AND c.relnamespace = 'public'::regnamespace
              AND c.relname <> 'users'
              AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
            """
        ).fetchall()
    assert unprotected == []


def test_test_cleanup_knows_every_table_that_has_a_business_id():
    """If a new business table is added and the test cleanup doesn't know it, every test would start
    failing at tear-down and leave junk behind. Fail loudly, with the fix, instead."""
    from tests.helpers import World

    with psycopg.connect(_dsn(settings.migration_database_url)) as owner:
        tables = {r[0] for r in owner.execute(
            """
            SELECT c.relname
            FROM pg_class c
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'business_id' AND NOT a.attisdropped
            WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
            """
        ).fetchall()}
    assert tables == set(World.BUSINESS_TABLES), (
        f"Update World.BUSINESS_TABLES in tests/helpers.py (children before parents). "
        f"Missing: {tables - set(World.BUSINESS_TABLES)}; extra: {set(World.BUSINESS_TABLES) - tables}")
