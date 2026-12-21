"""The office's morning glance, and the audit log viewer."""
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.timeutil import today_local
from tests.shop import Shop, TODAY, TOMORROW

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def glance(shop, client=None, **params):
    r = (client or shop.boss).get("/overview", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_an_empty_business_shows_zeros(shop):
    seen = glance(shop)
    assert seen["today"] == TODAY()
    assert all(seen[k] == 0 for k in ("jobs_today", "jobs_tomorrow", "overdue_jobs", "unconfirmed_tomorrow", "completed_not_invoiced",
                                      "unpaid_invoices", "reminders_due", "warranties_expiring", "technicians_owed_jobs"))
    assert seen["unpaid_total"] == "0.00" and seen["technicians_owed_total"] == "0.00"


def test_the_counts_reflect_what_needs_attention(shop, owner):
    tech = shop.technician("500.00")
    shop.job(tech=tech, day=TODAY())                                   # today
    shop.job(tech=tech, day=TODAY())
    tomorrow_a, tomorrow_b = shop.job(tech=tech, day=TOMORROW()), shop.job(tech=tech, day=TOMORROW())
    shop.boss.post(f"/jobs/{tomorrow_b['id']}/confirm")                # one of tomorrow's is confirmed
    overdue = shop.job(tech=tech, day=TODAY())
    owner.execute("UPDATE jobs SET scheduled_date = %s WHERE id = %s", (today_local() - timedelta(days=2), overdue["id"]))
    shop.job()                                                         # quoted: counts nowhere
    done = shop.completed_job(tech=tech)                               # completed, no bill yet
    billed = shop.completed_job(tech=tech)
    shop.boss.post(f"/jobs/{billed['id']}/invoice")                    # an unpaid bill of 3000
    seen = glance(shop)
    assert seen["jobs_today"] == 2 and seen["jobs_tomorrow"] == 2 and seen["overdue_jobs"] == 1 and seen["unconfirmed_tomorrow"] == 1
    assert seen["completed_not_invoiced"] == 1 and (seen["unpaid_invoices"], seen["unpaid_total"]) == (1, "3000.00")
    assert seen["reminders_due"] == 1 and done["id"]                    # tomorrow's confirmation reminders: confirming one skipped its reminder
    assert (seen["technicians_owed_jobs"], seen["technicians_owed_total"]) == (2, "1000.00")


def test_paying_a_bill_and_a_technician_updates_the_glance(shop):
    tech = shop.technician("500.00")
    job = shop.completed_job(tech=tech)
    invoice = shop.boss.post(f"/jobs/{job['id']}/invoice").json()
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"})
    shop.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": [job["id"]]})
    seen = glance(shop)
    assert (seen["unpaid_invoices"], seen["unpaid_total"], seen["technicians_owed_jobs"], seen["technicians_owed_total"]) == (0, "0.00", 0, "0.00")


def test_warranties_expiring_uses_the_chosen_window(shop, owner):
    job = shop.completed_job()
    owner.execute("UPDATE job_items SET warranty_ends_on = %s WHERE job_id = %s AND warranty_months > 0", (today_local() + timedelta(days=45), job["id"]))
    assert glance(shop)["warranties_expiring"] == 0 and glance(shop, expiring_within_days=60)["warranties_expiring"] == 1


@pytest.mark.parametrize("params", [{"expiring_within_days": 0}, {"expiring_within_days": 366}, {"expiring_within_days": "x"}])
def test_a_bad_window_is_rejected(shop, params):
    assert shop.boss.get("/overview", params=params).status_code == 422


def test_staff_see_everything_except_what_technicians_are_owed(shop):
    shop.completed_job(tech=shop.technician("500.00"))
    seen = glance(shop, client=shop.staff())
    assert seen["completed_not_invoiced"] == 1 and seen["technicians_owed_jobs"] is None and seen["technicians_owed_total"] is None
    assert "500" not in str(seen)


def test_technicians_and_visitors_cannot_see_the_overview(shop):
    assert shop.technician()["client"].get("/overview").status_code == 403
    assert TestClient(app).get("/overview").status_code == 401


def test_each_business_sees_only_its_own_numbers(shop, world):
    rival = Shop(world)
    shop.completed_job()
    shop.job(tech=shop.technician(), day=TOMORROW())
    seen = glance(rival)
    assert seen["jobs_tomorrow"] == 0 and seen["completed_not_invoiced"] == 0 and seen["reminders_due"] == 0 and seen["technicians_owed_total"] == "0.00"


# --- the audit log viewer ------------------------------------------------------------------------------------------------------

def audit(shop, client=None, **params):
    r = (client or shop.boss).get("/audit", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_the_owner_sees_who_did_what_newest_first(shop):
    job = shop.job(tech=shop.technician(), day=TOMORROW())
    shop.boss.post(f"/jobs/{job['id']}/cancel")
    entries = audit(shop)
    actions = [e["action"] for e in entries]
    assert actions.index("job_cancelled") < actions.index("job_created")                   # newest first
    cancelled = next(e for e in entries if e["action"] == "job_cancelled")
    assert (cancelled["entity"], cancelled["entity_id"], cancelled["user"]["id"]) == ("job", job["id"], shop.owner_user["id"])
    assert cancelled["user"]["name"] and cancelled["created_at"]


def test_the_audit_log_can_be_filtered(shop):
    tech = shop.technician()
    first, second = shop.job(tech=tech, day=TOMORROW()), shop.job(tech=tech, day=TOMORROW())
    shop.boss.post(f"/jobs/{second['id']}/cancel")
    assert [e["action"] for e in audit(shop, action="job_cancelled")] == ["job_cancelled"]
    assert {e["entity_id"] for e in audit(shop, entity="job", action="job_created")} == {first["id"], second["id"]}
    assert [e["action"] for e in audit(shop, entity_id=second["id"], entity="job")] == ["job_cancelled", "job_created"]
    assert all(e["user"]["id"] == shop.owner_user["id"] for e in audit(shop, user_id=shop.owner_user["id"]))
    assert audit(shop, action="nothing_like_this") == [] and len(audit(shop, limit=2)) == 2 and len(audit(shop, limit=2, offset=2)) == 2


def test_the_date_filter_uses_the_business_time_zone(shop, owner):
    shop.job(tech=shop.technician(), day=TOMORROW())
    entry = next(e for e in audit(shop) if e["action"] == "job_created")
    # 20:00 UTC on the previous calendar day is 01:30 today in Ahmedabad (UTC+5:30)
    owner.execute("UPDATE audit_log SET created_at = (CAST(%s AS date) - 1) + time '20:00' AT TIME ZONE 'UTC' WHERE id = %s", (today_local(), entry["id"]))
    assert entry["id"] in [e["id"] for e in audit(shop, date_from=TODAY(), date_to=TODAY())]
    assert entry["id"] not in [e["id"] for e in audit(shop, date_to=(today_local() - timedelta(days=1)).isoformat())]


def test_the_audit_log_never_contains_passwords_or_secrets(shop):
    member = shop.boss.post("/users", json={"name": "M", "phone": "7000012345", "password": "super-secret-passphrase", "role": "staff"}).json()
    shop.boss.post(f"/users/{member['id']}/reset-password", json={"new_password": "another-secret-passphrase"})
    text = str(audit(shop, limit=200))
    for secret in ("super-secret", "another-secret", "argon2", "password_hash", "token"):
        assert secret not in text, secret


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 201}, {"offset": -1}, {"entity_id": 0}, {"user_id": "x"}, {"date_from": "nope"}, {"action": "a\u0000b"}, {"action": "x" * 61}])
def test_bad_audit_filters_are_rejected(shop, params):
    assert shop.boss.get("/audit", params=params).status_code == 422


def test_only_the_owner_can_read_the_audit_log_and_nobody_can_change_it(shop):
    for client in (shop.staff(), shop.technician()["client"]):
        assert client.get("/audit").status_code == 403
    assert TestClient(app).get("/audit").status_code == 401
    for method in ("post", "put", "patch", "delete"):
        assert getattr(shop.boss, method)("/audit").status_code == 405                      # read only


def test_each_business_sees_only_its_own_audit_log(shop, world):
    rival = Shop(world)
    shop.job(tech=shop.technician(), day=TOMORROW())
    mine = {e["id"] for e in audit(shop, limit=200)}
    theirs = {e["id"] for e in audit(rival, limit=200)}
    assert mine and theirs and not (mine & theirs)
