"""The two manual buttons: "customer confirmed" on a job, and "customer said STOP" on a reminder.
Both only RECORD what the owner read in WhatsApp. Neither sends anything to a customer."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.shop import Shop
from tests.test_reminders import customer, day, due, everything

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def job_of(shop, job_id):
    return shop.boss.get(f"/jobs/{job_id}").json()


def confirm(shop, job_id, client=None, **kw):
    return (client or shop.boss).post(f"/jobs/{job_id}/confirm", **kw)


def unconfirm(shop, job_id, client=None, **kw):
    return (client or shop.boss).post(f"/jobs/{job_id}/unconfirm", **kw)


def audit_count(owner, business, action):
    return owner.execute("SELECT count(*) FROM audit_log WHERE business_id = %s AND action = %s", (business, action)).fetchone()[0]


# --- "customer confirmed" -----------------------------------------------------------------------------------------------

def test_confirming_a_scheduled_visit_records_it(shop):
    job = shop.job(tech=shop.technician(), day=day(1))
    assert job["customer_confirmed"] is False
    response = confirm(shop, job["id"])
    assert response.status_code == 200 and response.json()["customer_confirmed"] is True
    assert job_of(shop, job["id"])["customer_confirmed"] is True


def test_confirming_changes_nothing_else_about_the_job(shop):
    job = shop.job(tech=shop.technician("500.00"), day=day(1), notes="Gate code 1234")
    after = confirm(shop, job["id"]).json()
    for key in ("status", "scheduled_date", "technician", "total_amount", "technician_cut", "notes", "items", "customer"):
        assert after[key] == job[key], key


def test_the_job_list_can_show_who_has_and_has_not_confirmed(shop):
    tech = shop.technician()
    a, b, c = (shop.job(tech=tech, day=day(1)) for _ in range(3))
    confirm(shop, b["id"])
    ids = lambda **p: sorted(j["id"] for j in shop.boss.get("/jobs", params=p).json())  # noqa: E731
    assert ids(date_from=day(1), date_to=day(1), confirmed=False) == sorted([a["id"], c["id"]])    # still to chase
    assert ids(date_from=day(1), date_to=day(1), confirmed=True) == [b["id"]]
    assert ids(date_from=day(1), date_to=day(1)) == sorted([a["id"], b["id"], c["id"]])
    flags = {j["id"]: j["customer_confirmed"] for j in shop.boss.get("/jobs").json()}
    assert flags == {a["id"]: False, b["id"]: True, c["id"]: False}


@pytest.mark.parametrize("bad", ["maybe", "2", "yes please", ""])
def test_a_bad_confirmed_filter_is_rejected(shop, bad):
    assert shop.boss.get("/jobs", params={"confirmed": bad}).status_code == 422


def test_confirming_skips_the_pending_reminder_but_leaves_sent_and_warranty_ones(shop):
    tech = shop.technician()
    pending = shop.job(tech=tech, day=day(1))
    sent_job = shop.job(tech=tech, day=day(1))
    shop.completed_job()                                                              # makes a warranty reminder (pending)
    reminders = {r["job_id"]: r for r in everything(shop) if r["kind"] == "job_confirmation"}
    shop.boss.post(f"/reminders/{reminders[sent_job['id']]['id']}/sent")
    confirm(shop, pending["id"])
    confirm(shop, sent_job["id"])
    state = {(r["kind"], r["job_id"]): r["status"] for r in everything(shop)}
    assert state[("job_confirmation", pending["id"])] == "skipped"                     # no need to ask again
    assert state[("job_confirmation", sent_job["id"])] == "sent"                       # history stays as it was
    assert [s for (k, _), s in state.items() if k == "warranty_expiry"] == ["pending"]  # unrelated reminder untouched


def test_pressing_confirm_twice_is_safe_and_recorded_once(shop, owner):
    job = shop.job(tech=shop.technician(), day=day(1))
    assert confirm(shop, job["id"]).status_code == 200 and confirm(shop, job["id"]).status_code == 200
    assert job_of(shop, job["id"])["customer_confirmed"] is True
    assert audit_count(owner, shop.business, "job_confirmed") == 1
    assert unconfirm(shop, job["id"]).status_code == 200 and unconfirm(shop, job["id"]).status_code == 200
    assert audit_count(owner, shop.business, "job_unconfirmed") == 1


def test_unconfirming_clears_the_flag_without_bringing_the_reminder_back(shop):
    job = shop.job(tech=shop.technician(), day=day(1))
    confirm(shop, job["id"])
    assert unconfirm(shop, job["id"]).json()["customer_confirmed"] is False
    assert [r["status"] for r in everything(shop)] == ["skipped"]                      # a person can reopen it if they want


@pytest.mark.parametrize("make", ["quoted", "completed", "cancelled"])
def test_only_a_scheduled_visit_can_be_confirmed_or_unconfirmed(shop, make):
    if make == "quoted":
        job = shop.job()
    elif make == "completed":
        job = shop.completed_job()
    else:
        job = shop.job(tech=shop.technician(), day=day(1))
        shop.boss.post(f"/jobs/{job['id']}/cancel")
    for action in (confirm, unconfirm):
        response = action(shop, job["id"])
        assert response.status_code == 409 and "scheduled" in response.json()["detail"]
    assert job_of(shop, job["id"])["customer_confirmed"] is False


def test_a_missing_job_is_404_and_bad_ids_are_rejected(shop):
    assert confirm(shop, 999999999).status_code == 404 and unconfirm(shop, 999999999).status_code == 404
    for bad in ("abc", "0", "-1", "99999999999999999999"):
        assert shop.boss.post(f"/jobs/{bad}/confirm").status_code == 422
        assert shop.boss.post(f"/jobs/{bad}/unconfirm").status_code == 422


def test_moving_the_visit_clears_the_confirmation_and_asks_again(shop):
    job = shop.job(tech=shop.technician(), day=day(3))
    confirm(shop, job["id"])
    assert [r["status"] for r in everything(shop)] == ["skipped"]
    moved = shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(5)}).json()
    assert moved["customer_confirmed"] is False                                        # the NEW date is not confirmed yet
    [reminder] = everything(shop)
    assert (reminder["status"], reminder["due_on"]) == ("pending", day(4))             # and the customer is asked again


def test_changes_that_do_not_move_the_visit_keep_the_confirmation(shop):
    other = shop.technician()
    job = shop.job(tech=shop.technician(), day=day(3))
    confirm(shop, job["id"])
    shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "Gate code 1234"})
    shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": other["id"]})
    shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(3)})              # the same date again
    assert job_of(shop, job["id"])["customer_confirmed"] is True


def test_a_technician_never_sees_the_confirmation_flag(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=day(0))
    confirm(shop, job["id"])
    mine = tech["client"].get("/my/jobs").json()
    assert mine and all("confirm" not in key for key in mine[0])


# --- "customer said STOP" on a reminder ----------------------------------------------------------------------------------------

def stop_button(shop, reminder_id, client=None, **kw):
    return (client or shop.boss).post(f"/reminders/{reminder_id}/opt-out", **kw)


def test_the_stop_button_flags_the_customer_and_skips_everything_pending_for_them(shop):
    tech = shop.technician()
    leaving = customer(shop, "Said Stop", "9000000021")
    staying = customer(shop, "Still Fine", "9000000022")
    shop.job(tech=tech, day=day(1), customer_id=leaving)
    shop.job(tech=tech, day=day(2), customer_id=leaving)                               # a second job for the same customer
    shop.job(tech=tech, day=day(1), customer_id=staying)
    shop.completed_job(customer_id=leaving)                                            # and a warranty reminder
    todays = [r for r in due(shop) if r["customer"]["id"] == leaving]
    assert todays and todays[0]["customer"]["whatsapp_opt_out"] is False

    response = stop_button(shop, todays[0]["id"])
    assert response.status_code == 200 and response.json()["status"] == "skipped" and response.json()["customer"]["whatsapp_opt_out"] is True
    assert shop.boss.get(f"/customers/{leaving}").json()["whatsapp_opt_out"] is True
    mine = [r for r in everything(shop) if r["customer"]["id"] == leaving]
    assert mine and all(r["status"] == "skipped" for r in mine)                         # confirmations AND the warranty reminder
    assert [r["status"] for r in everything(shop) if r["customer"]["id"] == staying] == ["pending"]   # nobody else is touched


def test_a_reminder_already_sent_stays_as_history_but_the_customer_is_still_flagged(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    shop.boss.post(f"/reminders/{reminder['id']}/sent")
    response = stop_button(shop, reminder["id"])                                        # the STOP is the reply to the message he sent
    assert response.status_code == 200 and response.json()["status"] == "sent"
    assert shop.boss.get(f"/customers/{shop.customer}").json()["whatsapp_opt_out"] is True


def test_pressing_stop_twice_is_safe_and_recorded_once(shop, owner):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    assert stop_button(shop, reminder["id"]).status_code == 200 and stop_button(shop, reminder["id"]).status_code == 200
    assert audit_count(owner, shop.business, "customer_opted_out") == 1


def test_after_stop_no_new_reminders_are_made_until_the_customer_is_opted_back_in(shop):
    tech = shop.technician()
    shop.job(tech=tech, day=day(1))
    [reminder] = due(shop)
    stop_button(shop, reminder["id"])
    shop.job(tech=tech, day=day(1))
    assert due(shop) == []
    shop.boss.patch(f"/customers/{shop.customer}", json={"whatsapp_opt_out": False})
    shop.job(tech=tech, day=day(1))
    assert len(due(shop)) == 1


def test_the_stop_button_sends_nothing_and_changes_nothing_but_the_flag(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    before = shop.boss.get(f"/customers/{shop.customer}").json()
    stop_button(shop, reminder["id"])
    after = shop.boss.get(f"/customers/{shop.customer}").json()
    assert {k: v for k, v in after.items() if k != "whatsapp_opt_out"} == {k: v for k, v in before.items() if k != "whatsapp_opt_out"}


def test_stop_on_a_missing_reminder_is_404_and_bad_ids_are_rejected(shop):
    assert shop.boss.post("/reminders/999999999/opt-out").status_code == 404
    for bad in ("abc", "0", "-1", "99999999999999999999"):
        assert shop.boss.post(f"/reminders/{bad}/opt-out").status_code == 422


# --- who may press them, and isolation ----------------------------------------------------------------------------------------

def test_office_staff_can_press_both_buttons_technicians_cannot(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=day(1))
    [reminder] = due(shop)
    staff, technician = shop.staff(), tech["client"]
    assert technician.post(f"/jobs/{job['id']}/confirm").status_code == 403
    assert technician.post(f"/jobs/{job['id']}/unconfirm").status_code == 403
    assert technician.post(f"/reminders/{reminder['id']}/opt-out").status_code == 403
    assert staff.post(f"/jobs/{job['id']}/confirm").status_code == 200
    assert staff.post(f"/reminders/{reminder['id']}/opt-out").status_code == 200


def test_both_buttons_need_a_login():
    anonymous = TestClient(app)
    assert anonymous.post("/jobs/1/confirm").status_code == 401 and anonymous.post("/jobs/1/unconfirm").status_code == 401
    assert anonymous.post("/reminders/1/opt-out").status_code == 401


def test_both_buttons_refuse_a_foreign_origin(shop):
    job = shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    evil = {"Origin": "https://evil.example"}
    assert confirm(shop, job["id"], headers=evil).status_code == 403
    assert stop_button(shop, reminder["id"], headers=evil).status_code == 403
    assert job_of(shop, job["id"])["customer_confirmed"] is False
    assert shop.boss.get(f"/customers/{shop.customer}").json()["whatsapp_opt_out"] is False


def test_one_business_cannot_confirm_or_opt_out_anothers_customers(shop, world, owner):
    rival = Shop(world)
    job = shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    missing_job, missing_reminder = confirm(rival, 999999999), stop_button(rival, 999999999)
    for probe in (confirm(rival, job["id"]), unconfirm(rival, job["id"])):
        assert probe.status_code == 404 and probe.json() == missing_job.json()
    probe = stop_button(rival, reminder["id"])
    assert probe.status_code == 404 and probe.json() == missing_reminder.json()
    assert job_of(shop, job["id"])["customer_confirmed"] is False
    assert owner.execute("SELECT whatsapp_opt_out FROM customers WHERE id = %s", (shop.customer,)).fetchone() == (False,)
    assert [r["status"] for r in everything(shop)] == ["pending"]


def test_both_buttons_are_audited_without_personal_data(shop, owner):
    job = shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    confirm(shop, job["id"])
    stop_button(shop, reminder["id"])
    rows = owner.execute("SELECT action, entity, detail FROM audit_log WHERE business_id = %s "
                         "AND action IN ('job_confirmed', 'customer_opted_out') ORDER BY id", (shop.business,)).fetchall()
    assert rows == [("job_confirmed", "job", {}), ("customer_opted_out", "customer", {})]
