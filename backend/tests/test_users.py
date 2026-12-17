"""Team management. `users` has no row-level security, so these tests are what proves that one
business's owner cannot see or change another business's team."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import logged_in, login, random_phone, session_count

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

STRONG = "a-long-password"


def new_member(**overrides):
    return {"name": "Ramesh Patel", "phone": random_phone(), "password": STRONG, "role": "technician", **overrides}


def is_active(owner, user_id):
    return owner.execute("SELECT is_active FROM users WHERE id = %s", (user_id,)).fetchone()[0]


# --- adding people ------------------------------------------------------------------------------

def test_owner_adds_a_technician_who_can_then_log_in(world, owner):
    boss, _, business = logged_in(world)
    payload = new_member()
    response = boss.post("/users", json=payload)
    assert response.status_code == 201
    body = response.json()
    assert body["role"] == "technician" and body["is_active"] is True and body["phone"] == payload["phone"]
    assert "password" not in response.text and "hash" not in response.text

    stored = owner.execute("SELECT business_id, password_hash FROM users WHERE id = %s", (body["id"],)).fetchone()
    assert stored[0] == business
    assert stored[1].startswith("$argon2")  # hashed, never the password itself

    technician = TestClient(app)
    assert technician.post("/auth/login", json={"phone": payload["phone"], "password": STRONG}).status_code == 200
    assert technician.get("/auth/me").json()["role"] == "technician"


def test_the_new_member_always_joins_the_owners_own_business(world, owner):
    """Sending another business's id in the body must not move the new user into it."""
    boss, _, business = logged_in(world)
    other_business = world.business()
    response = boss.post("/users", json=new_member(business_id=other_business))
    assert response.status_code == 201
    stored = owner.execute("SELECT business_id FROM users WHERE id = %s", (response.json()["id"],)).fetchone()[0]
    assert stored == business


def test_adding_a_member_is_audited(world, owner):
    boss, _, business = logged_in(world)
    member_id = boss.post("/users", json=new_member()).json()["id"]
    row = owner.execute(
        "SELECT action, entity, entity_id FROM audit_log WHERE business_id = %s AND action = 'user_created'",
        (business,),
    ).fetchone()
    assert row == ("user_created", "user", member_id)


@pytest.mark.parametrize("bad", [
    {"password": "short"},             # under the minimum length
    {"role": "owner"},                 # owners are never created through the API
    {"role": "admin"},
    {"phone": "abc"},
    {"phone": "123"},
    {"name": "   "},
    {"name": "bad\u0000name"},        # NUL bytes make the database fail, so they are refused up front
])
def test_bad_input_is_rejected(world, bad):
    boss, _, _ = logged_in(world)
    assert boss.post("/users", json=new_member(**bad)).status_code == 422


def test_phone_formatting_is_cleaned_up(world, owner):
    boss, _, _ = logged_in(world)
    response = boss.post("/users", json=new_member(phone="98765-43210"))
    assert response.status_code == 201
    assert response.json()["phone"] == "9876543210"


def test_a_phone_number_can_only_be_used_once_in_the_whole_system(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    payload = new_member()
    assert boss_a.post("/users", json=payload).status_code == 201
    assert boss_a.post("/users", json=new_member(phone=payload["phone"])).status_code == 409
    assert boss_b.post("/users", json=new_member(phone=payload["phone"])).status_code == 409


# --- who is allowed ---------------------------------------------------------------------------------

def test_only_owners_can_manage_the_team(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    member_id = boss.post("/users", json=new_member()).json()["id"]

    for role in ("staff", "technician"):
        client, _, _ = logged_in(world, business, role=role)
        assert client.post("/users", json=new_member()).status_code == 403
        assert client.get("/users").status_code == 403
        assert client.post(f"/users/{member_id}/deactivate").status_code == 403
        assert client.post(f"/users/{member_id}/reactivate").status_code == 403


def test_the_team_endpoints_need_a_login(world):
    anonymous = TestClient(app)
    assert anonymous.post("/users", json=new_member()).status_code == 401
    assert anonymous.get("/users").status_code == 401
    assert anonymous.post("/users/1/deactivate").status_code == 401
    assert anonymous.post("/users/1/reactivate").status_code == 401


def test_team_changes_from_a_foreign_origin_are_refused(world, owner):
    boss, _, business = logged_in(world)
    before = owner.execute("SELECT count(*) FROM users WHERE business_id = %s", (business,)).fetchone()[0]
    response = boss.post("/users", json=new_member(), headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
    after = owner.execute("SELECT count(*) FROM users WHERE business_id = %s", (business,)).fetchone()[0]
    assert after == before


# --- one business must never touch another's team -----------------------------------------------------

def test_the_list_shows_only_my_own_business(world):
    boss_a, owner_a, business_a = logged_in(world)
    boss_b, owner_b, _ = logged_in(world)
    a_member = boss_a.post("/users", json=new_member()).json()["id"]
    b_member = boss_b.post("/users", json=new_member()).json()["id"]

    ids_a = {m["id"] for m in boss_a.get("/users").json()}
    assert ids_a == {owner_a["id"], a_member}
    assert b_member not in ids_a and owner_b["id"] not in ids_a


def test_the_list_includes_people_whose_access_is_off(world):
    boss, _, _ = logged_in(world)
    member = boss.post("/users", json=new_member()).json()["id"]
    boss.post(f"/users/{member}/deactivate")
    listed = {m["id"]: m["is_active"] for m in boss.get("/users").json()}
    assert listed[member] is False


def test_an_owner_cannot_deactivate_or_reactivate_another_businesses_member(world, owner):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    active_b = boss_b.post("/users", json=new_member()).json()["id"]
    inactive_b = boss_b.post("/users", json=new_member()).json()["id"]
    boss_b.post(f"/users/{inactive_b}/deactivate")

    nonexistent = boss_a.post("/users/999999999/deactivate")
    attack_1 = boss_a.post(f"/users/{active_b}/deactivate")
    attack_2 = boss_a.post(f"/users/{inactive_b}/reactivate")

    # Same answer as for an id that doesn't exist, so ids cannot be probed.
    assert attack_1.status_code == attack_2.status_code == nonexistent.status_code == 404
    assert attack_1.json() == nonexistent.json()
    assert is_active(owner, active_b) is True       # still on
    assert is_active(owner, inactive_b) is False    # still off


# --- switching access off and on -------------------------------------------------------------------------

def test_deactivating_cuts_access_at_once_everywhere(world, owner):
    boss, _, _ = logged_in(world)
    payload = new_member()
    member = boss.post("/users", json=payload).json()["id"]

    phone, laptop = TestClient(app), TestClient(app)
    creds = {"phone": payload["phone"], "password": STRONG}
    assert phone.post("/auth/login", json=creds).status_code == 200
    assert laptop.post("/auth/login", json=creds).status_code == 200

    assert boss.post(f"/users/{member}/deactivate").status_code == 200
    assert phone.get("/auth/me").status_code == 401
    assert laptop.get("/auth/me").status_code == 401
    assert phone.post("/auth/login", json=creds).status_code == 401
    assert session_count(owner, {"id": member}) == 0


def test_reactivating_restores_access_and_clears_a_lockout(world, owner):
    boss, _, _ = logged_in(world)
    payload = new_member()
    member = boss.post("/users", json=payload).json()["id"]
    boss.post(f"/users/{member}/deactivate")
    owner.execute("UPDATE users SET locked_until = now() + interval '1 hour' WHERE id = %s", (member,))

    response = boss.post(f"/users/{member}/reactivate")
    assert response.status_code == 200 and response.json()["is_active"] is True
    creds = {"phone": payload["phone"], "password": STRONG}
    assert TestClient(app).post("/auth/login", json=creds).status_code == 200


def test_you_cannot_deactivate_yourself_or_another_owner(world, owner):
    business = world.business()
    boss, me, _ = logged_in(world, business)
    other_owner = world.user(business, role="owner")

    assert boss.post(f"/users/{me['id']}/deactivate").status_code == 400
    assert boss.post(f"/users/{other_owner['id']}/deactivate").status_code == 400
    assert is_active(owner, me["id"]) and is_active(owner, other_owner["id"])
    assert boss.get("/auth/me").status_code == 200  # still logged in


def test_switching_access_on_and_off_is_audited(world, owner):
    boss, _, business = logged_in(world)
    member = boss.post("/users", json=new_member()).json()["id"]
    boss.post(f"/users/{member}/deactivate")
    boss.post(f"/users/{member}/reactivate")
    actions = [r[0] for r in owner.execute(
        "SELECT action FROM audit_log WHERE business_id = %s AND entity_id = %s ORDER BY id", (business, member)
    ).fetchall()]
    assert actions == ["user_created", "user_deactivated", "user_reactivated"]


# --- each technician's own pay per job -----------------------------------------------------------------

def test_each_technician_can_have_a_different_pay_per_job(world, owner):
    boss, _, _ = logged_in(world)
    a = boss.post("/users", json=new_member(job_cut="400.00")).json()
    b = boss.post("/users", json=new_member(job_cut="650.50")).json()
    c = boss.post("/users", json=new_member()).json()  # not set: starts at zero
    assert (a["job_cut"], b["job_cut"], c["job_cut"]) == ("400.00", "650.50", "0.00")
    listed = {m["id"]: m["job_cut"] for m in boss.get("/users").json()}
    assert listed[a["id"]] == "400.00" and listed[b["id"]] == "650.50" and listed[c["id"]] == "0.00"
    stored = owner.execute("SELECT job_cut FROM users WHERE id = %s", (b["id"],)).fetchone()[0]
    assert str(stored) == "650.50"


def test_only_technicians_have_a_pay(world):
    boss, _, _ = logged_in(world)
    assert boss.post("/users", json=new_member(role="staff", job_cut="100")).status_code == 422
    assert boss.post("/users", json=new_member(role="staff", job_cut="0")).status_code == 201
    assert boss.post("/users", json=new_member(role="staff")).status_code == 201


@pytest.mark.parametrize("bad", ["-1", "1000000.01", "1.234", "NaN", "abc", None, 1e308])
def test_bad_pay_amounts_are_rejected(world, bad):
    boss, _, _ = logged_in(world)
    assert boss.post("/users", json=new_member(job_cut=bad)).status_code == 422
    tech = boss.post("/users", json=new_member(job_cut="100")).json()["id"]
    assert boss.patch(f"/users/{tech}/pay", json={"job_cut": bad}).status_code == 422
    assert boss.get("/users").json()[-1]["job_cut"] in ("100.00", "0.00")  # unchanged


def test_the_owner_can_change_a_technicians_pay_and_it_is_recorded(world, owner):
    boss, _, business = logged_in(world)
    tech = boss.post("/users", json=new_member(job_cut="400.00")).json()["id"]
    response = boss.patch(f"/users/{tech}/pay", json={"job_cut": "575.25"})
    assert response.status_code == 200 and response.json()["job_cut"] == "575.25"
    detail = owner.execute("SELECT detail FROM audit_log WHERE business_id = %s AND action = 'technician_pay_changed'",
                           (business,)).fetchone()[0]
    assert detail == {"from": "400.00", "to": "575.25"}


def test_pay_can_only_be_set_for_technicians(world):
    boss, me, _ = logged_in(world)
    staff = boss.post("/users", json=new_member(role="staff")).json()["id"]
    assert boss.patch(f"/users/{staff}/pay", json={"job_cut": "100"}).status_code == 400
    assert boss.patch(f"/users/{me['id']}/pay", json={"job_cut": "100"}).status_code == 400


def test_only_the_owner_can_see_or_change_pay(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    tech = boss.post("/users", json=new_member(job_cut="400.00")).json()["id"]
    for role in ("staff", "technician"):
        client, _, _ = logged_in(world, business, role=role)
        assert client.patch(f"/users/{tech}/pay", json={"job_cut": "1"}).status_code == 403
        assert client.get("/users").status_code == 403  # the only place pay is shown
    assert boss.get("/users").json()[-1]["job_cut"] in ("400.00", "0.00")


def test_one_business_cannot_change_anothers_technician_pay(world, owner):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    victim = boss_b.post("/users", json=new_member(job_cut="400.00")).json()["id"]
    missing = boss_a.patch("/users/999999999/pay", json={"job_cut": "1"})
    attack = boss_a.patch(f"/users/{victim}/pay", json={"job_cut": "1"})
    assert attack.status_code == missing.status_code == 404 and attack.json() == missing.json()
    assert str(owner.execute("SELECT job_cut FROM users WHERE id = %s", (victim,)).fetchone()[0]) == "400.00"


def test_pay_changes_from_a_foreign_origin_are_refused(world):
    boss, _, _ = logged_in(world)
    tech = boss.post("/users", json=new_member(job_cut="400.00")).json()["id"]
    response = boss.patch(f"/users/{tech}/pay", json={"job_cut": "1"}, headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
