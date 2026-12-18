"""Technician payouts: what is owed, paying, undoing, correcting pay, and keeping everything owner-only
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


def undo(shop, tech, job_ids, client=None):
    return (client or shop.boss).post("/payouts/undo", json={"technician_id": tech["id"], "job_ids": job_ids})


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
    assert result.status_code == 200 and result.json() == {"technician_id": tech["id"], "jobs": 3, "total": "1200.30"}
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
    assert first.status_code == 200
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
    assert pay(shop, tech, jobs).status_code == 200
    assert pay(shop, tech, jobs).status_code == 409
    assert summary(shop)[tech["id"]]["paid_total"] == "400.00"


def test_the_expected_total_protects_against_a_stale_screen(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 3)
    stale = pay(shop, tech, jobs, expected_total="800.00")
    assert stale.status_code == 409 and "different amount" in stale.json()["detail"]
    assert summary(shop)[tech["id"]]["paid_jobs"] == 0
    assert pay(shop, tech, jobs, expected_total="1200.00").status_code == 200


def test_the_same_job_listed_twice_is_paid_once(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    result = pay(shop, tech, [jobs[0], jobs[0], jobs[0]])
    assert result.json()["jobs"] == 1 and result.json()["total"] == "400.00"


def test_a_deactivated_technician_can_still_be_paid(shop):
    tech = shop.technician("500.00")
    jobs = done(shop, tech, 1)
    shop.boss.post(f"/users/{tech['id']}/deactivate")
    assert pay(shop, tech, jobs).status_code == 200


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


# --- undoing ------------------------------------------------------------------------------------------------------

def test_undoing_a_payout_puts_the_jobs_back_to_unpaid(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 3)
    pay(shop, tech, jobs)
    result = undo(shop, tech, jobs[:2])
    assert result.status_code == 200 and result.json() == {"technician_id": tech["id"], "jobs": 2, "total": "800.00"}
    row = summary(shop)[tech["id"]]
    assert (row["unpaid_jobs"], row["unpaid_total"], row["paid_jobs"]) == (2, "800.00", 1)
    assert pay(shop, tech, jobs[:2]).status_code == 200            # and they can be paid again


def test_undo_is_all_or_nothing_and_only_for_paid_jobs(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    pay(shop, tech, [jobs[0]])
    assert undo(shop, tech, [jobs[1]]).status_code == 409            # never paid
    assert undo(shop, tech, jobs).status_code == 409                 # one never paid: nothing is undone
    assert summary(shop)[tech["id"]]["paid_jobs"] == 1
    assert undo(shop, tech, [jobs[0]]).status_code == 200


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

def test_every_payout_undo_and_correction_is_audited_without_personal_data(shop, owner):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 2)
    shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "450.00"})
    pay(shop, tech, jobs)
    undo(shop, tech, [jobs[1]])
    rows = owner.execute("SELECT action, entity, detail FROM audit_log WHERE business_id = %s "
                         "AND action IN ('job_pay_corrected', 'technician_paid', 'technician_payout_undone') ORDER BY id",
                         (shop.business,)).fetchall()
    assert rows == [("job_pay_corrected", "job", {"from": "400.00", "to": "450.00"}),
                    ("technician_paid", "user", {"jobs": 2, "total": "850.00"}),
                    ("technician_payout_undone", "user", {"jobs": 1, "total": "400.00"})]


# --- who may do what ----------------------------------------------------------------------------------------------------

def test_only_the_owner_can_see_or_change_payouts(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    staff = shop.staff()
    for client in (staff, tech["client"]):
        assert client.get("/payouts/summary").status_code == 403
        assert client.get("/payouts/jobs", params={"technician_id": tech["id"]}).status_code == 403
        assert client.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}).status_code == 403
        assert client.post("/payouts/undo", json={"technician_id": tech["id"], "job_ids": jobs}).status_code == 403
        assert client.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}).status_code == 403
    assert summary(shop)[tech["id"]]["paid_jobs"] == 0 and unpaid(shop, tech)[0]["technician_cut"] == "400.00"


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
    assert anonymous.post("/payouts/pay", json={}).status_code == 401 and anonymous.post("/payouts/undo", json={}).status_code == 401
    assert anonymous.patch("/payouts/jobs/1", json={}).status_code == 401


def test_changes_from_a_foreign_origin_are_refused(shop):
    tech = shop.technician("400.00")
    jobs = done(shop, tech, 1)
    evil = {"Origin": "https://evil.example"}
    assert shop.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}, headers=evil).status_code == 403
    assert shop.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}, headers=evil).status_code == 403
    pay(shop, tech, jobs)
    assert shop.boss.post("/payouts/undo", json={"technician_id": tech["id"], "job_ids": jobs}, headers=evil).status_code == 403
    assert summary(shop)[tech["id"]]["paid_jobs"] == 1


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

    assert rival.boss.get("/payouts/summary").json() == []                       # no technicians of its own yet
    missing = rival.boss.get("/payouts/jobs", params={"technician_id": 999999999})
    probe = rival.boss.get("/payouts/jobs", params={"technician_id": tech["id"]})
    assert probe.status_code == missing.status_code == 404 and probe.json() == missing.json()

    attempts = [rival.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": jobs}),
                rival.boss.post("/payouts/undo", json={"technician_id": tech["id"], "job_ids": jobs})]
    assert [a.status_code for a in attempts] == [404, 404]
    assert all("400" not in a.text for a in attempts)
    assert rival.boss.patch(f"/payouts/jobs/{jobs[0]}", json={"technician_cut": "1"}).status_code == 404
    assert summary(shop)[tech["id"]]["paid_jobs"] == 0 and unpaid(shop, tech)[0]["technician_cut"] == "400.00"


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
