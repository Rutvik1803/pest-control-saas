"""Login, sessions, lockout, and the tenant-scoped database connection."""
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.auth import COOKIE_NAME, LOGIN_ERROR, require_role, revoke_all_sessions, router as auth_router, tenant_db
from app.config import settings
from app.db import get_engine
from app.main import app
from tests.helpers import login, session_count

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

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


# --- hostile input: must be refused cleanly, never a 500 -------------------------------------------

def test_a_nul_character_in_the_phone_is_a_clean_422(client):
    response = client.post("/auth/login", json={"phone": "12345\u000067890", "password": "whatever-123"})
    assert response.status_code == 422


def test_a_nul_character_in_the_password_is_just_a_wrong_password(client, world):
    user = world.user(world.business())
    assert login(client, user, password="abc\u0000def-ghijk").status_code == 401


def test_a_database_data_error_becomes_a_clean_422_not_a_500():
    """The safety net in main.py: whatever the database refuses must not surface as a 500 or leak details."""
    import asyncio

    from sqlalchemy.exc import DataError

    from app.main import database_rejected_the_value

    response = asyncio.run(database_rejected_the_value(None, DataError("stmt", {}, Exception("secret detail"))))
    assert response.status_code == 422
    assert b"secret" not in response.body and b"stmt" not in response.body
