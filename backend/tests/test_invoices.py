"""Invoices: numbering, payment, the printable bill, and keeping businesses and roles apart."""
import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.invoices import inr
from app.main import app
from app.timeutil import today_local
from tests.helpers import logged_in
from tests.shop import Shop, add_months

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def invoice_for(client, job_id):
    return client.post(f"/jobs/{job_id}/invoice")


def make_invoice(shop, **job_extra):
    job = shop.completed_job(**job_extra)
    response = invoice_for(shop.boss, job["id"])
    assert response.status_code == 201, response.text
    return job, response.json()


# --- the Indian way of writing rupees -----------------------------------------------------------------------------

@pytest.mark.parametrize("value, expected", [
    ("0", "₹0.00"), ("5", "₹5.00"), ("999.5", "₹999.50"), ("1000", "₹1,000.00"), ("3000", "₹3,000.00"),
    ("99999.99", "₹99,999.99"), ("100000", "₹1,00,000.00"), ("123456.7", "₹1,23,456.70"),
    ("12345678.9", "₹1,23,45,678.90"), ("50000000", "₹5,00,00,000.00"), ("-1500", "-₹1,500.00"),
])
def test_rupees_use_indian_digit_grouping(value, expected):
    assert inr(value) == expected


# --- making an invoice -------------------------------------------------------------------------------------------

def test_a_completed_job_gets_a_numbered_unpaid_invoice(shop):
    job, invoice = make_invoice(shop)
    assert invoice["invoice_number"] == "INV-00001" and invoice["status"] == "unpaid"
    assert invoice["amount"] == job["total_amount"] == "3000.00"
    assert invoice["paid_at"] is None and invoice["payment_method"] is None and invoice["job_id"] == job["id"]
    assert invoice["customer"] == {"id": shop.customer, "name": "Mehul Shah", "phone": "9876543210",
                                   "address": "12 Shyamal Society", "area": "Satellite"}
    only = invoice["items"][0]
    assert (only["service_name"], only["area_sqft"], only["rate_per_sqft"], only["amount"], only["warranty_months"]) == \
        ("Drilling", "1200.00", "2.50", "3000.00", 24)
    assert only["warranty_ends_on"] == add_months(today_local(), 24).isoformat()
    assert invoice["service_completed_at"] is not None


def test_numbers_run_one_two_three_for_each_business_on_its_own(shop, world):
    rival = Shop(world)
    numbers = [make_invoice(shop)[1]["invoice_number"] for _ in range(3)]
    assert numbers == ["INV-00001", "INV-00002", "INV-00003"]
    assert make_invoice(rival)[1]["invoice_number"] == "INV-00001"      # another business starts at 1


def test_a_refused_attempt_never_uses_up_a_number(shop):
    first_job, first = make_invoice(shop)
    quoted = shop.job()                                                  # not completed
    assert invoice_for(shop.boss, quoted["id"]).status_code == 409       # refused...
    assert invoice_for(shop.boss, first_job["id"]).status_code == 409    # ...and again: the job already has one
    assert invoice_for(shop.boss, 999999999).status_code == 404
    _, second = make_invoice(shop)
    assert (first["invoice_number"], second["invoice_number"]) == ("INV-00001", "INV-00002")   # no gap


def test_only_a_completed_job_can_be_invoiced(shop):
    tech = shop.technician()
    scheduled = shop.job(tech=tech, day=(today_local()).isoformat())
    quoted = shop.job()
    cancelled = shop.job()
    shop.boss.post(f"/jobs/{cancelled['id']}/cancel")
    for job in (scheduled, quoted, cancelled):
        r = invoice_for(shop.boss, job["id"])
        assert r.status_code == 409 and "completed" in r.json()["detail"]
    assert shop.boss.get("/invoices").json() == []


def test_a_job_gets_only_one_invoice(shop):
    job, _ = make_invoice(shop)
    again = invoice_for(shop.boss, job["id"])
    assert again.status_code == 409 and "already has an invoice" in again.json()["detail"]
    assert len(shop.boss.get("/invoices").json()) == 1


def test_staff_can_make_invoices_too(shop):
    job = shop.completed_job()
    assert invoice_for(shop.staff(), job["id"]).status_code == 201


def test_later_price_changes_never_change_an_invoice(shop):
    job, invoice = make_invoice(shop)
    shop.boss.patch(f"/services/{shop.drilling}", json={"rate_per_sqft": "99.00", "warranty_months": 1})
    again = shop.boss.get(f"/invoices/{invoice['id']}").json()
    assert again["amount"] == "3000.00" and again["items"][0]["rate_per_sqft"] == "2.50"
    assert again["items"][0]["warranty_ends_on"] == add_months(today_local(), 24).isoformat()


def test_the_invoice_shows_my_business_details_as_they_are_now(shop):
    shop.boss.patch("/business", json={"name": "Shah Pest Control", "phone": "9000000001", "upi_id": "shahpest@okaxis"})
    _, invoice = make_invoice(shop)
    assert invoice["business"]["name"] == "Shah Pest Control" and invoice["business"]["upi_id"] == "shahpest@okaxis"


def test_the_invoice_never_shows_the_technician_or_their_pay(shop):
    tech = shop.technician("777.77")
    job, invoice = make_invoice(shop, tech=tech)
    text = shop.boss.get(f"/invoices/{invoice['id']}").text
    assert "technician" not in text.lower() and "777.77" not in text and job["technician"]["name"] not in text


# --- listing and finding ----------------------------------------------------------------------------------------

def test_the_list_is_newest_first_and_filters_work(shop):
    other_customer = shop.boss.post("/customers", json={"name": "Asha Patel", "phone": "9123456780"}).json()["id"]
    _, a = make_invoice(shop)
    _, b = make_invoice(shop, customer_id=other_customer)
    _, c = make_invoice(shop)
    shop.boss.post(f"/invoices/{b['id']}/pay", json={"payment_method": "cash"})
    ids = lambda **p: [i["id"] for i in shop.boss.get("/invoices", params=p).json()]  # noqa: E731
    assert ids() == [c["id"], b["id"], a["id"]]
    assert ids(status="unpaid") == [c["id"], a["id"]] and ids(status="paid") == [b["id"]]
    assert ids(customer_id=other_customer) == [b["id"]]
    assert ids(job_id=b["job_id"]) == [b["id"]] and ids(job_id=a["job_id"]) == [a["id"]]   # a job's own bill
    assert ids(job_id=999_999_999) == []                                                   # no such job: an empty list, not an error
    assert ids(q="inv-00002") == [b["id"]] and ids(q="asha") == [b["id"]] and ids(q="mehul") == [c["id"], a["id"]]
    assert ids(q="%") == [] and ids(q="zzz") == []                        # % is a plain character
    assert len(ids(limit=2)) == 2 and ids(limit=2, offset=2) == [a["id"]]
    row = shop.boss.get("/invoices", params={"q": "INV-00002"}).json()[0]
    assert row["customer_name"] == "Asha Patel" and row["status"] == "paid" and row["payment_method"] == "cash"


@pytest.mark.parametrize("params", [{"status": "owing"}, {"limit": 0}, {"limit": 101}, {"offset": -1},
                                    {"q": "a\u0000b"}, {"q": "x" * 101}, {"customer_id": 0}, {"job_id": 0}, {"job_id": "abc"}, {"job_id": -1}])
def test_bad_list_filters_are_rejected(shop, params):
    assert shop.boss.get("/invoices", params=params).status_code == 422


@pytest.mark.parametrize("bad_id", ["abc", "0", "-1", "99999999999999999999"])
def test_bad_invoice_ids_are_rejected_cleanly(shop, bad_id):
    for call in (lambda: shop.boss.get(f"/invoices/{bad_id}"), lambda: shop.boss.get(f"/invoices/{bad_id}/bill"),
                 lambda: shop.boss.post(f"/invoices/{bad_id}/pay", json={"payment_method": "cash"}),
                 lambda: shop.boss.post(f"/invoices/{bad_id}/undo-payment"), lambda: shop.boss.post(f"/jobs/{bad_id}/invoice")):
        assert call().status_code == 422


# --- payment -----------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("method", ["cash", "upi", "other"])
def test_recording_a_payment(shop, method):
    _, invoice = make_invoice(shop)
    paid = shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": method}).json()
    assert paid["status"] == "paid" and paid["payment_method"] == method and paid["paid_at"] is not None
    assert shop.boss.get("/invoices", params={"status": "paid"}).json()[0]["id"] == invoice["id"]


@pytest.mark.parametrize("bad", [{"payment_method": "card"}, {"payment_method": ""}, {"payment_method": None},
                                 {"payment_method": 5}, {}, {"payment_method": "CASH"}])
def test_bad_payment_methods_are_rejected(shop, bad):
    _, invoice = make_invoice(shop)
    assert shop.boss.post(f"/invoices/{invoice['id']}/pay", json=bad).status_code == 422
    assert shop.boss.get(f"/invoices/{invoice['id']}").json()["status"] == "unpaid"


def test_paying_twice_is_refused_and_keeps_the_first_payment(shop):
    _, invoice = make_invoice(shop)
    first = shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"}).json()
    again = shop.staff().post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "upi"})
    assert again.status_code == 409 and "already paid" in again.json()["detail"]
    now = shop.boss.get(f"/invoices/{invoice['id']}").json()
    assert (now["payment_method"], now["paid_at"]) == ("cash", first["paid_at"])


def test_only_the_owner_can_undo_a_payment(shop):
    _, invoice = make_invoice(shop)
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"})
    assert shop.staff().post(f"/invoices/{invoice['id']}/undo-payment").status_code == 403
    assert shop.boss.get(f"/invoices/{invoice['id']}").json()["status"] == "paid"
    undone = shop.boss.post(f"/invoices/{invoice['id']}/undo-payment").json()
    assert undone["status"] == "unpaid" and undone["paid_at"] is None and undone["payment_method"] is None
    assert shop.boss.post(f"/invoices/{invoice['id']}/undo-payment").status_code == 409   # nothing left to undo
    assert shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "upi"}).json()["payment_method"] == "upi"


def test_payment_and_undo_are_audited(shop, owner):
    _, invoice = make_invoice(shop)
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "upi"})
    shop.boss.post(f"/invoices/{invoice['id']}/undo-payment")
    rows = owner.execute("SELECT action, detail FROM audit_log WHERE business_id = %s AND entity = 'invoice' ORDER BY id",
                         (shop.business,)).fetchall()
    assert rows == [("invoice_created", {"number": "INV-00001"}), ("invoice_paid", {"method": "upi"}), ("invoice_payment_undone", {})]


def test_the_database_refuses_inconsistent_payment_data(shop, owner):
    job = shop.completed_job()
    insert = "INSERT INTO invoices (business_id, job_id, invoice_number, amount, status, {cols}) VALUES (%s, %s, 'X-1', 1, %s, {vals})"
    with pytest.raises(psycopg.errors.CheckViolation):    # paid, but no payment time or method
        owner.execute("INSERT INTO invoices (business_id, job_id, invoice_number, amount, status) VALUES (%s, %s, 'X-1', 1, 'paid')",
                      (shop.business, job["id"]))
    with pytest.raises(psycopg.errors.CheckViolation):    # unpaid, yet carrying a payment method
        owner.execute("INSERT INTO invoices (business_id, job_id, invoice_number, amount, status, payment_method) "
                      "VALUES (%s, %s, 'X-2', 1, 'unpaid', 'cash')", (shop.business, job["id"]))
    assert insert  # (the two statements above are the cases; kept as one readable template)


# --- the printable bill -----------------------------------------------------------------------------------------

def test_the_bill_page_has_everything_the_customer_needs(shop):
    shop.boss.patch("/business", json={"name": "Shah Pest Control", "phone": "9000000001", "address": "Satellite, Ahmedabad",
                                       "upi_id": "shahpest@okaxis", "warranty_terms": "Not valid after renovation."})
    _, invoice = make_invoice(shop, lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": shop.gel, "area_sqft": "300"}])
    response = shop.boss.get(f"/invoices/{invoice['id']}/bill")
    page = response.text
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/html")
    for expected in ("Shah Pest Control", "Satellite, Ahmedabad", "9000000001", "INVOICE", "INV-00001", "Mehul Shah",
                     "12 Shyamal Society", "9876543210", "Drilling", "Gel", "1,200.00", "₹2.50", "₹3,000.00", "₹240.00",
                     "₹3,240.00", "UNPAID", "shahpest@okaxis", "Not valid after renovation."):
        assert expected in page, expected
    assert f"Drilling (24 months)" in page and add_months(today_local(), 24).strftime("%d %b %Y") in page
    assert "Gel (0 months)" not in page            # a service without a warranty is not listed in the warranty table


def test_the_bill_shows_paid_after_payment(shop):
    _, invoice = make_invoice(shop)
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"})
    page = shop.boss.get(f"/invoices/{invoice['id']}/bill").text
    assert "PAID" in page and "UNPAID" not in page and "Paid in cash" in page


def test_the_bill_never_shows_the_technician_or_their_pay(shop):
    tech = shop.technician("777.77")
    job, invoice = make_invoice(shop, tech=tech)
    page = shop.boss.get(f"/invoices/{invoice['id']}/bill").text
    assert "777.77" not in page and job["technician"]["name"] not in page and "echnician" not in page


def test_customer_text_is_escaped_so_it_cannot_inject_markup(shop):
    shop.boss.patch("/business", json={"name": "<b>Evil</b> & Sons", "address": '"><img src=x onerror=alert(1)>',
                                       "warranty_terms": "<script>alert('terms')</script>"})
    shop.boss.patch(f"/services/{shop.drilling}", json={"name": "<i>Drill</i>"})
    customer = shop.boss.post("/customers", json={"name": "<script>alert(1)</script>", "phone": "9000000099",
                                                  "address": "<iframe src=//evil.example></iframe>", "area": "&lt;already&gt;"}).json()["id"]
    _, invoice = make_invoice(shop, customer_id=customer)
    page = shop.boss.get(f"/invoices/{invoice['id']}/bill").text
    for raw in ("<script>", "<img", "<iframe", "<b>Evil", "<i>Drill", "onerror=alert(1)>"):
        assert raw not in page, raw
    for escaped in ("&lt;script&gt;alert(1)&lt;/script&gt;", "&lt;b&gt;Evil&lt;/b&gt; &amp; Sons", "&lt;i&gt;Drill&lt;/i&gt;",
                    "&lt;iframe src=//evil.example&gt;&lt;/iframe&gt;", "&amp;lt;already&amp;gt;"):
        assert escaped in page, escaped


def test_the_bill_is_sent_with_a_policy_that_forbids_scripts_and_caching(shop):
    _, invoice = make_invoice(shop)
    headers = shop.boss.get(f"/invoices/{invoice['id']}/bill").headers
    policy = headers["content-security-policy"]
    assert "default-src 'none'" in policy and "script-src" not in policy and "frame-ancestors 'none'" in policy
    assert "form-action 'none'" in policy and "base-uri 'none'" in policy
    assert headers["cache-control"] == "no-store" and headers["x-frame-options"] == "DENY" and headers["x-content-type-options"] == "nosniff"


def test_names_in_gujarati_and_hindi_come_through(shop):
    customer = shop.boss.post("/customers", json={"name": "રમેશ શાહ", "phone": "9000000088", "address": "सैटेलाइट, अहमदाबाद"}).json()["id"]
    _, invoice = make_invoice(shop, customer_id=customer)
    response = shop.boss.get(f"/invoices/{invoice['id']}/bill")
    assert "રમેશ શાહ" in response.text and "सैटेलाइट, अहमदाबाद" in response.text
    assert 'charset="utf-8"' in response.text


def test_the_bill_dates_use_the_business_time_zone(shop, owner):
    _, invoice = make_invoice(shop)
    # Pretend it was issued at 23:30 UTC yesterday: that is already today, 05:00, in Ahmedabad (UTC+5:30).
    owner.execute("UPDATE invoices SET issued_at = (CAST(%s AS date) - 1) + time '23:30' AT TIME ZONE 'UTC' WHERE id = %s",
                  (today_local(), invoice["id"]))
    assert today_local().strftime("%d %b %Y") in shop.boss.get(f"/invoices/{invoice['id']}/bill").text.split("Date:")[1][:20]


# --- who may do what ---------------------------------------------------------------------------------------------

def test_technicians_cannot_touch_invoices_at_all(shop):
    job, invoice = make_invoice(shop)
    tech = shop.technician()["client"]
    pay = {"payment_method": "cash"}
    for call in (lambda: tech.post(f"/jobs/{job['id']}/invoice"), lambda: tech.get("/invoices"),
                 lambda: tech.get(f"/invoices/{invoice['id']}"), lambda: tech.get(f"/invoices/{invoice['id']}/bill"),
                 lambda: tech.post(f"/invoices/{invoice['id']}/pay", json=pay), lambda: tech.post(f"/invoices/{invoice['id']}/undo-payment")):
        assert call().status_code == 403
    assert shop.boss.get(f"/invoices/{invoice['id']}").json()["status"] == "unpaid"


def test_every_invoice_endpoint_needs_a_login():
    anonymous = TestClient(app)
    for call in (lambda: anonymous.post("/jobs/1/invoice"), lambda: anonymous.get("/invoices"), lambda: anonymous.get("/invoices/1"),
                 lambda: anonymous.get("/invoices/1/bill"), lambda: anonymous.post("/invoices/1/pay", json={"payment_method": "cash"}),
                 lambda: anonymous.post("/invoices/1/undo-payment")):
        assert call().status_code == 401


def test_changes_from_a_foreign_origin_are_refused(shop):
    job = shop.completed_job()
    evil = {"Origin": "https://evil.example"}
    assert shop.boss.post(f"/jobs/{job['id']}/invoice", headers=evil).status_code == 403
    invoice = invoice_for(shop.boss, job["id"]).json()
    assert shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"}, headers=evil).status_code == 403
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"})
    assert shop.boss.post(f"/invoices/{invoice['id']}/undo-payment", headers=evil).status_code == 403
    assert shop.boss.get(f"/invoices/{invoice['id']}").json()["status"] == "paid"


# --- one business must never see or change another's bills -------------------------------------------------------

def test_one_business_cannot_see_or_change_anothers_invoices(shop, world, owner):
    rival = Shop(world)
    job, invoice = make_invoice(shop)

    assert rival.boss.get("/invoices").json() == []
    assert rival.boss.get("/invoices", params={"q": "mehul"}).json() == []
    assert rival.boss.get("/invoices", params={"job_id": job["id"]}).json() == []     # asking for our job by its id finds nothing
    missing = rival.boss.get("/invoices/999999999")
    probes = [rival.boss.get(f"/invoices/{invoice['id']}"), rival.boss.get(f"/invoices/{invoice['id']}/bill"),
              rival.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"}),
              rival.boss.post(f"/invoices/{invoice['id']}/undo-payment"), rival.boss.post(f"/jobs/{job['id']}/invoice")]
    for probe in probes:
        assert probe.status_code == 404 and "Mehul" not in probe.text and "3000" not in probe.text
    assert missing.status_code == 404
    row = owner.execute("SELECT status FROM invoices WHERE id = %s", (invoice["id"],)).fetchone()
    assert row == ("unpaid",)


def test_row_level_security_alone_still_protects_invoices(shop, world):
    """Defence in depth: a query with NO business filter still sees only the caller's own invoices."""
    from sqlalchemy import text

    from app.db import get_engine

    rival = Shop(world)
    make_invoice(shop)
    make_invoice(rival)
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(shop.business)})
        count = conn.execute(text("SELECT count(*) FROM invoices")).scalar_one()
    assert count == 1


# --- finding the finished jobs that still need a bill (the Money page) -----------------------------------------------

def test_finished_jobs_without_a_bill_can_be_listed_and_match_what_home_counts(shop, world):
    a, b, c = shop.completed_job(), shop.completed_job(), shop.completed_job()
    open_job = shop.job(day=shop.today)                                   # not finished: never "to be billed"
    assert invoice_for(shop.boss, b["id"]).status_code == 201
    ids = lambda **p: [j["id"] for j in shop.boss.get("/jobs", params=p).json()]  # noqa: E731
    assert ids(status="completed", invoiced=False) == [a["id"], c["id"]]       # the two with no bill
    assert ids(status="completed", invoiced=True) == [b["id"]]                 # the one with a bill
    assert open_job["id"] in ids(invoiced=False) and open_job["id"] not in ids(status="completed", invoiced=False)
    assert len(ids(status="completed")) == 3                                   # no filter: all of them
    # The list and Home's number are the same rule, so they can never disagree.
    assert len(ids(status="completed", invoiced=False)) == shop.boss.get("/overview").json()["completed_not_invoiced"]
    invoice_for(shop.boss, a["id"])
    assert ids(status="completed", invoiced=False) == [c["id"]]
    assert len(ids(status="completed", invoiced=False)) == shop.boss.get("/overview").json()["completed_not_invoiced"]
    # Another business's finished jobs are never in the list.
    rival = Shop(world)
    rival_job = rival.completed_job()
    assert rival_job["id"] not in ids(status="completed", invoiced=False)
    assert [j["id"] for j in rival.boss.get("/jobs", params={"status": "completed", "invoiced": False}).json()] == [rival_job["id"]]


@pytest.mark.parametrize("value", ["maybe", "2", ""])
def test_a_bad_invoiced_filter_is_refused(shop, value):
    assert shop.boss.get("/jobs", params={"invoiced": value}).status_code == 422
