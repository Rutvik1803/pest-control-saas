"""Warranty lookup: is this house covered, and until when?"""
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.timeutil import today_local
from tests.helpers import logged_in
from tests.shop import Shop, add_months

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def lookup(shop, client=None, **params):
    r = (client or shop.boss).get("/warranties", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def set_ends(owner, job_id, days):
    owner.execute("UPDATE job_items SET warranty_ends_on = %s WHERE job_id = %s AND warranty_months > 0", (today_local() + timedelta(days=days), job_id))


def test_a_completed_job_with_a_warranty_shows_up_with_the_days_left(shop):
    shop.completed_job()
    [row] = lookup(shop)
    ends = add_months(today_local(), 24)
    assert row["customer"] == {"id": shop.customer, "name": "Mehul Shah", "phone": "9876543210", "address": "12 Shyamal Society", "area": "Satellite"}
    assert (row["service_name"], row["area_sqft"], row["warranty_months"]) == ("Drilling", "1200.00", 24)
    assert row["warranty_ends_on"] == ends.isoformat() and row["days_left"] == (ends - today_local()).days and row["status"] == "active"
    assert row["completed_at"] == today_local().isoformat()


def test_services_without_a_warranty_and_unfinished_jobs_are_not_listed(shop):
    shop.completed_job(lines=[{"service_id": shop.gel, "area_sqft": "300"}])         # gel has no warranty
    shop.job(tech=shop.technician(), day=today_local().isoformat())                      # scheduled, not completed
    shop.job()                                                                           # quoted
    assert lookup(shop) == []


def test_status_labels_and_filters(shop, owner):
    old, soon, later = shop.completed_job(), shop.completed_job(), shop.completed_job()
    set_ends(owner, old["id"], -5)
    set_ends(owner, soon["id"], 10)
    set_ends(owner, later["id"], 100)
    by_job = {r["job_id"]: r for r in lookup(shop)}
    assert (by_job[old["id"]]["status"], by_job[old["id"]]["days_left"]) == ("expired", -5)
    assert (by_job[soon["id"]]["status"], by_job[soon["id"]]["days_left"]) == ("expiring", 10)
    assert (by_job[later["id"]]["status"], by_job[later["id"]]["days_left"]) == ("active", 100)
    jobs = lambda **p: [r["job_id"] for r in lookup(shop, **p)]  # noqa: E731
    assert sorted(jobs(status="covered")) == sorted([soon["id"], later["id"]])        # still running
    assert jobs(status="expiring") == [soon["id"]] and jobs(status="expired") == [old["id"]]
    assert sorted(jobs(status="expiring", expiring_within_days=120)) == sorted([soon["id"], later["id"]])
    assert jobs(status="expiring", expiring_within_days=5) == []


def test_a_warranty_ending_today_is_still_covered(shop, owner):
    job = shop.completed_job()
    set_ends(owner, job["id"], 0)
    [row] = lookup(shop, status="covered")
    assert (row["days_left"], row["status"]) == (0, "expiring")


def test_the_order_is_soonest_first_for_expiring_and_latest_first_otherwise(shop, owner):
    a, b, c = shop.completed_job(), shop.completed_job(), shop.completed_job()
    for job, days in ((a, 20), (b, 5), (c, 12)):
        set_ends(owner, job["id"], days)
    assert [r["job_id"] for r in lookup(shop, status="expiring")] == [b["id"], c["id"], a["id"]]
    assert [r["job_id"] for r in lookup(shop)] == [a["id"], c["id"], b["id"]]


def test_search_by_name_phone_area_and_address_in_any_case(shop):
    other = shop.boss.post("/customers", json={"name": "Asha Patel", "phone": "9123456780", "address": "7 Green Park", "area": "Navrangpura"}).json()["id"]
    shop.completed_job()
    shop.completed_job(customer_id=other)
    ids = lambda **p: sorted({r["customer"]["id"] for r in lookup(shop, **p)})  # noqa: E731
    assert ids() == sorted([shop.customer, other])
    assert ids(q="MEHUL") == [shop.customer] and ids(q="patel") == [other]
    assert ids(q="3210") == [shop.customer] and ids(q="91234 567") == [other]           # last digits, and spaces ignored
    assert ids(q="navrang") == [other] and ids(q="shyamal") == [shop.customer] and ids(customer_id=other) == [other]
    assert ids(q="zzzz") == [] and ids(q="%") == []                                       # % is a plain character


@pytest.mark.parametrize("params", [{"status": "owing"}, {"expiring_within_days": 0}, {"expiring_within_days": 366}, {"limit": 0}, {"limit": 101},
                                    {"offset": -1}, {"q": "a\u0000b"}, {"q": "x" * 101}, {"customer_id": 0}])
def test_bad_parameters_are_rejected(shop, params):
    assert shop.boss.get("/warranties", params=params).status_code == 422


def test_paging(shop):
    for _ in range(3):
        shop.completed_job()
    assert len(lookup(shop, limit=2)) == 2 and len(lookup(shop, limit=2, offset=2)) == 1


def test_staff_can_look_up_warranties_technicians_cannot(shop):
    shop.completed_job()
    assert len(lookup(shop, client=shop.staff())) == 1
    assert shop.technician()["client"].get("/warranties").status_code == 403
    assert TestClient(app).get("/warranties").status_code == 401


def test_one_business_never_sees_anothers_warranties(shop, world):
    rival = Shop(world)
    shop.completed_job()
    assert lookup(rival) == [] and lookup(rival, q="mehul") == [] and lookup(rival, customer_id=shop.customer) == []


def test_row_level_security_alone_still_protects_warranty_data(shop, world):
    from sqlalchemy import text

    from app.db import get_engine

    rival = Shop(world)
    shop.completed_job()
    rival.completed_job()
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(shop.business)})
        assert conn.execute(text("SELECT count(*) FROM job_items WHERE warranty_ends_on IS NOT NULL")).scalar_one() == 1
