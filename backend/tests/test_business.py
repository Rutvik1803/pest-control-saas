"""The business's own details, printed on every bill."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import logged_in

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

DETAILS = {"name": "Shah Pest Control", "phone": "98765 43210", "address": "12 Shyamal Society, Satellite, Ahmedabad",
           "upi_id": "shahpest@okaxis", "warranty_terms": "Warranty covers reappearance of the treated pest.\nNot valid after renovation."}


def test_the_owner_sets_the_details_and_staff_can_read_them(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    staff, _, _ = logged_in(world, business, role="staff")
    r = boss.patch("/business", json=DETAILS)
    assert r.status_code == 200
    assert r.json() == {**DETAILS, "phone": "9876543210"}  # the phone is cleaned
    assert staff.get("/business").json() == r.json()


def test_changing_one_field_keeps_the_others_and_null_clears(world):
    boss, _, _ = logged_in(world)
    boss.patch("/business", json=DETAILS)
    assert boss.patch("/business", json={"phone": "9000000001"}).json()["address"] == DETAILS["address"]
    cleared = boss.patch("/business", json={"upi_id": None, "address": None}).json()
    assert cleared["upi_id"] is None and cleared["address"] is None and cleared["phone"] == "9000000001"
    assert cleared["name"] == "Shah Pest Control"


def test_a_new_business_starts_with_only_a_name(world):
    boss, _, _ = logged_in(world)
    seen = boss.get("/business").json()
    assert seen["phone"] is None and seen["address"] is None and seen["upi_id"] is None and seen["warranty_terms"] is None
    assert seen["name"].startswith("test-")


@pytest.mark.parametrize("bad", [
    {}, {"name": None}, {"name": ""}, {"name": "   "}, {"name": "x" * 101}, {"name": "a\u0000b"},
    {"phone": "abc"}, {"phone": "123"}, {"upi_id": "not a upi id"}, {"upi_id": "no-at-sign"}, {"upi_id": "a@b"},
    {"upi_id": "x" * 101}, {"address": "a" * 301}, {"warranty_terms": "t" * 1001}, {"address": "a\u0000b"},
])
def test_bad_details_are_rejected_and_nothing_changes(world, bad):
    boss, _, _ = logged_in(world)
    before = boss.get("/business").json()
    assert boss.patch("/business", json=bad).status_code == 422
    assert boss.get("/business").json() == before


def test_only_the_owner_can_change_details(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    staff, _, _ = logged_in(world, business, role="staff")
    tech, _, _ = logged_in(world, business, role="technician")
    assert staff.patch("/business", json={"name": "Hacked"}).status_code == 403
    assert tech.patch("/business", json={"name": "Hacked"}).status_code == 403
    assert tech.get("/business").status_code == 403           # technicians don't see business details
    assert boss.get("/business").json()["name"].startswith("test-")


def test_the_business_endpoints_need_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/business").status_code == 401 and anonymous.patch("/business", json={"name": "x"}).status_code == 401


def test_changing_my_details_never_touches_another_business(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    name_b = boss_b.get("/business").json()["name"]
    boss_a.patch("/business", json=DETAILS)
    assert boss_b.get("/business").json()["name"] == name_b
    assert boss_b.get("/business").json()["phone"] is None


def test_markup_in_the_details_is_stored_as_plain_text(world):
    boss, _, _ = logged_in(world)
    r = boss.patch("/business", json={"name": "<script>alert(1)</script>", "address": '"><img src=x onerror=alert(1)>'})
    assert r.status_code == 200 and r.json()["name"] == "<script>alert(1)</script>"


def test_changes_from_a_foreign_origin_are_refused(world):
    boss, _, _ = logged_in(world)
    before = boss.get("/business").json()
    assert boss.patch("/business", json={"name": "Evil"}, headers={"Origin": "https://evil.example"}).status_code == 403
    assert boss.get("/business").json() == before


def test_changes_are_audited_without_the_values(world, owner):
    boss, _, business = logged_in(world)
    boss.patch("/business", json={"phone": "9000000001", "upi_id": "secret@bank"})
    detail = owner.execute("SELECT detail FROM audit_log WHERE business_id = %s AND action = 'business_updated'", (business,)).fetchone()[0]
    assert detail == {"fields": ["phone", "upi_id"]}   # which fields changed, never what they were changed to
