"""The service report, and a customer's right to see their data and have it erased."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.timeutil import today_local
from tests.shop import Shop, TODAY, TOMORROW, add_months
from tests.test_photos import make_image, stored_files, upload
from tests.test_reminders import customer, day, everything

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


@pytest.fixture(autouse=True)
def private_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "uploads"))
    return tmp_path / "uploads"


def complete_with_note(shop, tech, note, **extra):
    job = shop.job(tech=tech, day=TODAY(), **extra)
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={"notes": note}).status_code == 200
    return job


# --- the service report ------------------------------------------------------------------------------------------------------------

def test_the_report_has_what_the_customer_needs_and_nothing_private(shop):
    shop.boss.patch("/business", json={"name": "Shah Pest Control", "phone": "9000000001", "address": "Satellite, Ahmedabad", "warranty_terms": "Not valid after renovation."})
    tech = shop.technician("777.77")
    tech_name = next(m["name"] for m in shop.boss.get("/users").json() if m["id"] == tech["id"])
    job = complete_with_note(shop, tech, "Sprayed kitchen and bedrooms.\nKeep the kitchen dry for 2 days.",
                             lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": shop.gel, "area_sqft": "300"}])
    response = shop.boss.get(f"/jobs/{job['id']}/report")
    page = response.text
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/html")
    for expected in ("Shah Pest Control", "Satellite, Ahmedabad", "SERVICE REPORT", f"Job #{job['id']}", "Mehul Shah", "12 Shyamal Society", "9876543210",
                     "Drilling", "1,200.00", add_months(today_local(), 24).strftime("%d %b %Y"), "Gel", "300.00", "No warranty",
                     "Notes from our technician", "Sprayed kitchen and bedrooms.", "Keep the kitchen dry for 2 days.", "Not valid after renovation."):
        assert expected in page, expected
    for private in ("₹", "2.50", "0.80", "3000", "240", "3240", "777.77", tech_name, "echnician pay"):
        assert private not in page, private


def test_without_a_note_the_notes_section_is_left_out(shop):
    job = shop.completed_job()
    assert "Notes from our technician" not in shop.boss.get(f"/jobs/{job['id']}/report").text


def test_the_report_escapes_hostile_text_and_is_sent_with_a_strict_policy(shop):
    shop.boss.patch("/business", json={"name": "<script>alert(1)</script> Co", "warranty_terms": "<img src=x onerror=alert(1)>"})
    hostile = customer(shop, "<iframe src=//evil.example></iframe>", "9000000041")
    tech = shop.technician()
    job = complete_with_note(shop, tech, "<script>alert('note')</script> done", customer_id=hostile)
    response = shop.boss.get(f"/jobs/{job['id']}/report")
    for raw in ("<script>", "<img", "<iframe"):
        assert raw not in response.text, raw
    assert "&lt;script&gt;alert(&#39;note&#39;)&lt;/script&gt; done" in response.text
    policy = response.headers["content-security-policy"]
    assert "default-src 'none'" in policy and "script-src" not in policy and response.headers["cache-control"] == "no-store"


def test_gujarati_names_and_notes_come_through_in_the_report(shop):
    cid = customer(shop, "રમેશ શાહ", "9000000042")
    job = complete_with_note(shop, shop.technician(), "રસોડામાં સ્પ્રે કર્યો.", customer_id=cid)
    page = shop.boss.get(f"/jobs/{job['id']}/report").text
    assert "રમેશ શાહ" in page and "રસોડામાં સ્પ્રે કર્યો." in page and 'charset="utf-8"' in page


@pytest.mark.parametrize("make", ["quoted", "scheduled", "cancelled"])
def test_only_a_completed_job_has_a_report(shop, make):
    tech = shop.technician()
    job = shop.job() if make == "quoted" else shop.job(tech=tech, day=TOMORROW())
    if make == "cancelled":
        shop.boss.post(f"/jobs/{job['id']}/cancel")
    response = shop.boss.get(f"/jobs/{job['id']}/report")
    assert response.status_code == 409 and "completed" in response.json()["detail"]


def test_report_roles_isolation_and_bad_ids(shop, world):
    rival = Shop(world)
    job = shop.completed_job()
    assert shop.staff().get(f"/jobs/{job['id']}/report").status_code == 200
    assert shop.technician()["client"].get(f"/jobs/{job['id']}/report").status_code == 403
    assert TestClient(app).get(f"/jobs/{job['id']}/report").status_code == 401
    missing, probe = rival.boss.get("/jobs/999999999/report"), rival.boss.get(f"/jobs/{job['id']}/report")
    assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json()
    for bad in ("abc", "0", "-1", "99999999999999999999"):
        assert shop.boss.get(f"/jobs/{bad}/report").status_code == 422


# --- export: everything we hold about one customer --------------------------------------------------------------------------------

def test_the_export_holds_everything_about_that_customer_and_nothing_private(shop):
    tech = shop.technician("777.77")
    job = complete_with_note(shop, tech, "Sprayed all rooms.")
    invoice = shop.boss.post(f"/jobs/{job['id']}/invoice").json()
    upload(shop.boss, job["id"], make_image())
    other = customer(shop, "Someone Else", "9000000043")
    shop.completed_job(customer_id=other)
    export = shop.boss.get(f"/customers/{shop.customer}/export")
    assert export.status_code == 200
    data = export.json()
    assert data["customer"]["name"] == "Mehul Shah" and data["customer"]["phone"] == "9876543210" and data["customer"]["anonymized_at"] is None
    assert [j["id"] for j in data["jobs"]] == [job["id"]] and data["jobs"][0]["completion_notes"] == "Sprayed all rooms."
    assert data["jobs"][0]["items"][0]["service_name"] == "Drilling" and data["jobs"][0]["items"][0]["amount"] == "3000.00"
    assert [i["invoice_number"] for i in data["invoices"]] == [invoice["invoice_number"]]
    assert len(data["photos"]) == 1 and set(data["photos"][0]) == {"id", "job_id", "created_at", "size_bytes"}      # a list, never the file
    assert data["exported_at"]
    assert "Someone Else" not in str(data) and "777.77" not in str(data) and "technician_cut" not in str(data)


def test_the_export_includes_reminders(shop):
    shop.job(tech=shop.technician(), day=day(1))
    data = shop.boss.get(f"/customers/{shop.customer}/export").json()
    assert [(r["kind"], r["status"]) for r in data["reminders"]] == [("job_confirmation", "pending")]


def test_only_the_owner_can_export_and_other_businesses_cannot(shop, world):
    rival = Shop(world)
    for client in (shop.staff(), shop.technician()["client"]):
        assert client.get(f"/customers/{shop.customer}/export").status_code == 403
    assert TestClient(app).get(f"/customers/{shop.customer}/export").status_code == 401
    missing, probe = rival.boss.get("/customers/999999999/export"), rival.boss.get(f"/customers/{shop.customer}/export")
    assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json() and "Mehul" not in probe.text
    for bad in ("abc", "0", "-1"):
        assert shop.boss.get(f"/customers/{bad}/export").status_code == 422


# --- erase -------------------------------------------------------------------------------------------------------------------------------

def erase(shop, cid=None, client=None, body=None, **kw):
    return (client or shop.boss).post(f"/customers/{cid or shop.customer}/erase", json=body if body is not None else {"confirm": "ERASE"}, **kw)


def test_erasing_a_customer_removes_everything_personal_but_keeps_the_books(shop, private_folder):
    tech = shop.technician("500.00")
    job = complete_with_note(shop, tech, "Customer is elderly, lives alone, key under the pot.")
    invoice = shop.boss.post(f"/jobs/{job['id']}/invoice").json()
    shop.boss.patch(f"/customers/{shop.customer}", json={"notes": "dog, prefers mornings"})
    upload(shop.boss, job["id"], make_image())
    scheduled = shop.job(tech=tech, day=day(2), notes="call before coming")
    assert len(stored_files(private_folder)) == 1

    response = erase(shop)
    assert response.status_code == 200 and response.json() == {"customer_id": shop.customer, "jobs_cleared": 2, "photos_deleted": 1}

    seen = shop.boss.get(f"/customers/{shop.customer}").json()
    assert seen["name"] == f"Erased customer #{shop.customer}" and seen["phone"] == "" and seen["address"] is None
    assert seen["area"] is None and seen["notes"] is None and seen["whatsapp_opt_out"] is True
    assert stored_files(private_folder) == []                                                          # the photo FILE is gone
    assert shop.boss.get(f"/jobs/{job['id']}/photos").json() == []
    for jid in (job["id"], scheduled["id"]):
        details = shop.boss.get(f"/jobs/{jid}").json()
        assert details["notes"] is None and details["completion_notes"] is None
        assert details["total_amount"] == "3000.00" and details["items"][0]["amount"] == "3000.00"     # the books still add up
    again = shop.boss.get(f"/invoices/{invoice['id']}").json()
    assert again["invoice_number"] == invoice["invoice_number"] and again["amount"] == "3000.00"
    assert again["customer"]["name"] == f"Erased customer #{shop.customer}" and again["customer"]["phone"] == ""
    assert shop.boss.get(f"/customers/{shop.customer}/export").json()["customer"]["anonymized_at"] is not None


def test_erasing_skips_pending_reminders_and_the_bill_page_stays_clean(shop):
    job = shop.completed_job()
    shop.job(tech=shop.technician(), day=day(1))
    assert any(r["status"] == "pending" for r in everything(shop))
    erase(shop)
    assert all(r["status"] != "pending" for r in everything(shop))
    invoice = shop.boss.post(f"/jobs/{job['id']}/invoice").json()
    page = shop.boss.get(f"/invoices/{invoice['id']}/bill").text
    assert f"Erased customer #{shop.customer}" in page and "Phone:" not in page.split("Services")[0].split("Billed to")[1]
    assert "Mehul" not in page and "9876543210" not in page


def test_an_erased_customer_is_not_findable_by_their_old_details_and_cannot_be_changed_or_given_jobs(shop):
    shop.completed_job()
    erase(shop)
    assert shop.boss.get("/customers", params={"q": "mehul"}).json() == [] and shop.boss.get("/customers", params={"q": "3210"}).json() == []
    assert shop.boss.get("/warranties", params={"q": "mehul"}).json() == []
    assert shop.boss.get("/warranties", params={"customer_id": shop.customer}).json()[0]["customer"]["name"].startswith("Erased customer")
    edit = shop.boss.patch(f"/customers/{shop.customer}", json={"name": "Back again", "whatsapp_opt_out": False})
    assert edit.status_code == 409 and "erased" in edit.json()["detail"]
    new_job = shop.boss.post("/jobs", json={"customer_id": shop.customer, "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]})
    assert new_job.status_code == 409 and "erased" in new_job.json()["detail"]
    assert shop.boss.get(f"/customers/{shop.customer}").json()["whatsapp_opt_out"] is True


def test_erasing_touches_nobody_else(shop):
    other = customer(shop, "Someone Else", "9000000044", address="7 Green Park", notes="keep me")
    other_job = shop.completed_job(customer_id=other)
    shop.completed_job()
    erase(shop)
    kept = shop.boss.get(f"/customers/{other}").json()
    assert (kept["name"], kept["address"], kept["notes"], kept["whatsapp_opt_out"]) == ("Someone Else", "7 Green Park", "keep me", False)
    assert shop.boss.get(f"/jobs/{other_job['id']}").json()["status"] == "completed"


@pytest.mark.parametrize("body", [{}, {"confirm": "erase"}, {"confirm": "YES"}, {"confirm": ""}, {"confirm": None}, {"confirm": True}, {"sure": "ERASE"}])
def test_erasing_needs_the_exact_confirmation_word(shop, body):
    assert erase(shop, body=body).status_code == 422
    assert shop.boss.get(f"/customers/{shop.customer}").json()["name"] == "Mehul Shah"


def test_a_customer_can_only_be_erased_once_and_one_with_no_jobs_can_be_erased(shop):
    lonely = customer(shop, "No Jobs Yet", "9000000045")
    assert erase(shop, lonely).json() == {"customer_id": lonely, "jobs_cleared": 0, "photos_deleted": 0}
    second = erase(shop, lonely)
    assert second.status_code == 409 and "already" in second.json()["detail"]


def test_only_the_owner_can_erase_and_other_businesses_cannot(shop, world):
    rival = Shop(world)
    for client in (shop.staff(), shop.technician()["client"]):
        assert erase(shop, client=client).status_code == 403
    assert erase(shop, client=TestClient(app)).status_code == 401
    missing, probe = erase(rival, 999999999), erase(rival, shop.customer)
    assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json()
    assert erase(shop, headers={"Origin": "https://evil.example"}).status_code == 403
    assert shop.boss.get(f"/customers/{shop.customer}").json()["name"] == "Mehul Shah"             # nothing above erased anyone
    for bad in ("abc", "0", "-1"):
        assert shop.boss.post(f"/customers/{bad}/erase", json={"confirm": "ERASE"}).status_code == 422


def test_an_erasure_is_recorded_with_counts_only(shop, owner):
    job = shop.completed_job()
    upload(shop.boss, job["id"], make_image())
    erase(shop)
    row = owner.execute("SELECT action, entity, entity_id, detail FROM audit_log WHERE business_id = %s AND action = 'customer_erased'", (shop.business,)).fetchone()
    assert row == ("customer_erased", "customer", shop.customer, {"jobs": 1, "photos": 1})
    assert "Mehul" not in str(row) and "9876543210" not in str(row)
