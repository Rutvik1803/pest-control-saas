"""Jobs: creating and scheduling (office), the technician's own view, completing with warranty, and keeping
businesses and technicians apart."""
from datetime import date, timedelta

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.timeutil import today_local
from tests.helpers import PASSWORD, logged_in, login, random_phone

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

TOMORROW = lambda: (today_local() + timedelta(days=1)).isoformat()  # noqa: E731
TODAY = lambda: today_local().isoformat()  # noqa: E731


def add_months(day: date, months: int) -> date:
    """Calendar month arithmetic, the way a person counts a warranty (31 Jan + 1 month = 28/29 Feb)."""
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    for last in (31, 30, 29, 28):
        try:
            return date(year, month, min(day.day, last))
        except ValueError:
            continue
    raise AssertionError


class Shop:
    """One business with an owner, a customer, two services, and technicians, all created through the API."""

    def __init__(self, world):
        self.world = world
        self.boss, self.owner_user, self.business = logged_in(world)
        self.customer = self.boss.post("/customers", json={
            "name": "Mehul Shah", "phone": "9876543210", "address": "12 Shyamal Society", "area": "Satellite",
            "notes": "PRIVATE: owner's note about the customer"}).json()["id"]
        self.drilling = self.service("Drilling", "2.50", 24)
        self.gel = self.service("Gel", "0.80", 0)

    def service(self, name, rate, warranty):
        r = self.boss.post("/services", json={"name": name, "pest_type": "cockroach", "rate_per_sqft": rate,
                                              "warranty_months": warranty})
        assert r.status_code == 201, r.text
        return r.json()["id"]

    def technician(self, cut="500.00"):
        phone = random_phone()
        r = self.boss.post("/users", json={"name": f"Tech {phone[-3:]}", "phone": phone, "password": PASSWORD,
                                           "role": "technician", "job_cut": cut})
        assert r.status_code == 201, r.text
        client = TestClient(app)
        assert client.post("/auth/login", json={"phone": phone, "password": PASSWORD}).status_code == 200
        return {"id": r.json()["id"], "client": client}

    def staff(self):
        client, _, _ = logged_in(self.world, self.business, role="staff")
        return client

    def job(self, tech=None, day=None, lines=None, client=None, **extra):
        body = {"customer_id": self.customer,
                "lines": lines or [{"service_id": self.drilling, "area_sqft": "1200"}], **extra}
        if tech is not None:
            body["technician_id"] = tech["id"] if isinstance(tech, dict) else tech
        if day is not None:
            body["scheduled_date"] = day
        r = (client or self.boss).post("/jobs", json=body)
        assert r.status_code == 201, r.text
        return r.json()


@pytest.fixture
def shop(world):
    return Shop(world)


# --- creating a job ---------------------------------------------------------------------------------------------

def test_a_quote_becomes_a_job_with_the_rate_and_warranty_copied_in(shop):
    job = shop.job(lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": shop.gel, "area_sqft": "300"}])
    assert job["status"] == "quoted" and job["technician"] is None and job["scheduled_date"] is None
    assert job["total_amount"] == "3240.00"
    assert [(i["service_name"], i["rate_per_sqft"], i["amount"], i["warranty_months"], i["warranty_ends_on"])
            for i in job["items"]] == [("Drilling", "2.50", "3000.00", 24, None), ("Gel", "0.80", "240.00", 0, None)]
    assert job["customer"]["name"] == "Mehul Shah"


def test_the_job_total_always_matches_the_calculator(shop):
    lines = [{"service_id": shop.drilling, "area_sqft": "10.10"}, {"service_id": shop.gel, "area_sqft": "333.33"}]
    quote = shop.boss.post("/quotes/calculate", json={"lines": lines}).json()
    job = shop.job(lines=lines)
    assert job["total_amount"] == quote["total"]
    assert [i["amount"] for i in job["items"]] == [l["amount"] for l in quote["lines"]]


def test_later_price_changes_never_rewrite_an_existing_job(shop):
    job = shop.job()
    shop.boss.patch(f"/services/{shop.drilling}", json={"rate_per_sqft": "9.99", "warranty_months": 6})
    again = shop.boss.get(f"/jobs/{job['id']}").json()
    assert again["total_amount"] == "3000.00"
    assert (again["items"][0]["rate_per_sqft"], again["items"][0]["warranty_months"]) == ("2.50", 24)
    assert shop.job()["total_amount"] == "11988.00"  # a NEW job uses the new price


def test_a_technician_and_a_date_make_the_job_scheduled_and_copy_the_technicians_pay(shop):
    tech = shop.technician("650.50")
    job = shop.job(tech=tech, day=TOMORROW())
    assert job["status"] == "scheduled" and job["technician"]["id"] == tech["id"]
    assert job["scheduled_date"] == TOMORROW() and job["technician_cut"] == "650.50"


def test_a_later_pay_change_does_not_change_jobs_already_made(shop):
    tech = shop.technician("400.00")
    job = shop.job(tech=tech, day=TOMORROW())
    shop.boss.patch(f"/users/{tech['id']}/pay", json={"job_cut": "999.00"})
    assert shop.boss.get(f"/jobs/{job['id']}").json()["technician_cut"] == "400.00"
    assert shop.job(tech=tech, day=TOMORROW())["technician_cut"] == "999.00"


def test_only_one_of_technician_or_date_leaves_the_job_quoted(shop):
    tech = shop.technician()
    assert shop.job(tech=tech)["status"] == "quoted"
    assert shop.job(day=TOMORROW())["status"] == "quoted"


def test_staff_can_create_jobs_but_never_see_technician_pay(shop):
    tech = shop.technician("650.50")
    staff = shop.staff()
    job = shop.job(tech=tech, day=TOMORROW(), client=staff)
    assert job["status"] == "scheduled" and job["technician_cut"] is None
    seen = staff.get(f"/jobs/{job['id']}")
    assert "650.50" not in seen.text and seen.json()["technician_cut"] is None
    assert shop.boss.get(f"/jobs/{job['id']}").json()["technician_cut"] == "650.50"  # but it was copied


@pytest.mark.parametrize("bad_day", ["2020-01-01", "2099-01-01", "2026-13-45", "tomorrow", "", 12345])
def test_bad_dates_are_rejected(shop, bad_day):
    r = shop.boss.post("/jobs", json={"customer_id": shop.customer, "scheduled_date": bad_day,
                                       "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]})
    assert r.status_code == 422


def test_yesterday_is_in_the_past_but_today_and_a_year_ahead_are_fine(shop):
    yesterday = (today_local() - timedelta(days=1)).isoformat()
    body = {"customer_id": shop.customer, "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]}
    assert shop.boss.post("/jobs", json={**body, "scheduled_date": yesterday}).status_code == 422
    assert shop.boss.post("/jobs", json={**body, "scheduled_date": TODAY()}).status_code == 201
    assert shop.boss.post("/jobs", json={**body, "scheduled_date": (today_local() + timedelta(days=365)).isoformat()}).status_code == 201


def test_a_job_needs_a_real_customer_service_and_technician_from_my_business(shop, world):
    other = Shop(world)
    tech_inactive = shop.technician()
    shop.boss.post(f"/users/{tech_inactive['id']}/deactivate")
    staff_member = shop.boss.post("/users", json={"name": "S", "phone": random_phone(), "password": PASSWORD, "role": "staff"}).json()["id"]
    line = [{"service_id": shop.drilling, "area_sqft": "100"}]
    cases = {
        "another business's customer": {"customer_id": other.customer, "lines": line},
        "missing customer": {"customer_id": 999999999, "lines": line},
        "another business's service": {"customer_id": shop.customer, "lines": [{"service_id": other.drilling, "area_sqft": "100"}]},
        "another business's technician": {"customer_id": shop.customer, "lines": line, "technician_id": other.technician()["id"]},
        "deactivated technician": {"customer_id": shop.customer, "lines": line, "technician_id": tech_inactive["id"]},
        "a staff member as technician": {"customer_id": shop.customer, "lines": line, "technician_id": staff_member},
    }
    for name, body in cases.items():
        assert shop.boss.post("/jobs", json=body).status_code == 404, name
    assert shop.boss.get("/jobs").json() == []  # nothing was created


@pytest.mark.parametrize("bad", [
    {"lines": []}, {"customer_id": 0}, {"customer_id": "abc"}, {"notes": "n" * 2001}, {"notes": "a\u0000b"},
    {"lines": [{"service_id": 1, "area_sqft": "NaN"}]}, {"technician_id": 0},
])
def test_bad_job_input_is_rejected_cleanly(shop, bad):
    body = {"customer_id": shop.customer, "lines": [{"service_id": shop.drilling, "area_sqft": "100"}], **bad}
    assert shop.boss.post("/jobs", json=body).status_code == 422


# --- the office list -----------------------------------------------------------------------------------------------

def test_the_list_filters_by_status_date_technician_and_customer(shop):
    a, b = shop.technician(), shop.technician()
    j1 = shop.job(tech=a, day=TODAY())
    j2 = shop.job(tech=b, day=TOMORROW())
    j3 = shop.job()  # quoted, no date
    ids = lambda **p: [j["id"] for j in shop.boss.get("/jobs", params=p).json()]  # noqa: E731
    assert ids() == [j1["id"], j2["id"], j3["id"]]                                   # dated first, undated last
    assert ids(status="quoted") == [j3["id"]] and ids(status="scheduled") == [j1["id"], j2["id"]]
    assert ids(date_from=TOMORROW()) == [j2["id"]] and ids(date_to=TODAY()) == [j1["id"]]
    assert ids(technician_id=a["id"]) == [j1["id"]] and ids(customer_id=shop.customer) == [j1["id"], j2["id"], j3["id"]]
    assert ids(technician_id=999999999) == []
    assert len(ids(limit=2)) == 2 and ids(limit=2, offset=2) == [j3["id"]]


@pytest.mark.parametrize("params", [{"status": "done"}, {"limit": 0}, {"limit": 101}, {"offset": -1},
                                    {"date_from": "nope"}, {"technician_id": 0}, {"customer_id": "x"}])
def test_bad_list_filters_are_rejected(shop, params):
    assert shop.boss.get("/jobs", params=params).status_code == 422


def test_staff_can_list_but_technicians_cannot(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert [j["id"] for j in shop.staff().get("/jobs").json()] == [job["id"]]
    for call in (lambda c: c.get("/jobs"), lambda c: c.get(f"/jobs/{job['id']}"), lambda c: c.post(f"/jobs/{job['id']}/cancel"),
                 lambda c: c.patch(f"/jobs/{job['id']}", json={"notes": "x"}), lambda c: c.post(f"/jobs/{job['id']}/complete", json={})):
        assert call(tech["client"]).status_code == 403


def test_every_job_endpoint_needs_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/jobs").status_code == 401 and anonymous.get("/jobs/1").status_code == 401
    assert anonymous.post("/jobs", json={}).status_code == 401 and anonymous.patch("/jobs/1", json={}).status_code == 401
    assert anonymous.post("/jobs/1/cancel").status_code == 401 and anonymous.post("/jobs/1/complete", json={}).status_code == 401
    assert anonymous.get("/my/jobs").status_code == 401 and anonymous.post("/my/jobs/1/complete", json={}).status_code == 401


# --- scheduling, rescheduling, cancelling ---------------------------------------------------------------------------

def test_scheduling_a_quoted_job_with_a_technician_and_date(shop):
    tech = shop.technician("700.00")
    job = shop.job()
    r = shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": tech["id"], "scheduled_date": TOMORROW()}).json()
    assert r["status"] == "scheduled" and r["technician"]["id"] == tech["id"] and r["technician_cut"] == "700.00"


def test_giving_only_a_technician_then_only_a_date_schedules_it_at_the_end(shop):
    tech = shop.technician()
    job = shop.job()
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": tech["id"]}).json()["status"] == "quoted"
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": TOMORROW()}).json()["status"] == "scheduled"


def test_rescheduling_changes_the_date_and_reassigning_copies_the_new_technicians_pay(shop):
    a, b = shop.technician("400.00"), shop.technician("900.00")
    job = shop.job(tech=a, day=TOMORROW())
    later = (today_local() + timedelta(days=5)).isoformat()
    moved = shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": later}).json()
    assert moved["scheduled_date"] == later and moved["technician"]["id"] == a["id"] and moved["technician_cut"] == "400.00"
    reassigned = shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": b["id"]}).json()
    assert reassigned["technician"]["id"] == b["id"] and reassigned["technician_cut"] == "900.00"
    assert a["client"].get("/my/jobs", params={"day": later}).json() == []          # no longer a's job
    assert [j["id"] for j in b["client"].get("/my/jobs", params={"day": later}).json()] == [job["id"]]


@pytest.mark.parametrize("bad", [{}, {"technician_id": None}, {"scheduled_date": None}, {"scheduled_date": "2020-01-01"},
                                 {"scheduled_date": "soon"}, {"notes": "a\u0000b"}, {"notes": "n" * 2001}, {"technician_id": 0}])
def test_bad_changes_are_rejected_and_nothing_changes(shop, bad):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TOMORROW())
    assert shop.boss.patch(f"/jobs/{job['id']}", json=bad).status_code == 422
    assert shop.boss.get(f"/jobs/{job['id']}").json() == job


def test_the_notes_can_be_changed_and_cleared(shop):
    job = shop.job(notes="Gate code 1234")
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "Gate code 9999"}).json()["notes"] == "Gate code 9999"
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"notes": None}).json()["notes"] is None


def test_cancelling(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert shop.boss.post(f"/jobs/{job['id']}/cancel").json()["status"] == "cancelled"
    assert shop.boss.post(f"/jobs/{job['id']}/cancel").status_code == 409            # already cancelled
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "x"}).status_code == 409
    assert tech["client"].get("/my/jobs").json() == []                               # gone from the technician's day
    assert shop.boss.post("/jobs/999999999/cancel").status_code == 404


def test_a_finished_job_cannot_be_cancelled_or_changed(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 200
    assert shop.boss.post(f"/jobs/{job['id']}/cancel").status_code == 409
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": TOMORROW()}).status_code == 409


# --- the technician's own view ------------------------------------------------------------------------------------

def test_a_technician_sees_only_their_own_jobs_for_today(shop):
    a, b = shop.technician(), shop.technician()
    mine = shop.job(tech=a, day=TODAY())
    shop.job(tech=b, day=TODAY())            # someone else's
    shop.job(tech=a, day=TOMORROW())         # mine, but another day
    shop.job()                               # not scheduled
    cancelled = shop.job(tech=a, day=TODAY())
    shop.boss.post(f"/jobs/{cancelled['id']}/cancel")
    assert [j["id"] for j in a["client"].get("/my/jobs").json()] == [mine["id"]]
    assert len(a["client"].get("/my/jobs", params={"day": TOMORROW()}).json()) == 1


def test_the_technician_gets_what_they_need_and_nothing_they_should_not(shop):
    tech = shop.technician("650.50")
    job = shop.job(tech=tech, day=TODAY(), notes="Gate code 1234",
                   lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": shop.gel, "area_sqft": "300"}])
    response = tech["client"].get("/my/jobs")
    only = response.json()[0]
    assert only["customer"] == {"name": "Mehul Shah", "phone": "9876543210", "address": "12 Shyamal Society", "area": "Satellite"}
    assert only["notes"] == "Gate code 1234"
    assert only["items"] == [{"service_name": "Drilling", "area_sqft": "1200.00", "warranty_months": 24},
                             {"service_name": "Gel", "area_sqft": "300.00", "warranty_months": 0}]
    # Exactly these fields and no others: no money of any kind, and not the owner's private note about the customer.
    assert set(only) == {"id", "status", "scheduled_date", "customer", "items", "notes", "completion_notes", "completed_at"}
    assert set(only["customer"]) == {"name", "phone", "address", "area"}
    assert all(set(item) == {"service_name", "area_sqft", "warranty_months"} for item in only["items"])
    for word in ("rate", "amount", "total", "price", "cut", "PRIVATE"):
        assert word not in response.text, word
    assert tech["client"].get(f"/my/jobs/{job['id']}").json() == only


def test_a_technician_cannot_open_anyone_elses_job(shop, world):
    a, b = shop.technician(), shop.technician()
    theirs = shop.job(tech=b, day=TODAY())
    other_shop = Shop(world)
    strangers = other_shop.job(tech=other_shop.technician(), day=TODAY())
    missing = a["client"].get("/my/jobs/999999999")
    for job in (theirs, strangers):
        probe = a["client"].get(f"/my/jobs/{job['id']}")
        assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json()
        assert a["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 404
    assert shop.boss.get(f"/jobs/{theirs['id']}").json()["status"] == "scheduled"  # untouched


def test_office_staff_cannot_use_the_technician_endpoints(shop):
    job = shop.job(tech=shop.technician(), day=TODAY())
    for client in (shop.boss, shop.staff()):
        assert client.get("/my/jobs").status_code == 403
        assert client.get(f"/my/jobs/{job['id']}").status_code == 403
        assert client.post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 403


def test_a_deactivated_technician_is_locked_out_at_once(shop):
    tech = shop.technician()
    shop.job(tech=tech, day=TODAY())
    assert tech["client"].get("/my/jobs").status_code == 200
    shop.boss.post(f"/users/{tech['id']}/deactivate")
    assert tech["client"].get("/my/jobs").status_code == 401


# --- completing a job and the warranty ----------------------------------------------------------------------------

def test_completing_a_job_starts_the_warranty_clock_for_each_service(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY(), lines=[{"service_id": shop.drilling, "area_sqft": "1200"},
                                                  {"service_id": shop.gel, "area_sqft": "300"}])
    done = tech["client"].post(f"/my/jobs/{job['id']}/complete", json={"notes": "Sprayed kitchen and bedrooms"})
    assert done.status_code == 200
    assert done.json()["status"] == "completed" and done.json()["completion_notes"] == "Sprayed kitchen and bedrooms"
    assert done.json()["completed_at"] is not None

    seen = shop.boss.get(f"/jobs/{job['id']}").json()
    assert seen["status"] == "completed" and seen["completed_at"] is not None
    drilling, gel = seen["items"]
    assert drilling["warranty_ends_on"] == add_months(today_local(), 24).isoformat()
    assert gel["warranty_ends_on"] is None                                           # no warranty on gel


def test_pressing_complete_twice_is_safe(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={"notes": "first"}).status_code == 200
    again = tech["client"].post(f"/my/jobs/{job['id']}/complete", json={"notes": "second"})
    assert again.status_code == 409 and "already completed" in again.json()["detail"]
    assert shop.boss.get(f"/jobs/{job['id']}").json()["completion_notes"] == "first"   # not overwritten


def test_a_job_cannot_be_completed_before_its_day_or_before_it_is_scheduled(shop):
    tech = shop.technician()
    later = shop.job(tech=tech, day=TOMORROW())
    quoted = shop.job()
    r = tech["client"].post(f"/my/jobs/{later['id']}/complete", json={})
    assert r.status_code == 409 and "later date" in r.json()["detail"]
    assert shop.boss.post(f"/jobs/{quoted['id']}/complete", json={}).status_code == 409
    assert shop.boss.post(f"/jobs/{later['id']}/complete", json={}).status_code == 409
    assert shop.boss.get(f"/jobs/{later['id']}").json()["status"] == "scheduled"


def test_an_overdue_job_can_still_be_completed(shop, owner):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    owner.execute("UPDATE jobs SET scheduled_date = %s WHERE id = %s", (today_local() - timedelta(days=3), job["id"]))
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 200


def test_the_office_can_complete_a_job_when_the_technician_cannot(shop):
    job = shop.job(tech=shop.technician(), day=TODAY())
    done = shop.staff().post(f"/jobs/{job['id']}/complete", json={"notes": "Done by phone"})
    assert done.status_code == 200 and done.json()["status"] == "completed"


def test_a_cancelled_job_cannot_be_completed(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    shop.boss.post(f"/jobs/{job['id']}/cancel")
    r = tech["client"].post(f"/my/jobs/{job['id']}/complete", json={})
    assert r.status_code == 409 and "cancelled" in r.json()["detail"]  # their own job, so a clear reason is fine
    assert shop.boss.post(f"/jobs/{job['id']}/complete", json={}).status_code == 409
    assert shop.boss.get(f"/jobs/{job['id']}").json()["status"] == "cancelled"


@pytest.mark.parametrize("bad", [{"notes": "n" * 2001}, {"notes": "a\u0000b"}, {"notes": 123}, {"notes": ["x"]}])
def test_bad_completion_notes_are_rejected(shop, bad):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json=bad).status_code == 422
    assert shop.boss.get(f"/jobs/{job['id']}").json()["status"] == "scheduled"


def test_today_means_today_in_the_business_time_zone(monkeypatch):
    monkeypatch.setattr(settings, "business_timezone", "Pacific/Kiritimati")   # UTC+14
    ahead = today_local()
    monkeypatch.setattr(settings, "business_timezone", "Pacific/Pago_Pago")    # UTC-11
    behind = today_local()
    assert ahead > behind  # 25 hours apart, so the calendar date is always different


# --- keeping businesses apart ----------------------------------------------------------------------------------------

def test_one_business_cannot_see_or_change_anothers_jobs(shop, world, owner):
    rival = Shop(world)
    job = shop.job(tech=shop.technician(), day=TODAY())

    assert rival.boss.get("/jobs").json() == []
    missing = rival.boss.get("/jobs/999999999")
    for probe in (rival.boss.get(f"/jobs/{job['id']}"), rival.boss.post(f"/jobs/{job['id']}/cancel"),
                  rival.boss.patch(f"/jobs/{job['id']}", json={"notes": "hacked"}),
                  rival.boss.post(f"/jobs/{job['id']}/complete", json={})):
        assert probe.status_code == 404 and probe.json() == {"detail": "Job not found."}
    assert missing.json() == {"detail": "Job not found."}
    row = owner.execute("SELECT status, notes FROM jobs WHERE id = %s", (job["id"],)).fetchone()
    assert row == ("scheduled", None)


def test_row_level_security_alone_still_protects_jobs_and_their_items(shop, world):
    """Defence in depth: queries with NO business filter, run the way the app runs them, see only one business."""
    from sqlalchemy import text

    from app.db import get_engine

    rival = Shop(world)
    mine = shop.job()
    rival.job()
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(shop.business)})
        job_ids = [r[0] for r in conn.execute(text("SELECT id FROM jobs"))]
        item_count = conn.execute(text("SELECT count(*) FROM job_items")).scalar_one()
    assert job_ids == [mine["id"]] and item_count == 1


def test_the_database_refuses_inconsistent_jobs(shop, owner):
    """The same rules the API keeps, enforced by the database too."""
    base = "INSERT INTO jobs (business_id, customer_id, status, {extra}) VALUES (%s, %s, %s, {vals})"
    with pytest.raises(psycopg.errors.CheckViolation):  # scheduled but no date or technician
        owner.execute("INSERT INTO jobs (business_id, customer_id, status) VALUES (%s, %s, 'scheduled')", (shop.business, shop.customer))
    with pytest.raises(psycopg.errors.CheckViolation):  # completed without a completion time
        owner.execute("INSERT INTO jobs (business_id, customer_id, status) VALUES (%s, %s, 'completed')", (shop.business, shop.customer))
    with pytest.raises(psycopg.errors.CheckViolation):  # a completion time without being completed
        owner.execute("INSERT INTO jobs (business_id, customer_id, status, completed_at) VALUES (%s, %s, 'quoted', now())",
                      (shop.business, shop.customer))
    assert base  # (kept for readability of the three cases above)


# --- trust and the audit trail -------------------------------------------------------------------------------------

def test_changes_from_a_foreign_origin_are_refused(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    evil = {"Origin": "https://evil.example"}
    body = {"customer_id": shop.customer, "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]}
    assert shop.boss.post("/jobs", json=body, headers=evil).status_code == 403
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "x"}, headers=evil).status_code == 403
    assert shop.boss.post(f"/jobs/{job['id']}/cancel", headers=evil).status_code == 403
    assert shop.boss.post(f"/jobs/{job['id']}/complete", json={}, headers=evil).status_code == 403
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}, headers=evil).status_code == 403
    assert shop.boss.get(f"/jobs/{job['id']}").json()["status"] == "scheduled"


def test_job_changes_are_audited(shop, owner):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "x"})
    tech["client"].post(f"/my/jobs/{job['id']}/complete", json={})
    other = shop.job()
    shop.boss.post(f"/jobs/{other['id']}/cancel")
    actions = [r[0] for r in owner.execute("SELECT action FROM audit_log WHERE business_id = %s AND entity = 'job' ORDER BY id",
                                           (shop.business,)).fetchall()]
    assert actions == ["job_created", "job_updated", "job_completed", "job_created", "job_cancelled"]
