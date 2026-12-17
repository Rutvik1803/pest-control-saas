"""The quote calculator: exact arithmetic, current prices, technician pay for the owner only."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import logged_in, random_phone

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def add_service(boss, name="Drilling", rate="2.50", warranty=24):
    response = boss.post("/services", json={"name": name, "pest_type": "cockroach",
                                            "rate_per_sqft": rate, "warranty_months": warranty})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def add_technician(boss, cut="500.00"):
    response = boss.post("/users", json={"name": "Tech", "phone": random_phone(), "password": "a-long-password",
                                         "role": "technician", "job_cut": cut})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def calc(client, lines, **extra):
    return client.post("/quotes/calculate", json={"lines": lines, **extra})


def line(service_id, area):
    return {"service_id": service_id, "area_sqft": area}


# --- the arithmetic -----------------------------------------------------------------------------------

def test_area_times_rate_is_the_price(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="2.50")
    quote = calc(boss, [line(service, "1200")]).json()
    assert quote["total"] == "3000.00"
    only = quote["lines"][0]
    assert only == {"service_id": service, "service_name": "Drilling", "area_sqft": "1200.00",
                    "rate_per_sqft": "2.50", "amount": "3000.00", "warranty_months": 24}
    assert quote["technician_cut"] is None and quote["owner_keeps"] is None


def test_several_services_in_one_quote_add_up(world):
    boss, _, _ = logged_in(world)
    drilling = add_service(boss, "Drilling", "2.50")
    gel = add_service(boss, "Gel", "0.80", warranty=6)
    quote = calc(boss, [line(drilling, "1200"), line(gel, "300")]).json()
    assert [l["amount"] for l in quote["lines"]] == ["3000.00", "240.00"]
    assert quote["total"] == "3240.00"


def test_rounding_is_half_up_like_a_calculator_and_the_total_matches_the_lines(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="0.25")
    # 10.10 x 0.25 = 2.525 -> 2.53 (round-half-up), not 2.52
    assert calc(boss, [line(service, "10.10")]).json()["total"] == "2.53"
    # two such lines: each rounds to 2.53, so the total is 5.06 and always equals the sum of what's printed
    quote = calc(boss, [line(service, "10.10"), line(service, "10.10")]).json()
    assert [l["amount"] for l in quote["lines"]] == ["2.53", "2.53"] and quote["total"] == "5.06"


def test_there_is_no_floating_point_error(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="3.00")
    quote = calc(boss, [line(service, "0.10"), line(service, "0.20")]).json()
    assert [l["amount"] for l in quote["lines"]] == ["0.30", "0.60"]
    assert quote["total"] == "0.90"  # as floats this would be 0.8999999999999999


def test_numbers_and_text_are_both_accepted_for_the_area(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="2.00")
    assert calc(boss, [line(service, 100)]).json()["total"] == "200.00"
    assert calc(boss, [line(service, 100.5)]).json()["total"] == "201.00"
    assert calc(boss, [line(service, "100.50")]).json()["total"] == "201.00"


def test_the_calculator_uses_todays_price_list(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="2.50")
    assert calc(boss, [line(service, "1000")]).json()["total"] == "2500.00"
    boss.patch(f"/services/{service}", json={"rate_per_sqft": "3.10"})
    assert calc(boss, [line(service, "1000")]).json()["total"] == "3100.00"


def test_calculating_saves_nothing(world, owner):
    boss, _, business = logged_in(world)
    service = add_service(boss)
    before = owner.execute("SELECT count(*) FROM audit_log WHERE business_id = %s", (business,)).fetchone()[0]
    for _ in range(3):
        calc(boss, [line(service, "500")])
    after = owner.execute("SELECT count(*) FROM audit_log WHERE business_id = %s", (business,)).fetchone()[0]
    assert after == before
    assert boss.get("/services").json()[0]["rate_per_sqft"] == "2.50"


def test_staff_can_calculate_too(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    staff, _, _ = logged_in(world, business, role="staff")
    service = add_service(boss, rate="2.50")
    assert calc(staff, [line(service, "400")]).json()["total"] == "1000.00"


# --- bad input ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("bad_area", [0, -1, "-0.5", "50000.01", "1.234", "abc", "", None, "NaN", "Infinity", "1e999", 1e308])
def test_bad_areas_are_rejected(world, bad_area):
    boss, _, _ = logged_in(world)
    service = add_service(boss)
    assert calc(boss, [line(service, bad_area)]).status_code == 422


@pytest.mark.parametrize("bad_id", [0, -1, "abc", None, 2**63])
def test_bad_service_ids_are_rejected(world, bad_id):
    boss, _, _ = logged_in(world)
    assert calc(boss, [line(bad_id, "100")]).status_code == 422


def test_the_number_of_lines_is_limited(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss)
    assert calc(boss, []).status_code == 422
    assert calc(boss, [line(service, "1")] * 21).status_code == 422
    assert calc(boss, [line(service, "1")] * 20).status_code == 200
    assert boss.post("/quotes/calculate", json={}).status_code == 422


def test_a_total_too_large_to_store_is_refused(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="1000")
    assert calc(boss, [line(service, "50000")]).json()["total"] == "50000000.00"   # the biggest single line
    assert calc(boss, [line(service, "50000")] * 2).status_code == 422             # 100,000,000 won't fit the money column


def test_a_missing_or_switched_off_service_is_not_found(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss)
    missing = calc(boss, [line(service, "100"), line(999999999, "100")])
    assert missing.status_code == 404 and missing.json()["detail"] == "Service not found (line 2)."
    boss.patch(f"/services/{service}", json={"is_active": False})
    assert calc(boss, [line(service, "100")]).status_code == 404


# --- who may calculate, and the technician's pay -------------------------------------------------------

def test_technicians_cannot_calculate_prices(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    service = add_service(boss)
    tech, _, _ = logged_in(world, business, role="technician")
    assert calc(tech, [line(service, "100")]).status_code == 403


def test_the_calculator_needs_a_login():
    assert calc(TestClient(app), [line(1, "100")]).status_code == 401


def test_the_calculator_refuses_a_foreign_origin(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss)
    response = boss.post("/quotes/calculate", json={"lines": [line(service, "100")]}, headers={"Origin": "https://evil.example"})
    assert response.status_code == 403


def test_the_owner_sees_each_technicians_pay_and_what_the_business_keeps(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="2.50")
    cheap, dear = add_technician(boss, "400.00"), add_technician(boss, "650.50")
    a = calc(boss, [line(service, "1200")], technician_id=cheap).json()
    b = calc(boss, [line(service, "1200")], technician_id=dear).json()
    assert (a["total"], a["technician_cut"], a["owner_keeps"]) == ("3000.00", "400.00", "2600.00")
    assert (b["total"], b["technician_cut"], b["owner_keeps"]) == ("3000.00", "650.50", "2349.50")


def test_a_technician_with_no_pay_set_costs_nothing(world):
    boss, _, _ = logged_in(world)
    service = add_service(boss, rate="2.00")
    tech = add_technician(boss, "0")
    quote = calc(boss, [line(service, "100")], technician_id=tech).json()
    assert quote["technician_cut"] == "0.00" and quote["owner_keeps"] == "200.00"


def test_staff_cannot_see_technician_pay(world):
    business = world.business()
    boss, _, _ = logged_in(world, business)
    staff, _, _ = logged_in(world, business, role="staff")
    service = add_service(boss)
    tech = add_technician(boss)
    response = calc(staff, [line(service, "100")], technician_id=tech)
    assert response.status_code == 403
    assert "500" not in response.text


def test_only_a_real_active_technician_of_my_business_counts(world):
    boss_a, owner_a, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    service = add_service(boss_a)
    stranger = add_technician(boss_b)
    inactive = add_technician(boss_a)
    boss_a.post(f"/users/{inactive}/deactivate")
    office_worker = boss_a.post("/users", json={"name": "S", "phone": random_phone(), "password": "a-long-password",
                                                "role": "staff"}).json()["id"]
    for bad in (stranger, inactive, office_worker, owner_a["id"], 999999999):
        assert calc(boss_a, [line(service, "100")], technician_id=bad).status_code == 404, bad


# --- one business must never use another's prices -----------------------------------------------------

def test_a_business_cannot_quote_with_another_businesss_service(world):
    boss_a, _, _ = logged_in(world)
    boss_b, _, _ = logged_in(world)
    secret = add_service(boss_b, "B's secret", "7.77")
    response = calc(boss_a, [line(secret, "100")])
    missing = calc(boss_a, [line(999999999, "100")])
    assert response.status_code == missing.status_code == 404
    assert response.json() == missing.json()
    assert "7.77" not in response.text
