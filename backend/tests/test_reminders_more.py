"""The two extra reminders: "is everything fine?" after a job, and a gentle nudge for an unpaid bill. Both are off until the owner turns them on."""
from datetime import timedelta

import pytest

from app.config import settings
from app.reminder_rules import DEFAULT_FOLLOWUP, DEFAULT_PAYMENT
from app.timeutil import today_local
from tests.shop import Shop
from tests.test_reminders import customer, day, everything, message_of, pretty

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def kinds(shop, kind):
    return [r for r in everything(shop) if r["kind"] == kind]


def turn_on(shop, **extra):
    r = shop.boss.patch("/reminders/settings", json={"followup_days": 7, "payment_days": 3, **extra})
    assert r.status_code == 200, r.text


def invoiced(shop, **job_extra):
    job = shop.completed_job(**job_extra)
    invoice = shop.boss.post(f"/jobs/{job['id']}/invoice")
    assert invoice.status_code == 201, invoice.text
    return job, invoice.json()


# --- they are off until the owner turns them on ---------------------------------------------------------------------------------

def test_by_default_no_follow_up_and_no_payment_reminder_are_made(shop):
    seen = shop.boss.get("/reminders/settings").json()
    assert (seen["followup_days"], seen["payment_days"]) == (0, 0) and seen["followup_text"] == DEFAULT_FOLLOWUP and seen["payment_text"] == DEFAULT_PAYMENT
    invoiced(shop)
    assert kinds(shop, "followup") == [] and kinds(shop, "payment_due") == []


def test_the_new_settings_have_previews_and_the_new_blanks(shop):
    seen = shop.boss.get("/reminders/settings").json()
    assert "{amount}" in seen["placeholders"] and "{invoice_number}" in seen["placeholders"]
    assert "₹3,000.00" in seen["payment_preview"] and "INV-00012" in seen["payment_preview"] and "{amount}" not in seen["payment_preview"]
    assert "Ramesh Shah" in seen["followup_preview"]


# --- the follow-up after a completed job ------------------------------------------------------------------------------------------

def test_completing_a_job_makes_a_follow_up_due_the_chosen_days_later(shop):
    turn_on(shop)
    shop.completed_job()
    [follow] = kinds(shop, "followup")
    assert follow["status"] == "pending" and follow["due_on"] == day(7)
    business = shop.boss.get("/business").json()["name"]
    assert follow["message"] == (f"Hello Mehul Shah, this is {business}. We visited you on {pretty(0)} for Drilling. Is everything fine? "
                                 "If you see any pests again, please tell us and we will come back. Reply STOP if you do not want these messages.")
    assert message_of(follow["whatsapp_link"]) == follow["message"]


def test_the_follow_up_shows_in_todays_list_once_its_day_comes(shop, owner):
    turn_on(shop, followup_days=1)
    shop.completed_job()
    assert [r["kind"] for r in shop.boss.get("/reminders").json()] == []
    owner.execute("UPDATE reminders SET due_on = %s WHERE business_id = %s AND kind = 'followup'", (today_local(), shop.business))
    assert [r["kind"] for r in shop.boss.get("/reminders").json()] == ["followup"]


def test_zero_days_turns_the_follow_up_off_and_null_goes_back_to_off(shop):
    turn_on(shop)
    shop.boss.patch("/reminders/settings", json={"followup_days": 0})
    shop.completed_job()
    assert kinds(shop, "followup") == []
    shop.boss.patch("/reminders/settings", json={"followup_days": 14})
    assert shop.boss.patch("/reminders/settings", json={"followup_days": None}).json()["followup_days"] == 0


def test_a_customer_who_opted_out_gets_no_follow_up(shop):
    turn_on(shop)
    quiet = customer(shop, "Quiet", "9000000031", whatsapp_opt_out=True)
    shop.completed_job(customer_id=quiet)
    assert kinds(shop, "followup") == []


def test_the_follow_up_wording_can_be_changed_and_uses_the_blanks(shop):
    turn_on(shop, followup_text="નમસ્તે {customer_name}, {date} ની મુલાકાત પછી બધું બરાબર છે? {service}")
    shop.completed_job()
    [follow] = kinds(shop, "followup")
    assert follow["message"] == f"નમસ્તે Mehul Shah, {pretty(0)} ની મુલાકાત પછી બધું બરાબર છે? Drilling"


# --- the unpaid-bill reminder -----------------------------------------------------------------------------------------------------

def test_making_a_bill_creates_a_payment_reminder_with_the_amount_and_number(shop):
    turn_on(shop)
    job, invoice = invoiced(shop)
    [reminder] = kinds(shop, "payment_due")
    assert reminder["status"] == "pending" and reminder["due_on"] == day(3) and reminder["job_id"] == job["id"]
    business = shop.boss.get("/business").json()["name"]
    assert reminder["message"] == (f"Hello Mehul Shah, this is {business}. A gentle reminder that invoice {invoice['invoice_number']} for ₹3,000.00 "
                                   "is still unpaid. Thank you! Reply STOP if you do not want these messages.")
    assert message_of(reminder["whatsapp_link"]) == reminder["message"]


def test_paying_the_bill_skips_the_pending_payment_reminder_but_not_a_sent_one(shop):
    turn_on(shop)
    _, first = invoiced(shop)
    _, second = invoiced(shop)
    second_reminder = [r for r in kinds(shop, "payment_due") if r["job_id"] == second["job_id"]][0]
    shop.boss.post(f"/reminders/{second_reminder['id']}/sent")
    shop.boss.post(f"/invoices/{first['id']}/pay", json={"payment_method": "cash"})
    shop.boss.post(f"/invoices/{second['id']}/pay", json={"payment_method": "upi"})
    status = {r["job_id"]: r["status"] for r in kinds(shop, "payment_due")}
    assert status == {first["job_id"]: "skipped", second["job_id"]: "sent"}


def test_undoing_a_payment_brings_the_reminder_back(shop):
    turn_on(shop)
    _, invoice = invoiced(shop)
    shop.boss.post(f"/invoices/{invoice['id']}/pay", json={"payment_method": "cash"})
    assert [r["status"] for r in kinds(shop, "payment_due")] == ["skipped"]
    shop.boss.post(f"/invoices/{invoice['id']}/undo-payment")
    [back] = kinds(shop, "payment_due")
    assert (back["status"], back["due_on"]) == ("pending", day(3))
    assert len(kinds(shop, "payment_due")) == 1                                         # still one per job


def test_a_nil_bill_and_an_off_setting_make_no_payment_reminder(shop):
    free = shop.service("Free check", "0.00", 0)
    turn_on(shop)
    invoiced(shop, lines=[{"service_id": free, "area_sqft": "100"}])                    # a bill of ₹0.00: nothing to pay
    assert kinds(shop, "payment_due") == []
    shop.boss.patch("/reminders/settings", json={"payment_days": 0})
    invoiced(shop)
    assert kinds(shop, "payment_due") == []


def test_a_customer_who_opted_out_gets_no_payment_reminder(shop):
    turn_on(shop)
    quiet = customer(shop, "Quiet", "9000000032", whatsapp_opt_out=True)
    invoiced(shop, customer_id=quiet)
    assert kinds(shop, "payment_due") == []


def test_stop_skips_pending_followups_and_payment_reminders_too(shop):
    turn_on(shop)
    invoiced(shop)
    pending = [r for r in everything(shop) if r["status"] == "pending"]
    assert {r["kind"] for r in pending} >= {"followup", "payment_due"}
    shop.boss.post(f"/reminders/{pending[0]['id']}/opt-out")
    assert all(r["status"] == "skipped" for r in everything(shop))


# --- settings rules ----------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("bad", [{"followup_days": -1}, {"followup_days": 366}, {"followup_days": "soon"}, {"payment_days": -1},
                                 {"payment_days": 366}, {"payment_days": 1.5}, {"followup_text": "Hi {price}"}, {"payment_text": "{technician}"},
                                 {"followup_text": "   "}, {"payment_text": "x" * 601}, {"payment_text": "a\u0000b"}])
def test_bad_values_for_the_new_settings_are_rejected(shop, bad):
    before = shop.boss.get("/reminders/settings").json()
    assert shop.boss.patch("/reminders/settings", json=bad).status_code == 422
    assert shop.boss.get("/reminders/settings").json() == before


def test_only_the_owner_changes_the_new_settings(shop):
    assert shop.staff().patch("/reminders/settings", json={"payment_days": 3}).status_code == 403
    assert shop.boss.get("/reminders/settings").json()["payment_days"] == 0


def test_the_new_reminders_stay_inside_their_business(shop, world):
    rival = Shop(world)
    turn_on(shop)
    invoiced(shop)
    assert everything(rival) == [] and rival.boss.get("/reminders/settings").json()["payment_days"] == 0


def test_the_kind_filter_accepts_the_new_kinds(shop):
    turn_on(shop)
    invoiced(shop)
    assert [r["kind"] for r in shop.boss.get("/reminders", params={"when": "all", "status": "all", "kind": "payment_due"}).json()] == ["payment_due"]
    assert [r["kind"] for r in shop.boss.get("/reminders", params={"when": "all", "status": "all", "kind": "followup"}).json()] == ["followup"]
