"""Login, sessions, lockout, and the tenant-scoped database connection."""
import random
import uuid

import psycopg
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.auth import COOKIE_NAME, LOGIN_ERROR, require_role, revoke_all_sessions, router as auth_router, tenant_db
from app.config import settings
from app.db import get_engine
from app.main import app
from app.security import hash_password

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

PASSWORD = "correct horse battery"


def _dsn(url: str) -> str:
    return url.replace("postgresql+psycopg", "postgresql", 1)


@pytest.fixture
def owner():
    """A connection as the table owner (bypasses row-level security). Used to set up and inspect."""
    with psycopg.connect(_dsn(settings.migration_database_url), autocommit=True) as conn:
        yield conn


class World:
    """Businesses and users created for one test, deleted afterwards."""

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

    def cleanup(self):
        # Deleting users also deletes their sessions (ON DELETE CASCADE).
        for table in ("audit_log", "customers", "users"):
            self.owner.execute(f"DELETE FROM {table} WHERE business_id = ANY(%s)", (self.business_ids,))
        self.owner.execute("DELETE FROM businesses WHERE id = ANY(%s)", (self.business_ids,))


@pytest.fixture
def world(owner):
    w = World(owner)
    try:
        yield w
    finally:
        w.cleanup()


@pytest.fixture
def client():
    return TestClient(app)


def login(client, user, password=PASSWORD, **kwargs):
    return client.post("/auth/login", json={"phone": user["phone"], "password": password}, **kwargs)


def session_count(owner, user):
    return owner.execute("SELECT count(*) FROM sessions WHERE user_id = %s", (user["id"],)).fetchone()[0]


# --- logging in ---------------------------------------------------------------------------------

def test_login_succeeds_and_sets_a_locked_down_cookie(client, world):
    user = world.user(world.business())
    response = login(client, user)
    assert response.status_code == 200
    assert response.json()["id"] == user["id"]
    assert "password" not in response.text  # never leak the hash or the password
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie


def test_wrong_password_and_unknown_phone_give_the_same_error(client, world):
    user = world.user(world.business())
    wrong_password = login(client, user, password="nope nope nope")
    unknown_phone = client.post("/auth/login", json={"phone": "0000011111", "password": "whatever"})
    assert wrong_password.status_code == unknown_phone.status_code == 401
    assert wrong_password.json() == unknown_phone.json() == {"detail": LOGIN_ERROR}


def test_failed_login_creates_no_session(client, world, owner):
    user = world.user(world.business())
    login(client, user, password="nope nope nope")
    assert session_count(owner, user) == 0
    assert COOKIE_NAME not in client.cookies


def test_inactive_user_cannot_log_in(client, world):
    user = world.user(world.business(), active=False)
    assert login(client, user).status_code == 401


def test_login_from_the_apis_own_address_is_allowed_in_development(client, world):
    """This is what the Swagger page at /docs sends, so 'Try it out' works."""
    user = world.user(world.business())
    response = login(client, user, headers={"Origin": "http://testserver"})
    assert response.status_code == 200


def test_login_from_a_foreign_origin_is_refused(client, world):
    user = world.user(world.business())
    response = login(client, user, headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
    assert COOKIE_NAME not in response.cookies


# --- lockout --------------------------------------------------------------------------------------

def test_account_locks_after_repeated_failures_and_unlocks_later(client, world, owner):
    user = world.user(world.business())
    for _ in range(settings.max_failed_logins):
        assert login(client, user, password="wrong wrong wrong").status_code == 401

    # Locked: even the CORRECT password is refused, with the same generic error.
    locked = login(client, user)
    assert locked.status_code == 401 and locked.json() == {"detail": LOGIN_ERROR}

    # Once the lock has expired the owner can log in again.
    owner.execute("UPDATE users SET locked_until = now() - interval '1 minute' WHERE id = %s", (user["id"],))
    assert login(client, user).status_code == 200


def test_a_successful_login_resets_the_failure_counter(client, world, owner):
    user = world.user(world.business())
    for _ in range(settings.max_failed_logins - 1):
        login(client, user, password="wrong wrong wrong")
    assert login(client, user).status_code == 200
    count = owner.execute("SELECT failed_login_count FROM users WHERE id = %s", (user["id"],)).fetchone()[0]
    assert count == 0


def test_failed_and_successful_logins_are_audited(client, world, owner):
    business = world.business()
    user = world.user(business)
    login(client, user, password="wrong wrong wrong")
    login(client, user)
    actions = [r[0] for r in owner.execute(
        "SELECT action FROM audit_log WHERE business_id = %s ORDER BY id", (business,)).fetchall()]
    assert actions == ["login_failed", "login_success"]


# --- sessions -------------------------------------------------------------------------------------

def test_me_needs_a_login(client):
    assert client.get("/auth/me").status_code == 401


def test_me_returns_the_logged_in_user(client, world):
    user = world.user(world.business())
    login(client, user)
    response = client.get("/auth/me")
    assert response.status_code == 200
    assert response.json()["id"] == user["id"]


def test_logout_kills_the_session_even_if_the_cookie_was_copied(client, world, owner):
    """The reason for server-side sessions: a stolen cookie must not survive logout."""
    user = world.user(world.business())
    login(client, user)
    stolen_copy = client.cookies.get(COOKIE_NAME)

    client.post("/auth/logout")
    assert session_count(owner, user) == 0

    attacker = TestClient(app)
    attacker.cookies.set(COOKIE_NAME, stolen_copy)
    assert attacker.get("/auth/me").status_code == 401


def test_the_database_stores_only_a_hash_of_the_session_token(client, world, owner):
    """If the database leaks, the stored values must not be usable as cookies."""
    user = world.user(world.business())
    login(client, user)
    token = client.cookies.get(COOKIE_NAME)
    stored = owner.execute("SELECT token_hash FROM sessions WHERE user_id = %s", (user["id"],)).fetchone()[0]
    assert stored != token

    attacker = TestClient(app)
    attacker.cookies.set(COOKIE_NAME, stored)  # using the stored value as a cookie must fail
    assert attacker.get("/auth/me").status_code == 401


def test_logging_out_on_one_device_leaves_other_devices_logged_in(world):
    user = world.user(world.business())
    phone, laptop = TestClient(app), TestClient(app)
    login(phone, user)
    login(laptop, user)
    phone.post("/auth/logout")
    assert phone.get("/auth/me").status_code == 401
    assert laptop.get("/auth/me").status_code == 200


def test_revoke_all_sessions_logs_the_user_out_everywhere(world):
    user = world.user(world.business())
    phone, laptop = TestClient(app), TestClient(app)
    login(phone, user)
    login(laptop, user)
    with get_engine().begin() as conn:
        revoke_all_sessions(conn, user["id"])
    assert phone.get("/auth/me").status_code == 401
    assert laptop.get("/auth/me").status_code == 401


def test_logout_without_a_session_is_harmless(client):
    assert client.post("/auth/logout").status_code == 200


def test_garbage_cookie_is_rejected(client):
    client.cookies.set(COOKIE_NAME, "not-a-real-session")
    assert client.get("/auth/me").status_code == 401


def test_expired_session_is_rejected_and_cleaned_up_on_next_login(client, world, owner):
    user = world.user(world.business())
    login(client, user)
    owner.execute("UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id = %s", (user["id"],))
    assert client.get("/auth/me").status_code == 401

    login(client, user)  # a fresh login removes the expired row
    assert session_count(owner, user) == 1


def test_deactivating_a_user_ends_their_session_at_once(client, world, owner):
    user = world.user(world.business())
    login(client, user)
    owner.execute("UPDATE users SET is_active = false WHERE id = %s", (user["id"],))
    assert client.get("/auth/me").status_code == 401


# --- tenant scoping and roles (a throwaway app that uses the real dependencies) -------------------

probe_app = FastAPI()
probe_app.include_router(auth_router)


@probe_app.get("/customers")
def list_customers(conn=Depends(tenant_db)):
    return [row[0] for row in conn.execute(text("SELECT name FROM customers ORDER BY id"))]


@probe_app.get("/owner-only")
def owner_only(user=Depends(require_role("owner"))):
    return {"ok": True}


def test_tenant_db_only_shows_the_logged_in_users_business(world):
    business_a, business_b = world.business(), world.business()
    world.customer(business_a, "Customer of A")
    world.customer(business_b, "Customer of B")
    user_a = world.user(business_a)

    client = TestClient(probe_app)
    login(client, user_a)
    assert client.get("/customers").json() == ["Customer of A"]

    # Asking for another business in the URL or headers changes nothing: the server ignores it.
    sneaky = client.get(f"/customers?business_id={business_b}", headers={"X-Business-Id": str(business_b)})
    assert sneaky.json() == ["Customer of A"]


def test_tenant_db_needs_a_login():
    assert TestClient(probe_app).get("/customers").status_code == 401


def test_roles_are_enforced_on_the_server(world):
    business = world.business()
    boss, tech = world.user(business, role="owner"), world.user(business, role="technician")

    boss_client, tech_client = TestClient(probe_app), TestClient(probe_app)
    login(boss_client, boss)
    login(tech_client, tech)
    assert boss_client.get("/owner-only").status_code == 200
    assert tech_client.get("/owner-only").status_code == 403
