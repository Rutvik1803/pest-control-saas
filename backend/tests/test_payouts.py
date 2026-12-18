"""Technician payouts: what is owed, paying with a receipt, voiding, history, correcting pay, and keeping everything owner-only
and inside one business."""
import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.shop import Shop

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def summary(shop):
    return {row["technician_id"]: row for row in shop.boss.get("/payouts/summary").json()}


def unpaid(shop, tech):
    return shop.boss.get("/payouts/jobs", params={"technician_id": tech["id"]}).json()


def pay(shop, tech, job_ids, **extra):
    return shop.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": job_ids, **extra})


def void(shop, payout_id, client=None, **kw):
    return (client or shop.boss).post(f"/payouts/{payout_id}/void", **kw)


def paid(shop, tech, job_ids, **extra):
    """Pay and return the receipt as JSON (asserting it worked)."""
    response = pay(shop, tech, job_ids, **extra)
    assert response.status_code == 201, response.text
    return response.json()


def done(shop, tech, n=1):
    return [shop.completed_job(tech=tech)["id"] for _ in range(n)]


# --- what is owed -----------------------------------------------------------------------------------------------

def test_each_technician_is_owed_their_own_pay_for_their_completed_jobs(shop):
    a, b, idle = shop.technician("400.10"), shop.technician("650.55"), shop.technician("900.00")
    done(shop, a, 3)
    done(shop, b, 2)
    shop.job(tech=a, day=shop.today)              # scheduled, not completed: owes nothing yet
    shop.job()                                    # quoted
    rows = summary(shop)
    assert (rows[a["id"]]["unpaid_jobs"], rows[a["id"]]["unpaid_total"]) == (3, "1200.30")
    assert (rows[b["id"]]["unpaid_jobs"], rows[b["id"]]["unpaid_total"]) == (2, "1301.10")
    assert (rows[idle["id"]]["unpaid_jobs"], rows[idle["id"]]["unpaid_total"]) == (0, "0.00")
    assert all(r["paid_jobs"] == 0 and r["paid_total"] == "0.00" for r in rows.values())


def test_the_summary_lists_deactivated_technicians_but_never_staff_or_owners(shop):
    gone = shop.technician("500.00")
    done(shop, gone, 1)
    shop.boss.post(f"/users/{gone['id']}/deactivate")
    shop.boss.post("/users", json={"name": "Office", "phone": "7000000001", "password": "a-long-password", "role": "staff"})
    rows = summary(shop)
    assert rows[gone["id"]]["is_active"] is False and rows[gone["id"]]["unpaid_total"] == "500.00"   # still owed
    assert set(rows) == {gone["id"]}


def test_the_job_list_shows_only_that_technicians_completed_jobs_oldest_first(shop):
    a, b = shop.technician("400.00"), shop.technician("500.00")
    mine = done(shop, a, 3)
    done(shop, b, 2)
    shop.job(tech=a, day=shop.today)
    listed = unpaid(shop, a)
    assert [j["job_id"] for j in listed] == mine
    assert all(j["technician_cut"] == "400.00" and j["customer_name"] == "Mehul Shah" and j["technician_paid_at"] is None for j in listed)


def test_a_job_with_no_pay_set_is_flagged_so_it_is_not_forgotten(shop):
    unset = shop.technician("0")
    done(shop, unset, 2)
    assert summary(shop)[unset["id"]]["unpaid_jobs_with_no_pay_set"] == 2


# --- paying ---------------------------------------------------------------------------------------------------------

def test_paying_marks_exactly_those_jobs_and_returns_the_total(shop):
    tech = shop.technician("400.10")
    jobs = done(shop, tech, 4)
    result = pay(shop, tech, jobs[:3])
    body = result.json()
    assert result.status_code == 201
    assert (body["receipt_number"], body["technician_id"], body["jobs"], body["total"]) == ("PAY-00001", tech["id"], 3, "1200.30")
    row = summary(shop)[tech["id"]]
    assert (row["unpaid_jobs"], row["unpaid_total"], row["paid_jobs"], row["paid_total"]) == (1, "400.10", 3, "1200.30")
    assert [j["job_id"] for j in unpaid(shop, tech)] == [jobs[3]]
    paid = shop.boss.get("/payouts/jobs", params={"technician_id": tech["id"], "status": "paid"}).json()
    assert [j["job_id"] for j in paid] == jobs[:3] and all(j["technician_paid_at"] for j in paid)
    assert len(shop.boss.get("/payouts/jobs", params={"technician_id": tech["id"], "status": "all"}).json()) == 4


def test_the_amounts_add_up_exactly_with_no_rounding_error(shop):
    tech = shop.technician("0.10")
    jobs = done(shop, tech, 3)
    assert pay(shop, tech, jobs).json()["total"] == "0.30"      # as floats this would be 0.30000000000000004


def test_paying_is_all_or_nothing(shop):
    a, b = shop.technician("400.00"), shop.technician("500.00")
    mine, theirs = done(shop, a, 2), done(shop, b, 1)
    scheduled = shop.job(tech=a, day=shop.today)["id"]
    first = pay(shop, a, [mine[0]])
    assert first.status_code == 201
    for bad in ([mine[0], mine[1]],                 # one is already paid
                [mine[1], theirs[0]],               # one is another technician's
                [mine[1], scheduled],               # one is not completed
                [mine[1], 999999999]):              # one does not exist
        refused = pay(shop, a, bad)
        assert refused.status_code == 409 and "Nothing was changed" in refused.json()["detail"]
    row = summary(shop)
    assert (row[a["id"]]["paid_jobs"], row[a["id"]]["unpaid_jobs"]) == (1, 1)    # only the first payout happened
    assert row[b["id"]]["paid_jobs"] == 0


def test_a_job_can_never_be_paid_out_twice(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    assert pay(shop, tech, jobs).status_code == 201
    assert pay(shop, tech, jobs).status_code == 409
    assert summary(shop)[tech["id"]]["paid_total"] == "400.00"


def test_the_expected_total_protects_against_a_stale_screen(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 3)
    stale = pay(shop, tech, jobs, expected_total="800.00")
    assert stale.status_code == 409 and "different amount" in stale.json()["detail"]
    assert summary(shop)[tech["id"]]["paid_jobs"] == 0
    assert pay(shop, tech, jobs, expected_total="1200.00").status_code == 201


def test_the_same_job_listed_twice_is_paid_once(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    result = pay(shop, tech, [jobs[0], jobs[0], jobs[0]])
    assert result.json()["jobs"] == 1 and result.json()["total"] == "400.00"


def test_a_deactivated_technician_can_still_be_paid(shop):
    tech = shop.technician("500.00")
    jobs = done(shop, tech, 1)
    shop.boss.post(f"/users/{tech['id']}/deactivate")
    assert pay(shop, tech, jobs).status_code == 201


@pytest.mark.parametrize("bad", [
    {"job_ids": []}, {"job_ids": [0]}, {"job_ids": [-1]}, {"job_ids": ["abc"]}, {"job_ids": None},
    {"job_ids": list(range(1, 202))},                                           # more than 200
    {"job_ids": [2**63]}, {"technician_id": 0}, {"technician_id": "x"},
    {"expected_total": "-1"}, {"expected_total": "NaN"}, {"expected_total": "1.234"}, {"expected_total": "abc"},
])
def test_bad_payout_input_is_rejected_and_nothing_changes(shop, bad):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    body = {"technician_id": tech["id"], "job_ids": jobs, **bad}
    assert shop.boss.post("/payouts/pay", json=body).status_code == 422
    assert summary(shop)[tech["id"]]["paid_jobs"] == 0


# --- voiding a receipt ---------------------------------------------------------------------------------------------

def test_voiding_a_payout_makes_its_jobs_unpaid_again_and_keeps_the_receipt(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 3)
    receipt = paid(shop, tech, jobs)
    voided = void(shop, receipt["payout_id"])
    assert voided.status_code == 200 and voided.json()["voided_at"] is not None and voided.json()["paid_by_name"]
    row = summary(shop)[tech["id"]]
    assert (row["unpaid_jobs"], row["unpaid_total"], row["paid_jobs"], row["paid_total"]) == (3, "1200.00", 0, "0.00")
    kept = shop.boss.get(f"/payouts/{receipt['payout_id']}").json()           # the receipt is still there
    assert kept["voided_at"] is not None and len(kept["items"]) == 3
    assert paid(shop, tech, jobs)["receipt_number"] == "PAY-00002"             # the jobs can be paid again, on a new receipt


def test_a_receipt_can_only_be_voided_once_and_a_missing_one_is_404(shop):
    tech = shop.technician("400.00")
    receipt = paid(shop, tech, done(shop, tech, 1))
    assert void(shop, receipt["payout_id"]).status_code == 200
    again = void(shop, receipt["payout_id"])
    assert again.status_code == 409 and "already voided" in again.json()["detail"]
    assert void(shop, 999999999).status_code == 404


def test_voiding_changes_nothing_about_other_receipts(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 4)
    first, second = paid(shop, tech, jobs[:2]), paid(shop, tech, jobs[2:])
    void(shop, first["payout_id"])
    row = summary(shop)[tech["id"]]
    assert (row["unpaid_jobs"], row["paid_jobs"]) == (2, 2)
    assert [j["job_id"] for j in unpaid(shop, tech)] == jobs[:2]
    assert shop.boss.get(f"/payouts/{second['payout_id']}").json()["voided_at"] is None


# --- receipts and history ------------------------------------------------------------------------------------------

def test_every_payout_gets_its_own_receipt_with_the_jobs_and_amounts_frozen(shop):
    tech = shop.technician("400.10")
    tech_name = next(m["name"] for m in shop.boss.get("/users").json() if m["id"] == tech["id"])
    jobs = done(shop, tech, 3)
    receipt = paid(shop, tech, jobs)
    detail = shop.boss.get(f"/payouts/{receipt['payout_id']}").json()
    assert (detail["receipt_number"], detail["technician_name"], detail["jobs"], detail["total"], detail["voided_at"]) == \
        ("PAY-00001", tech_name, 3, "1200.30", None)
    assert [i["job_id"] for i in detail["items"]] == jobs
    assert all(i["amount"] == "400.10" and i["customer_name"] == "Mehul Shah" and i["completed_at"] for i in detail["items"])
    assert detail["business"]["name"].startswith("test-") and detail["paid_by_name"] and detail["voided_by_name"] is None


def test_receipt_numbers_run_one_two_three_for_each_business_on_its_own(shop, world):
    rival = Shop(world)
    a, b = shop.technician("400.00"), rival.technician("500.00")
    numbers = [paid(shop, a, done(shop, a, 1))["receipt_number"] for _ in range(3)]
    assert numbers == ["PAY-00001", "PAY-00002", "PAY-00003"]
    assert paid(rival, b, done(rival, b, 1))["receipt_number"] == "PAY-00001"


def test_a_refused_payout_never_uses_up_a_receipt_number(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    assert paid(shop, tech, [jobs[0]])["receipt_number"] == "PAY-00001"
    assert pay(shop, tech, [jobs[0]]).status_code == 409                       # already paid
    assert pay(shop, tech, [jobs[1]], expected_total="1.00").status_code == 409  # stale screen
    assert pay(shop, tech, [jobs[1], 999999999]).status_code == 409             # one doesn't exist
    assert paid(shop, tech, [jobs[1]])["receipt_number"] == "PAY-00002"          # no gap


def test_a_receipt_never_changes_when_a_technicians_pay_changes_later(shop):
    tech = shop.technician("400.00")
    receipt = paid(shop, tech, done(shop, tech, 1))
    shop.boss.patch(f"/users/{tech['id']}/pay", json={"job_cut": "999.00"})
    detail = shop.boss.get(f"/payouts/{receipt['payout_id']}").json()
    assert detail["total"] == "400.00" and detail["items"][0]["amount"] == "400.00"


def test_the_history_lists_receipts_newest_first_with_filters(shop):
    a, b = shop.technician("400.00"), shop.technician("500.00")
    first = paid(shop, a, done(shop, a, 2))
    second = paid(shop, b, done(shop, b, 1))
    third = paid(shop, a, done(shop, a, 1))
    void(shop, second["payout_id"])
    ids = lambda **p: [r["payout_id"] for r in shop.boss.get("/payouts/history", params=p).json()]  # noqa: E731
    assert ids() == [third["payout_id"], second["payout_id"], first["payout_id"]]
    assert ids(technician_id=a["id"]) == [third["payout_id"], first["payout_id"]]
    assert ids(include_voided=False) == [third["payout_id"], first["payout_id"]]
    assert len(ids(limit=2)) == 2 and ids(limit=2, offset=2) == [first["payout_id"]]
    row = shop.boss.get("/payouts/history", params={"technician_id": b["id"]}).json()[0]
    assert (row["receipt_number"], row["jobs"], row["total"]) == ("PAY-00002", 1, "500.00") and row["voided_at"] is not None


@pytest.mark.parametrize("params", [{"technician_id": 0}, {"technician_id": "x"}, {"limit": 0}, {"limit": 201}, {"offset": -1}, {"include_voided": "maybe"}])
def test_bad_history_filters_are_rejected(shop, params):
    assert shop.boss.get("/payouts/history", params=params).status_code == 422


@pytest.mark.parametrize("bad_id", ["abc", "0", "-1", "99999999999999999999"])
def test_bad_receipt_ids_are_rejected_cleanly(shop, bad_id):
    assert shop.boss.get(f"/payouts/{bad_id}").status_code == 422
    assert shop.boss.get(f"/payouts/{bad_id}/receipt").status_code == 422
    assert shop.boss.post(f"/payouts/{bad_id}/void").status_code == 422


# --- the printable receipt -----------------------------------------------------------------------------------------------

def test_the_receipt_page_has_what_a_technician_would_sign_for(shop):
    shop.boss.patch("/business", json={"name": "Shah Pest Control", "phone": "9000000001", "address": "Satellite, Ahmedabad"})
    tech = shop.technician("400.10")
    receipt = paid(shop, tech, done(shop, tech, 3))
    response = shop.boss.get(f"/payouts/{receipt['payout_id']}/receipt")
    page = response.text
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/html")
    for expected in ("Shah Pest Control", "Satellite, Ahmedabad", "PAYOUT RECEIPT", "PAY-00001", "Paid to", "For 3 completed jobs.",
                     "Mehul Shah", "₹400.10", "₹1,200.30", "Total paid", "Paid by", "Received by"):
        assert expected in page, expected
    assert "VOID" not in page
    policy = response.headers["content-security-policy"]
    assert "default-src 'none'" in policy and "script-src" not in policy and response.headers["cache-control"] == "no-store"


def test_a_voided_receipt_is_clearly_marked_void(shop):
    tech = shop.technician("400.00")
    receipt = paid(shop, tech, done(shop, tech, 1))
    void(shop, receipt["payout_id"])
    page = shop.boss.get(f"/payouts/{receipt['payout_id']}/receipt").text
    assert "VOID" in page and "Voided on" in page and "owed again" in page


def test_the_receipt_escapes_hostile_text(shop):
    shop.boss.patch("/business", json={"name": "<script>alert(1)</script> Co", "address": '"><img src=x onerror=alert(1)>'})
    hostile = shop.boss.post("/customers", json={"name": "<iframe src=//evil.example></iframe>", "phone": "9000000077"}).json()["id"]
    tech = shop.technician("400.00")
    receipt = paid(shop, tech, [shop.completed_job(tech=tech, customer_id=hostile)["id"]])
    page = shop.boss.get(f"/payouts/{receipt['payout_id']}/receipt").text
    for raw in ("<script>", "<img", "<iframe"):
        assert raw not in page, raw
    for escaped in ("&lt;script&gt;alert(1)&lt;/script&gt; Co", "&lt;iframe src=//evil.example&gt;&lt;/iframe&gt;"):
        assert escaped in page, escaped


def test_the_receipt_never_shows_customer_contact_details_or_prices(shop):
    tech = shop.technician("400.00")
    receipt = paid(shop, tech, done(shop, tech, 1))
    page = shop.boss.get(f"/payouts/{receipt['payout_id']}/receipt").text
    assert "9876543210" not in page and "12 Shyamal Society" not in page and "3000" not in page and "2.50" not in page


# --- correcting the pay on one job ---------------------------------------------------------------------------------

def test_the_owner_can_fix_a_job_whose_pay_was_never_set(shop):
    tech = shop.technician("0")
    jobs = done(shop, tech, 2)
    assert summary(shop)[tech["id"]]["unpaid_jobs_with_no_pay_set"] == 2
    fixed = shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "450.50"})
    assert fixed.status_code == 200 and fixed.json()["technician_cut"] == "450.50" and fixed.json()["job_id"] == jobs[0]
    row = summary(shop)[tech["id"]]
    assert (row["unpaid_total"], row["unpaid_jobs_with_no_pay_set"]) == ("450.50", 1)


def test_pay_cannot_be_changed_after_the_payout_or_for_unfinished_jobs(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    scheduled = shop.job(tech=tech, day=shop.today)["id"]
    quoted = shop.job()["id"]
    pay(shop, tech, jobs)
    assert shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}).status_code == 409   # already paid
    assert shop.boss.patch(f"/payouts/jobs/{scheduled}", json={"technician_cut": "1"}).status_code == 409
    assert shop.boss.patch(f"/payouts/jobs/{quoted}", json={"technician_cut": "1"}).status_code == 409
    assert shop.boss.patch("/payouts/jobs/999999999", json={"technician_cut": "1"}).status_code == 404
    assert summary(shop)[tech["id"]]["paid_total"] == "400.00"


@pytest.mark.parametrize("bad", [{}, {"technician_cut": "-1"}, {"technician_cut": "1000000.01"}, {"technician_cut": "1.234"},
                                 {"technician_cut": "NaN"}, {"technician_cut": None}, {"technician_cut": "abc"}, {"technician_cut": 1e308}])
def test_bad_corrections_are_rejected(shop, bad):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    assert shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json=bad).status_code == 422
    assert unpaid(shop, tech)[0]["technician_cut"] == "400.00"


def test_a_correction_does_not_change_the_technicians_default_pay_or_other_jobs(shop):
    tech = shop.technician("400.00")
    first, second = done(shop, tech, 2)
    shop.boss.patch(f"/payouts/jobs/{first}", json={"technician_cut": "999.00"})
    cuts = {j["job_id"]: j["technician_cut"] for j in unpaid(shop, tech)}
    assert cuts == {first: "999.00", second: "400.00"}
    assert [m["job_cut"] for m in shop.boss.get("/users").json() if m["id"] == tech["id"]] == ["400.00"]


# --- audit ------------------------------------------------------------------------------------------------------------

def test_every_payout_void_and_correction_is_audited_without_personal_data(shop, owner):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "450.00"})
    receipt = paid(shop, tech, jobs)
    void(shop, receipt["payout_id"])
    rows = owner.execute("SELECT action, entity, detail FROM audit_log WHERE business_id = %s "
                         "AND action IN ('job_pay_corrected', 'technician_paid', 'payout_voided') ORDER BY id",
                         (shop.business,)).fetchall()
    assert rows == [("job_pay_corrected", "job", {"from": "400.00", "to": "450.00"}),
                    ("technician_paid", "payout", {"receipt": "PAY-00001", "jobs": 2, "total": "850.00"}),
                    ("payout_voided", "payout", {"receipt": "PAY-00001", "jobs": 2, "total": "850.00"})]


# --- who may do what ----------------------------------------------------------------------------------------------------

def test_only_the_owner_can_see_or_change_payouts(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    receipt = paid(shop, tech, jobs[:1])
    jobs = jobs[1:]
    staff = shop.staff()
    for client in (staff, tech["client"]):
        assert client.get("/payouts/summary").status_code == 403
        assert client.get("/payouts/jobs", params={"technician_id": tech["id"]}).status_code == 403
        assert client.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}).status_code == 403
        assert client.post(f"/payouts/{receipt['payout_id']}/void").status_code == 403
        assert client.get("/payouts/history").status_code == 403
        assert client.get(f"/payouts/{receipt['payout_id']}").status_code == 403
        assert client.get(f"/payouts/{receipt['payout_id']}/receipt").status_code == 403
        assert client.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}).status_code == 403
    assert summary(shop)[tech["id"]]["paid_jobs"] == 1 and unpaid(shop, tech)[0]["technician_cut"] == "400.00"
    assert shop.boss.get(f"/payouts/{receipt['payout_id']}").json()["voided_at"] is None


def test_a_technician_still_cannot_see_pay_or_payout_status(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    pay(shop, tech, jobs)
    page = tech["client"].get("/my/jobs").text
    assert "400" not in page and "paid" not in page.lower() and "cut" not in page.lower()


def test_every_payout_endpoint_needs_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/payouts/summary").status_code == 401
    assert anonymous.get("/payouts/jobs", params={"technician_id": 1}).status_code == 401
    assert anonymous.post("/payouts/pay", json={}).status_code == 401 and anonymous.post("/payouts/1/void").status_code == 401
    assert anonymous.patch("/payouts/jobs/1", json={}).status_code == 401
    assert anonymous.get("/payouts/history").status_code == 401 and anonymous.get("/payouts/1").status_code == 401
    assert anonymous.get("/payouts/1/receipt").status_code == 401


def test_changes_from_a_foreign_origin_are_refused(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    evil = {"Origin": "https://evil.example"}
    assert shop.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}, headers=evil).status_code == 403
    assert shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}, headers=evil).status_code == 403
    receipt = paid(shop, tech, jobs)
    assert void(shop, receipt["payout_id"], headers=evil).status_code == 403
    assert summary(shop)[tech["id"]]["paid_jobs"] == 1
    assert shop.boss.get(f"/payouts/{receipt['payout_id']}").json()["voided_at"] is None


@pytest.mark.parametrize("bad", ["abc", "0", "-1", "99999999999999999999"])
def test_bad_ids_in_the_url_and_query_are_rejected_cleanly(shop, bad):
    assert shop.boss.get("/payouts/jobs", params={"technician_id": bad}).status_code == 422
    assert shop.boss.patch(f"/payouts/jobs/{bad}", json={"technician_cut": "1"}).status_code == 422


@pytest.mark.parametrize("params", [{"status": "owing"}, {"limit": 0}, {"limit": 201}, {"offset": -1}])
def test_bad_list_filters_are_rejected(shop, params):
    tech = shop.technician()
    assert shop.boss.get("/payouts/jobs", params={"technician_id": tech["id"], **params}).status_code == 422


# --- one business must never touch another's payouts -----------------------------------------------------------------

def test_one_business_cannot_see_or_pay_anothers_technicians(shop, world, owner):
    rival = Shop(world)
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    mine = paid(shop, tech, jobs[:1])
    jobs = jobs[1:]

    assert rival.boss.get("/payouts/summary").json() == []                       # no technicians of its own yet
    assert rival.boss.get("/payouts/history").json() == []
    missing_receipt = rival.boss.get("/payouts/999999999")
    for probe_receipt in (rival.boss.get(f"/payouts/{mine['payout_id']}"), rival.boss.get(f"/payouts/{mine['payout_id']}/receipt")):
        assert probe_receipt.status_code == 404 and probe_receipt.json() == missing_receipt.json()
    assert rival.boss.get("/payouts/history", params={"technician_id": tech["id"]}).status_code == 404
    missing = rival.boss.get("/payouts/jobs", params={"technician_id": 999999999})
    probe = rival.boss.get("/payouts/jobs", params={"technician_id": tech["id"]})
    assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json()

    attempts = [rival.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}),
                rival.boss.post(f"/payouts/{mine['payout_id']}/void")]
    assert [a.status_code for a in attempts] == [404, 404]
    assert all("400" not in a.text for a in attempts)
    assert rival.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}).status_code == 404
    assert summary(shop)[tech["id"]]["paid_jobs"] == 1 and unpaid(shop, tech)[0]["technician_cut"] == "400.00"
    assert shop.boss.get(f"/payouts/{mine['payout_id']}").json()["voided_at"] is None


def test_naming_another_businesss_jobs_with_my_own_technician_reveals_nothing(shop, world):
    rival = Shop(world)
    mine = shop.technician("400.00")
    theirs_tech = rival.technician("500.00")
    foreign_jobs = done(rival, theirs_tech, 2)
    for ids in (foreign_jobs, [999999999]):
        refused = pay(shop, mine, ids)
        assert refused.status_code == 409 and "Nothing was changed" in refused.json()["detail"]
    assert rival.boss.get("/payouts/summary").json()[0]["paid_jobs"] == 0


def test_the_database_refuses_a_payout_on_a_job_that_is_not_completed(shop, owner):
    tech = shop.technician("400.00")
    job = shop.job(tech=tech, day=shop.today)
    with pytest.raises(psycopg.errors.CheckViolation):
        owner.execute("UPDATE jobs SET technician_paid_at = now() WHERE id = %s", (job["id"],))
    with pytest.raises(psycopg.errors.CheckViolation):
        owner.execute("UPDATE jobs SET technician_cut = 1000000.01 WHERE id = %s", (job["id"],))
