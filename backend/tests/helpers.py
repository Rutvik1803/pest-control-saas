"""Shared test helpers: building businesses and users directly in the database, and logging in."""
import random
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.security import hash_password

PASSWORD = "correct horse battery"


def dsn(url: str) -> str:
    """SQLAlchemy URLs say 'postgresql+psycopg://', plain psycopg wants 'postgresql://'."""
    return url.replace("postgresql+psycopg", "postgresql", 1)


class World:
    """Businesses and users created for one test, deleted afterwards (as the table owner)."""

    def __init__(self, owner_conn):
        self.owner = owner_conn
        self.business_ids = []

    def business(self):
        business_id = self.owner.execute(
            "INSERT INTO businesses (name) VALUES (%s) RETURNING id", (f"test-{uuid.uuid4().hex[:8]}",)
        ).fetchone()[0]
        self.business_ids.append(business_id)
        return business_id

    def user(self, business_id, role="owner", password=PASSWORD, active=True):
        phone = "9" + "".join(random.choices("0123456789", k=9))
        user_id = self.owner.execute(
            "INSERT INTO users (business_id, name, phone, password_hash, role, is_active) "
            "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
            (business_id, f"User {phone[-4:]}", phone, hash_password(password), role, active),
        ).fetchone()[0]
        return {"id": user_id, "phone": phone, "business_id": business_id}

    def customer(self, business_id, name):
        self.owner.execute(
            "INSERT INTO customers (business_id, name, phone) VALUES (%s, %s, '0000000000')",
            (business_id, name),
        )

    # Every table with a business_id, children before parents. Add new tables here as they are created.
    BUSINESS_TABLES = ("reminders", "invoices", "job_photos", "job_items", "payout_items", "jobs", "payouts", "services",
                       "customers", "audit_log", "push_subscriptions", "users")

    def cleanup(self):
        # Deleting users also deletes their sessions (ON DELETE CASCADE).
        for table in self.BUSINESS_TABLES:
            self.owner.execute(f"DELETE FROM {table} WHERE business_id = ANY(%s)", (self.business_ids,))
        self.owner.execute("DELETE FROM businesses WHERE id = ANY(%s)", (self.business_ids,))


def login(client, user, password=PASSWORD, **kwargs):
    return client.post("/auth/login", json={"phone": user["phone"], "password": password}, **kwargs)


def session_count(owner_conn, user):
    return owner_conn.execute("SELECT count(*) FROM sessions WHERE user_id = %s", (user["id"],)).fetchone()[0]


def random_phone():
    return "7" + "".join(random.choices("0123456789", k=9))


def logged_in(world, business=None, role="owner"):
    """Returns (client, user, business_id) for a freshly created, logged-in user."""
    business = business or world.business()
    user = world.user(business, role=role)
    client = TestClient(app)
    assert login(client, user).status_code == 200
    return client, user, business
