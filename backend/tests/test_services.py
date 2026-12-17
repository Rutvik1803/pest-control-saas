"""The price list: who can see and change prices, exact rates, and keeping businesses apart."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import logged_in

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def new_service(**overrides):
    return {"name": "Cockroach - drilling treatment", "pest_type": "cockroach", "rate_per_sqft": "2.50",
            "warranty_months": 24, **overrides}


def add(client, **overrides):
    response = client.post("/services", json=new_service(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


# --- who can do what ----------------------------------------------------------------------------------

def test_owner_manages_prices_and_staff_can_only_look(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    staff, _, _ = logged_in(world, business, role="staff")
    service = add(boss)

    assert [s["id"] for s in staff.get("/services").json()] == [service["id"]]
    assert staff.post("/services", json=new_service(name="Other")).status_code == 403
    assert staff.patch(f"/services/{service['id']}", json={"rate_per_sqft": "9"}).status_code == 403
    assert boss.get("/services").json()[0]["rate_per_sqft"] == "2.50"  # unchanged by staff's attempts


def test_technicians_cannot_see_prices_at_all(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    service = add(boss)
    tech, _, _ = logged_in(world, business, role="technician")
    assert tech.get("/services").status_code == 403
    assert tech.post("/services", json=new_service(name="X")).status_code == 403
    assert tech.patch(f"/services/{service['id']}", json={"rate_per_sqft": "1"}).status_code == 403


def test_the_price_list_needs_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/services").status_code == 401
    assert anonymous.post("/services", json=new_service()).status_code == 401
    assert anonymous.patch("/services/1", json={"name": "x"}).status_code == 401


def test_price_changes_from_a_foreign_origin_are_refused(world):
    boss, _, _ = logged_in(world)
    service = add(boss)
    evil = {"Origin": "https://evil.example"}
    assert boss.post("/services", json=new_service(name="Evil"), headers=evil).status_code == 403
    assert boss.patch(f"/services/{service['id']}", json={"rate_per_sqft": "0"}, headers=evil).status_code == 403
    assert boss.get("/services").json()[0]["rate_per_sqft"] == "2.50"


# --- adding -------------------------------------------------------------------------------------------

def test_a_service_is_created_with_an_exact_rate(world, owner):
    boss, _, business = logged_in(world)
    created = add(boss, rate_per_sqft=2.5)  # a plain number is fine too
    assert created["rate_per_sqft"] == "2.50"  # money comes back as text with two decimals
    assert created["is_active"] is True and created["warranty_months"] == 24
    stored = owner.execute("SELECT business_id FROM services WHERE id = %s", (created["id"],)).fetchone()[0]
    assert stored == business


def test_rates_are_stored_exactly_not_as_floating_point(world):
    boss, _, _ = logged_in(world)
    assert add(boss, name="A", rate_per_sqft="0.10")["rate_per_sqft"] == "0.10"
    assert add(boss, name="B", rate_per_sqft="0.07")["rate_per_sqft"] == "0.07"
    assert add(boss, name="C", rate_per_sqft="999.99")["rate_per_sqft"] == "999.99"
    assert add(boss, name="D", rate_per_sqft="0")["rate_per_sqft"] == "0.00"


@pytest.mark.parametrize("bad", [
    {"name": ""}, {"name": "   "}, {"name": "x" * 101}, {"name": "bad\u0000name"},
    {"pest_type": "ants"},
    {"rate_per_sqft": "-1"}, {"rate_per_sqft": "1000.01"}, {"rate_per_sqft": "2.555"},
    {"rate_per_sqft": "NaN"}, {"rate_per_sqft": "Infinity"}, {"rate_per_sqft": "abc"},
    {"rate_per_sqft": 1e308}, {"rate_per_sqft": "1e999"}, {"rate_per_sqft": None}, {"rate_per_sqft": ""},
    {"warranty_months": -1}, {"warranty_months": 121}, {"warranty_months": 1.5},
])
def test_bad_prices_and_names_are_rejected(world, bad):
    boss, _, _ = logged_in(world)
    assert boss.post("/services", json=new_service(**bad)).status_code == 422


def test_service_names_are_unique_within_a_business_only(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    add(boss_a, name="Termite")
    assert boss_a.post("/services", json=new_service(name="Termite")).status_code == 409
    assert boss_b.post("/services", json=new_service(name="Termite")).status_code == 201  # another business is fine


def test_adding_a_service_is_audited_without_personal_data(world, owner):
    boss, _, business = logged_in(world)
    service = add(boss)
    row = owner.execute("SELECT action, entity, entity_id, detail FROM audit_log WHERE business_id = %s "
                        "AND action = 'service_created'", (business,)).fetchone()
    assert row == ("service_created", "service", service["id"], {"rate": "2.50"})


# --- changing prices ----------------------------------------------------------------------------------

def test_changing_the_rate_changes_only_the_rate(world):
    boss, _, _ = logged_in(world)
    service = add(boss)
    changed = boss.patch(f"/services/{service['id']}", json={"rate_per_sqft": "3.00"}).json()
    assert changed["rate_per_sqft"] == "3.00"
    assert changed["name"] == service["name"] and changed["warranty_months"] == 24 and changed["pest_type"] == "cockroach"


def test_every_rate_change_is_recorded_with_the_old_and_new_rate(world, owner):
    boss, _, business = logged_in(world)
    service = add(boss)
    boss.patch(f"/services/{service['id']}", json={"rate_per_sqft": "3.00"})
    boss.patch(f"/services/{service['id']}", json={"warranty_months": 12})  # not a price change
    rows = owner.execute("SELECT action, detail FROM audit_log WHERE business_id = %s AND entity_id = %s "
                         "ORDER BY id", (business, service["id"])).fetchall()
    assert [r[0] for r in rows] == ["service_created", "service_rate_changed", "service_updated"]
    assert rows[1][1] == {"from": "2.50", "to": "3.00"}


@pytest.mark.parametrize("bad", [
    {}, {"name": None}, {"rate_per_sqft": None}, {"is_active": None}, {"warranty_months": None},
    {"rate_per_sqft": "-0.01"}, {"rate_per_sqft": "1000.01"}, {"rate_per_sqft": "1.234"}, {"rate_per_sqft": "NaN"},
    {"name": "  "}, {"name": "a\u0000b"}, {"pest_type": "ants"}, {"warranty_months": 500},
])
def test_bad_changes_are_rejected_and_nothing_changes(world, bad):
    boss, _, _ = logged_in(world)
    service = add(boss)
    assert boss.patch(f"/services/{service['id']}", json=bad).status_code == 422
    assert boss.get("/services").json() == [service]


def test_renaming_to_an_existing_name_is_refused(world):
    boss, _, _ = logged_in(world)
    add(boss, name="One")
    two = add(boss, name="Two")
    assert boss.patch(f"/services/{two['id']}", json={"name": "One"}).status_code == 409


def test_switching_a_service_off_hides_it_from_the_list(world):
    boss, _, _ = logged_in(world)
    keep, drop = add(boss, name="Keep"), add(boss, name="Drop")
    assert boss.patch(f"/services/{drop['id']}", json={"is_active": False}).json()["is_active"] is False
    assert [s["name"] for s in boss.get("/services").json()] == ["Keep"]
    assert [s["name"] for s in boss.get("/services", params={"include_inactive": True}).json()] == ["Drop", "Keep"]
    boss.patch(f"/services/{drop['id']}", json={"is_active": True})
    assert len(boss.get("/services").json()) == 2 and keep["id"]


@pytest.mark.parametrize("bad_id", ["abc", "0", "-3", "99999999999999999999"])
def test_bad_service_ids_are_rejected_cleanly(world, bad_id):
    boss, _, _ = logged_in(world)
    assert boss.patch(f"/services/{bad_id}", json={"name": "x"}).status_code == 422


# --- one business must never touch another's prices ---------------------------------------------------

def test_each_business_sees_only_its_own_price_list(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    a = add(boss_a, name="A's service", rate_per_sqft="1.00")
    b = add(boss_b, name="B's service", rate_per_sqft="9.00")
    assert [s["id"] for s in boss_a.get("/services", params={"include_inactive": True}).json()] == [a["id"]]
    assert [s["id"] for s in boss_b.get("/services", params={"include_inactive": True}).json()] == [b["id"]]


def test_one_business_cannot_change_anothers_prices(world, owner):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    victim = add(boss_b, rate_per_sqft="2.50")

    missing = boss_a.patch("/services/999999999", json={"rate_per_sqft": "0"})
    attack = boss_a.patch(f"/services/{victim['id']}", json={"rate_per_sqft": "0.01", "is_active": False})

    assert attack.status_code == missing.status_code == 404 and attack.json() == missing.json()
    row = owner.execute("SELECT rate_per_sqft, is_active FROM services WHERE id = %s", (victim["id"],)).fetchone()
    assert str(row[0]) == "2.50" and row[1] is True


def test_row_level_security_alone_still_protects_the_price_list(world):
    """Defence in depth: a query with NO business filter still only sees the caller's own services."""
    from sqlalchemy import text

    from app.db import get_engine

    boss_a, _, business_a = logged_in(world)
    boss_b, _, _ = logged_in(world)
    add(boss_a, name="Mine")
    add(boss_b, name="Not mine")
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(business_a)})
        seen = [r[0] for r in conn.execute(text("SELECT name FROM services"))]  # deliberately unfiltered
    assert seen == ["Mine"]
