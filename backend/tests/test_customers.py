"""Customers: create, search, view, edit, and keeping one business's customers away from another's."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import logged_in, random_phone

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def new_customer(**overrides):
    return {"name": "Mehul Shah", "phone": random_phone(), "address": "12 Shyamal Society",
            "area": "Satellite", "notes": "Dog at home", **overrides}


def add(client, **overrides):
    response = client.post("/customers", json=new_customer(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def names(response):
    return [c["name"] for c in response.json()]


# --- who may use it ---------------------------------------------------------------------------------

@pytest.mark.parametrize("role", ["owner", "staff"])
def test_owner_and_staff_can_add_and_view_customers(world, role):
    client, _, _ = logged_in(world, role=role)
    created = add(client)
    assert client.get(f"/customers/{created['id']}").status_code == 200
    assert client.get("/customers").status_code == 200


def test_technicians_cannot_use_the_customer_list(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    customer = add(boss)
    tech, _, _ = logged_in(world, business, role="technician")
    assert tech.get("/customers").status_code == 403
    assert tech.post("/customers", json=new_customer()).status_code == 403
    assert tech.get(f"/customers/{customer['id']}").status_code == 403
    assert tech.patch(f"/customers/{customer['id']}", json={"name": "x"}).status_code == 403


def test_customer_endpoints_need_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/customers").status_code == 401
    assert anonymous.post("/customers", json=new_customer()).status_code == 401
    assert anonymous.get("/customers/1").status_code == 401
    assert anonymous.patch("/customers/1", json={"name": "x"}).status_code == 401


def test_changes_from_a_foreign_origin_are_refused(world):
    boss, _, _ = logged_in(world)
    customer = add(boss)
    evil = {"Origin": "https://evil.example"}
    assert boss.post("/customers", json=new_customer(), headers=evil).status_code == 403
    assert boss.patch(f"/customers/{customer['id']}", json={"name": "Hacked"}, headers=evil).status_code == 403
    assert boss.get(f"/customers/{customer['id']}").json()["name"] == "Mehul Shah"


# --- creating ---------------------------------------------------------------------------------------

def test_a_customer_is_created_in_the_callers_own_business(world, owner):
    boss, _, business = logged_in(world)
    other_business = world.business()
    created = add(boss, business_id=other_business)  # an extra field must be ignored
    stored = owner.execute("SELECT business_id FROM customers WHERE id = %s", (created["id"],)).fetchone()[0]
    assert stored == business


def test_optional_fields_can_be_left_out_and_blank_means_nothing(world):
    boss, _, _ = logged_in(world)
    created = boss.post("/customers", json={"name": "  Asha  ", "phone": "98765 43210", "address": "   ", "area": ""}).json()
    assert created["name"] == "Asha"
    assert created["phone"] == "9876543210"
    assert created["address"] is None and created["area"] is None and created["notes"] is None


@pytest.mark.parametrize("bad", [
    {"name": ""}, {"name": "   "}, {"name": "x" * 101},
    {"name": "bad\u0000name"}, {"address": "bad\u0000address"}, {"notes": "bad\u0000notes"},
    {"phone": "abc"}, {"phone": "123"}, {"phone": "1" * 16},
    {"address": "a" * 501}, {"area": "a" * 101}, {"notes": "n" * 2001},
])
def test_bad_input_is_rejected(world, bad):
    boss, _, _ = logged_in(world)
    assert boss.post("/customers", json=new_customer(**bad)).status_code == 422


def test_text_with_markup_is_stored_as_plain_data(world):
    boss, _, _ = logged_in(world)
    created = add(boss, name="<script>alert(1)</script>", notes="'; DROP TABLE customers;--")
    assert boss.get(f"/customers/{created['id']}").json()["name"] == "<script>alert(1)</script>"
    assert boss.get("/customers").status_code == 200  # the table is still there


def test_creating_and_editing_are_audited(world, owner):
    boss, _, business = logged_in(world)
    customer = add(boss)
    boss.patch(f"/customers/{customer['id']}", json={"notes": "changed"})
    actions = [r[0] for r in owner.execute(
        "SELECT action FROM audit_log WHERE business_id = %s AND entity = 'customer' ORDER BY id", (business,)).fetchall()]
    assert actions == ["customer_created", "customer_updated"]


# --- searching -----------------------------------------------------------------------------------------

def test_search_finds_by_name_in_any_letter_case_and_part_of_a_word(world):
    boss, _, _ = logged_in(world)
    add(boss, name="Mehul Shah"), add(boss, name="Asha Patel"), add(boss, name="Rakesh Mehta")
    assert names(boss.get("/customers", params={"q": "mehul"})) == ["Mehul Shah"]
    assert names(boss.get("/customers", params={"q": "ASHA"})) == ["Asha Patel"]
    assert names(boss.get("/customers", params={"q": "eh"})) == ["Mehul Shah", "Rakesh Mehta"]


def test_search_finds_by_phone_including_the_last_four_digits(world):
    boss, _, _ = logged_in(world)
    add(boss, name="Has Number", phone="9876543210")
    add(boss, name="Other", phone="9123456789")
    assert names(boss.get("/customers", params={"q": "3210"})) == ["Has Number"]
    assert names(boss.get("/customers", params={"q": "98765 43"})) == ["Has Number"]  # spaces are ignored
    assert names(boss.get("/customers", params={"q": "9876543210"})) == ["Has Number"]


def test_search_finds_by_area(world):
    boss, _, _ = logged_in(world)
    add(boss, name="One", area="Satellite")
    add(boss, name="Two", area="Navrangpura")
    assert names(boss.get("/customers", params={"q": "satell"})) == ["One"]


def test_percent_and_underscore_are_ordinary_characters_in_search(world):
    boss, _, _ = logged_in(world)
    add(boss, name="Discount 100% Customer")
    add(boss, name="Plain Customer")
    add(boss, name="Under_score Co")
    assert names(boss.get("/customers", params={"q": "%"})) == ["Discount 100% Customer"]
    assert names(boss.get("/customers", params={"q": "_"})) == ["Under_score Co"]


def test_search_with_no_match_returns_an_empty_list(world):
    boss, _, _ = logged_in(world)
    add(boss)
    response = boss.get("/customers", params={"q": "zzzzzz"})
    assert response.status_code == 200 and response.json() == []


def test_without_a_search_the_list_is_a_to_z_and_can_be_paged(world):
    boss, _, _ = logged_in(world)
    for name in ("Charlie", "Alpha", "Bravo", "Delta"):
        add(boss, name=name)
    assert names(boss.get("/customers")) == ["Alpha", "Bravo", "Charlie", "Delta"]
    first_two = names(boss.get("/customers", params={"limit": 2}))
    next_two = names(boss.get("/customers", params={"limit": 2, "offset": 2}))
    assert len(first_two) == len(next_two) == 2 and not set(first_two) & set(next_two)


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"q": "x" * 101}, {"q": "a\u0000b"}])
def test_bad_search_parameters_are_rejected(world, params):
    boss, _, _ = logged_in(world)
    assert boss.get("/customers", params=params).status_code == 422


# --- viewing and editing -------------------------------------------------------------------------------

def test_get_one_customer(world):
    boss, _, _ = logged_in(world)
    created = add(boss)
    assert boss.get(f"/customers/{created['id']}").json() == created


@pytest.mark.parametrize("bad_id", ["abc", "0", "-5"])
def test_bad_customer_ids_are_rejected_cleanly(world, bad_id):
    boss, _, _ = logged_in(world)
    assert boss.get(f"/customers/{bad_id}").status_code == 422


def test_a_huge_customer_id_is_a_clean_error_not_a_crash(world):
    boss, _, _ = logged_in(world)
    assert boss.get("/customers/99999999999999999999").status_code == 422


def test_editing_changes_only_the_fields_that_were_sent(world):
    boss, _, _ = logged_in(world)
    created = add(boss, name="Old Name", area="Satellite", notes="keep me")
    edited = boss.patch(f"/customers/{created['id']}", json={"name": "New Name"}).json()
    assert edited["name"] == "New Name"
    assert edited["phone"] == created["phone"] and edited["area"] == "Satellite" and edited["notes"] == "keep me"


def test_null_clears_an_optional_field(world):
    boss, _, _ = logged_in(world)
    created = add(boss, notes="remove this")
    edited = boss.patch(f"/customers/{created['id']}", json={"notes": None}).json()
    assert edited["notes"] is None and edited["name"] == created["name"]


@pytest.mark.parametrize("bad", [{}, {"name": None}, {"phone": None}, {"name": ""}, {"phone": "abc"}, {"name": "a\u0000b"}])
def test_bad_edits_are_rejected(world, bad):
    boss, _, _ = logged_in(world)
    created = add(boss)
    assert boss.patch(f"/customers/{created['id']}", json=bad).status_code == 422
    assert boss.get(f"/customers/{created['id']}").json() == created  # nothing changed


def test_an_edit_cannot_move_a_customer_to_another_business(world, owner):
    boss, _, business = logged_in(world)
    created = add(boss)
    boss.patch(f"/customers/{created['id']}", json={"name": "Same", "business_id": world.business()})
    assert owner.execute("SELECT business_id FROM customers WHERE id = %s", (created["id"],)).fetchone()[0] == business


# --- one business must never touch another's customers -----------------------------------------------

def test_each_business_sees_only_its_own_customers(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    a = add(boss_a, name="Customer of A")
    b = add(boss_b, name="Customer of B")
    assert [c["id"] for c in boss_a.get("/customers").json()] == [a["id"]]
    assert [c["id"] for c in boss_b.get("/customers").json()] == [b["id"]]


def test_search_cannot_reveal_another_businesss_customers(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    secret = add(boss_b, name="Zebulon Quixote", phone="9000011111", area="Secretville")
    for term in ("zebulon", "quixote", "9000011111", "0011", "secretville", "%"):
        assert boss_a.get("/customers", params={"q": term}).json() == [], term
    assert secret["id"]  # it does exist, for B


def test_one_business_cannot_read_or_edit_anothers_customer(world, owner):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    victim = add(boss_b, name="B's customer", notes="private")

    missing = boss_a.get("/customers/999999999")
    probe_get = boss_a.get(f"/customers/{victim['id']}")
    probe_edit = boss_a.patch(f"/customers/{victim['id']}", json={"name": "Hacked", "notes": "pwned"})

    # Same answer as for an id that doesn't exist, so ids cannot be probed.
    assert probe_get.status_code == probe_edit.status_code == missing.status_code == 404
    assert probe_get.json() == probe_edit.json() == missing.json()
    row = owner.execute("SELECT name, notes FROM customers WHERE id = %s", (victim["id"],)).fetchone()
    assert row == ("B's customer", "private")  # untouched


def test_row_level_security_alone_still_protects_customers(world, owner):
    """Defence in depth: even a query with NO business filter, run the way the app runs it, sees only
    the caller's own rows. This is the second layer that backs up the filters in the code."""
    from sqlalchemy import text

    from app.db import get_engine

    boss_a, owner_a, business_a = logged_in(world)
    boss_b, _, _ = logged_in(world)
    add(boss_a, name="Mine")
    add(boss_b, name="Not mine")
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(business_a)})
        seen = [r[0] for r in conn.execute(text("SELECT name FROM customers"))]  # deliberately unfiltered
    assert seen == ["Mine"]
