"""Changing your own password, the owner resetting a team member's, and the admin command."""
import builtins
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app import passwords
from app.config import settings
from app.main import app
from app.security import password_problem
from tests.helpers import PASSWORD, logged_in, login, random_phone
from tests.shop import Shop

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")

NEW = "a-brand-new-passphrase"


def change(client, current=PASSWORD, new=NEW, **kw):
    return client.post("/auth/change-password", json={"current_password": current, "new_password": new}, **kw)


def can_log_in(user, password):
    return login(TestClient(app), user, password=password).status_code == 200


# --- changing my own password -----------------------------------------------------------------------------------------

def test_changing_the_password_works_and_the_old_one_stops_working(world):
    client, user, _ = logged_in(world)
    response = change(client)
    assert response.status_code == 200 and response.json() == {"status": "password changed"}
    assert can_log_in(user, NEW) and not can_log_in(user, PASSWORD)


def test_changing_the_password_ends_other_logins_but_keeps_this_one(world):
    client, user, _ = logged_in(world)
    phone, laptop = TestClient(app), TestClient(app)
    login(phone, user)
    login(laptop, user)
    assert change(client).status_code == 200
    assert client.get("/auth/me").status_code == 200                      # the device I used stays logged in
    assert phone.get("/auth/me").status_code == 401 and laptop.get("/auth/me").status_code == 401   # all the others are out


def test_the_change_is_recorded_and_stores_when_it_happened(world, owner):
    client, user, business = logged_in(world)
    change(client)
    assert owner.execute("SELECT password_changed_at IS NOT NULL FROM users WHERE id = %s", (user["id"],)).fetchone()[0] is True
    row = owner.execute("SELECT action, entity, entity_id, detail FROM audit_log WHERE business_id = %s AND action = 'password_changed'", (business,)).fetchone()
    assert row == ("password_changed", "user", user["id"], {})              # never the password itself


def test_a_wrong_current_password_is_refused_and_changes_nothing(world):
    client, user, _ = logged_in(world)
    response = change(client, current="not the password")
    assert response.status_code == 400 and response.json() == {"detail": "The current password is incorrect."}
    assert can_log_in(user, PASSWORD)


def test_guessing_the_current_password_counts_toward_the_same_lockout(world, owner):
    """A thief with a stolen session must not be able to guess the current password without limit."""
    client, user, business = logged_in(world)
    for _ in range(settings.max_failed_logins):
        assert change(client, current="wrong wrong wrong").status_code == 400
    assert change(client).status_code == 400                               # now locked: even the right password is refused
    assert not can_log_in(user, PASSWORD)                                  # and the account cannot log in either
    actions = [r[0] for r in owner.execute("SELECT action FROM audit_log WHERE business_id = %s ORDER BY id", (business,)).fetchall()]
    assert actions.count("password_change_failed") == settings.max_failed_logins and actions.count("account_locked") == 1


@pytest.mark.parametrize("bad, fragment", [
    (PASSWORD, "different"), ("aaaaaaaaaaaa", "too simple"), ("password123", "too common"), ("PassWord1234", "too common"),
    ("pestcontrol", "too common"), ("x9" + "{phone}" + "zz", "phone number"),
])
def test_weak_new_passwords_are_refused(world, bad, fragment):
    client, user, _ = logged_in(world)
    bad = bad.replace("{phone}", user["phone"])
    response = change(client, new=bad)
    assert response.status_code == 422 and fragment in response.json()["detail"]
    assert can_log_in(user, PASSWORD)


@pytest.mark.parametrize("bad", ["short", "", "x" * 201, None, 12345678901234])
def test_badly_shaped_new_passwords_are_refused(world, bad):
    client, _, _ = logged_in(world)
    assert change(client, new=bad).status_code == 422


def test_changing_a_password_needs_a_login_and_refuses_a_foreign_origin(world):
    assert change(TestClient(app)).status_code == 401
    client, user, _ = logged_in(world)
    assert change(client, headers={"Origin": "https://evil.example"}).status_code == 403
    assert can_log_in(user, PASSWORD)


def test_every_role_can_change_their_own_password(world):
    business = world.business()
    for role in ("owner", "staff", "technician"):
        client, user, _ = logged_in(world, business, role=role)
        assert change(client).status_code == 200 and can_log_in(user, NEW)


def test_the_password_rules_themselves():
    assert password_problem("a-perfectly-fine-one", phone="9876543210") is None
    assert "phone" in password_problem("zz9876543210zz", phone="9876543210")
    assert password_problem("short-number-12", phone="12345") is None     # a phone fragment that short is not meaningful


# --- the owner resetting a team member's password ------------------------------------------------------------------------

def make_member(boss, role="technician"):
    phone = random_phone()
    r = boss.post("/users", json={"name": "Member", "phone": phone, "password": "the-first-passphrase", "role": role})
    assert r.status_code == 201, r.text
    return {"id": r.json()["id"], "phone": phone}


def test_the_owner_can_reset_a_team_members_password(world, owner):
    boss, _, business = logged_in(world)
    member = make_member(boss)
    session = TestClient(app)
    assert login(session, member, password="the-first-passphrase").status_code == 200
    response = boss.post(f"/users/{member['id']}/reset-password", json={"new_password": NEW})
    assert response.status_code == 200 and response.json() == {"status": "password reset"}
    assert session.get("/auth/me").status_code == 401                      # logged out everywhere
    assert can_log_in(member, NEW) and not can_log_in(member, "the-first-passphrase")
    row = owner.execute("SELECT action, entity_id, detail FROM audit_log WHERE business_id = %s AND action = 'password_reset'", (business,)).fetchone()
    assert row == ("password_reset", member["id"], {})


def test_a_reset_also_clears_a_lockout(world, owner):
    boss, _, _ = logged_in(world)
    member = make_member(boss)
    for _ in range(settings.max_failed_logins):
        login(TestClient(app), member, password="wrong wrong wrong")
    assert not can_log_in(member, "the-first-passphrase")                  # locked
    boss.post(f"/users/{member['id']}/reset-password", json={"new_password": NEW})
    assert can_log_in(member, NEW)


@pytest.mark.parametrize("role", ["staff", "technician"])
def test_only_the_owner_can_reset_passwords(world, role):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    member = make_member(boss)
    client, _, _ = logged_in(world, business, role=role)
    assert client.post(f"/users/{member['id']}/reset-password", json={"new_password": NEW}).status_code == 403
    assert can_log_in(member, "the-first-passphrase")


def test_an_owner_cannot_be_reset_through_the_api(world):
    business = world.business()
    boss, me, _ = logged_in(world, business)
    other_owner = world.user(business, role="owner")
    for target in (me["id"], other_owner["id"]):
        response = boss.post(f"/users/{target}/reset-password", json={"new_password": NEW})
        assert response.status_code == 400 and "own password" in response.json()["detail"]
    assert can_log_in(other_owner, PASSWORD)


def test_one_business_cannot_reset_anothers_team(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    victim = make_member(boss_b)
    missing = boss_a.post("/users/999999999/reset-password", json={"new_password": NEW})
    attack = boss_a.post(f"/users/{victim['id']}/reset-password", json={"new_password": NEW})
    assert attack.status_code == missing.status_code == 404 and attack.json() == missing.json()
    assert can_log_in(victim, "the-first-passphrase")


@pytest.mark.parametrize("bad", ["short", "aaaaaaaaaaaa", "password123", None, ""])
def test_a_reset_enforces_the_same_password_rules(world, bad):
    boss, _, _ = logged_in(world)
    member = make_member(boss)
    assert boss.post(f"/users/{member['id']}/reset-password", json={"new_password": bad}).status_code == 422
    assert can_log_in(member, "the-first-passphrase")


def test_reset_needs_a_login_refuses_a_foreign_origin_and_bad_ids(world):
    boss, _, _ = logged_in(world)
    member = make_member(boss)
    assert TestClient(app).post(f"/users/{member['id']}/reset-password", json={"new_password": NEW}).status_code == 401
    assert boss.post(f"/users/{member['id']}/reset-password", json={"new_password": NEW}, headers={"Origin": "https://evil.example"}).status_code == 403
    for bad in ("abc", "0", "-1"):
        assert boss.post(f"/users/{bad}/reset-password", json={"new_password": NEW}).status_code == 422


def test_new_team_members_must_have_a_proper_password_too(world):
    boss, _, _ = logged_in(world)
    for weak in ("password123", "aaaaaaaaaaaa"):
        r = boss.post("/users", json={"name": "W", "phone": random_phone(), "password": weak, "role": "staff"})
        assert r.status_code == 422


# --- the admin command for a locked-out owner ---------------------------------------------------------------------------------

def test_the_admin_command_sets_a_password_clears_the_lock_and_ends_sessions(world, owner, monkeypatch):
    client, user, business = logged_in(world)
    for _ in range(settings.max_failed_logins):
        login(TestClient(app), user, password="wrong wrong wrong")
    answers = iter([user["phone"]])
    monkeypatch.setattr(builtins, "input", lambda prompt="": next(answers))
    monkeypatch.setattr(passwords, "__name__", passwords.__name__)  # (keeps the import used)
    from app import reset_password as command
    monkeypatch.setattr(command, "getpass", lambda prompt="": NEW)
    assert command.main() == 0
    assert client.get("/auth/me").status_code == 401                       # old sessions ended
    assert can_log_in(user, NEW)                                           # lock cleared, new password works
    assert owner.execute("SELECT action FROM audit_log WHERE business_id = %s AND action = 'password_reset_by_admin'", (business,)).fetchone()


def test_the_admin_command_refuses_a_weak_password_and_an_unknown_phone(world, monkeypatch):
    user = world.user(world.business())
    from app import reset_password as command
    monkeypatch.setattr(builtins, "input", lambda prompt="": user["phone"])
    monkeypatch.setattr(command, "getpass", lambda prompt="": "password123")
    assert command.main() == 1 and can_log_in(user, PASSWORD)
    monkeypatch.setattr(builtins, "input", lambda prompt="": "0000099999")
    monkeypatch.setattr(command, "getpass", lambda prompt="": NEW)
    assert command.main() == 1
