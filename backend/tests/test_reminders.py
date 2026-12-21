"""WhatsApp reminders (click-to-send): when they exist, what they say, the links, opting out, and who may use them."""
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.reminder_rules import DEFAULT_CONFIRMATION, whatsapp_link, whatsapp_number
from app.timeutil import today_local
from tests.shop import Shop, add_months

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)


def day(n):
    return (today_local() + timedelta(days=n)).isoformat()


def pretty(n):
    return (today_local() + timedelta(days=n)).strftime("%d %b %Y")


def reminders(shop, client=None, **params):
    r = (client or shop.boss).get("/reminders", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def due(shop, **params):
    return reminders(shop, **params)


def everything(shop, **params):
    return reminders(shop, when="all", status="all", **params)


def message_of(link):
    return parse_qs(urlparse(link).query)["text"][0]


def customer(shop, name="Test Customer", phone="9000000001", **extra):
    r = shop.boss.post("/customers", json={"name": name, "phone": phone, **extra})
    assert r.status_code == 201, r.text
    return r.json()["id"]


# --- when reminders are created --------------------------------------------------------------------------------------

def test_scheduling_a_visit_for_tomorrow_creates_a_confirmation_that_is_due_today(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=day(1))
    [reminder] = due(shop)
    assert (reminder["kind"], reminder["status"], reminder["due_on"], reminder["scheduled_date"]) == ("job_confirmation", "pending", day(0), day(1))
    assert reminder["job_id"] == job["id"] and reminder["customer"]["name"] == "Mehul Shah" and reminder["sent_at"] is None


def test_a_visit_further_away_is_upcoming_not_due(shop):
    shop.job(tech=shop.technician(), day=day(3))
    assert due(shop) == []
    [upcoming] = reminders(shop, when="upcoming")
    assert upcoming["due_on"] == day(2)


def test_a_visit_today_gets_no_confirmation_because_the_day_before_is_gone(shop):
    shop.job(tech=shop.technician(), day=day(0))
    assert everything(shop) == []


def test_a_quoted_job_has_no_reminder_until_it_is_scheduled(shop):
    tech = shop.technician()
    job = shop.job()
    assert everything(shop) == []
    shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": tech["id"], "scheduled_date": day(2)})
    [reminder] = everything(shop)
    assert reminder["due_on"] == day(1) and reminder["kind"] == "job_confirmation"


def test_cancelling_a_job_skips_its_pending_reminders(shop):
    job = shop.job(tech=shop.technician(), day=day(1))
    shop.boss.post(f"/jobs/{job['id']}/cancel")
    assert due(shop) == []
    [skipped] = reminders(shop, status="skipped", when="all")
    assert skipped["job_id"] == job["id"]


def test_a_reminder_already_sent_stays_as_history_when_the_job_is_cancelled(shop):
    job = shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    shop.boss.post(f"/reminders/{reminder['id']}/sent")
    shop.boss.post(f"/jobs/{job['id']}/cancel")
    assert [r["status"] for r in everything(shop)] == ["sent"]


def test_completing_a_job_skips_the_confirmation_and_makes_a_warranty_reminder(shop, owner):
    tech = shop.technician()
    job = shop.job(tech=tech, day=day(1))
    assert [r["kind"] for r in due(shop)] == ["job_confirmation"]
    owner.execute("UPDATE jobs SET scheduled_date = %s WHERE id = %s", (today_local(), job["id"]))   # the day has come
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 200
    by_kind = {r["kind"]: r for r in everything(shop)}
    assert by_kind["job_confirmation"]["status"] == "skipped"
    warranty = by_kind["warranty_expiry"]
    assert warranty["status"] == "pending" and warranty["due_on"] == (add_months(today_local(), 24) - timedelta(days=30)).isoformat()


def test_the_warranty_reminder_is_due_the_chosen_number_of_days_before_it_ends(shop):
    shop.boss.patch("/reminders/settings", json={"warranty_lead_days": 45})
    shop.completed_job()
    [reminder] = everything(shop)
    assert reminder["due_on"] == (add_months(today_local(), 24) - timedelta(days=45)).isoformat()


def test_a_service_with_no_warranty_makes_no_warranty_reminder(shop):
    shop.completed_job(lines=[{"service_id": shop.gel, "area_sqft": "300"}])     # gel has 0 months
    assert everything(shop) == []


def test_with_several_services_the_earliest_warranty_is_reminded_and_only_those_services_are_named(shop):
    short = shop.service("Termite short", "1.00", 6)
    shop.completed_job(lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": short, "area_sqft": "500"}])
    [reminder] = everything(shop)
    assert reminder["due_on"] == (add_months(today_local(), 6) - timedelta(days=30)).isoformat()
    assert "Termite short" in reminder["message"] and "Drilling" not in reminder["message"]
    assert add_months(today_local(), 6).strftime("%d %b %Y") in reminder["message"]


def test_a_warranty_shorter_than_the_lead_time_is_due_now_never_in_the_past(shop):
    shop.boss.patch("/reminders/settings", json={"warranty_lead_days": 365})
    short = shop.service("One month cover", "1.00", 1)                               # 1 month is far shorter than 365 days
    shop.completed_job(lines=[{"service_id": short, "area_sqft": "100"}])
    [reminder] = due(shop)                       # due today, not almost a year ago
    assert reminder["due_on"] == day(0) and reminder["kind"] == "warranty_expiry"


def test_rescheduling_moves_the_confirmation_and_makes_a_sent_one_pending_again(shop):
    job = shop.job(tech=shop.technician(), day=day(3))
    [reminder] = reminders(shop, when="upcoming")
    assert reminder["due_on"] == day(2)
    shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(5)})
    assert everything(shop)[0]["due_on"] == day(4)
    shop.boss.post(f"/reminders/{reminder['id']}/sent")
    assert everything(shop)[0]["status"] == "sent"
    shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(6)})            # the customer must hear the new date
    again = everything(shop)[0]
    assert (again["status"], again["due_on"], again["sent_at"]) == ("pending", day(5), None) and len(everything(shop)) == 1


def test_changes_that_do_not_move_the_visit_leave_a_sent_reminder_alone(shop):
    other = shop.technician()
    job = shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    shop.boss.post(f"/reminders/{reminder['id']}/sent")
    shop.boss.patch(f"/jobs/{job['id']}", json={"notes": "Gate code 1234"})
    shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": other["id"]})
    shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(1)})             # same date again
    assert [r["status"] for r in everything(shop)] == ["sent"]


def test_a_visit_moved_to_today_drops_the_confirmation(shop):
    job = shop.job(tech=shop.technician(), day=day(2))
    shop.boss.patch(f"/jobs/{job['id']}", json={"scheduled_date": day(0)})
    assert due(shop) == [] and [r["status"] for r in everything(shop)] == ["skipped"]


def test_a_failed_job_change_leaves_no_reminder_behind(shop):
    tech = shop.technician()
    response = shop.boss.post("/jobs", json={"customer_id": 999999999, "technician_id": tech["id"], "scheduled_date": day(2),
                                              "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]})
    assert response.status_code == 404 and everything(shop) == []


# --- opting out -------------------------------------------------------------------------------------------------------

def test_a_customer_who_opted_out_gets_no_reminders_of_any_kind(shop):
    quiet = customer(shop, "Quiet Customer", whatsapp_opt_out=True)
    tech = shop.technician()
    shop.job(tech=tech, day=day(1), customer_id=quiet)
    shop.completed_job(customer_id=quiet)
    assert everything(shop) == []


def test_opting_a_customer_out_skips_everything_pending_for_them(shop):
    tech = shop.technician()
    mine = customer(shop, "Leaving", "9000000002")
    keep = customer(shop, "Staying", "9000000003")
    shop.job(tech=tech, day=day(1), customer_id=mine)
    shop.job(tech=tech, day=day(1), customer_id=keep)
    shop.completed_job(customer_id=mine)
    assert len(due(shop)) == 2                                                       # both confirmations are due now
    assert shop.boss.patch(f"/customers/{mine}", json={"whatsapp_opt_out": True}).json()["whatsapp_opt_out"] is True
    assert [r["customer"]["id"] for r in due(shop)] == [keep]
    assert {r["status"] for r in everything(shop) if r["customer"]["id"] == mine} == {"skipped"}
    shop.job(tech=tech, day=day(1), customer_id=mine)                                # and no new ones are made
    assert [r["customer"]["id"] for r in due(shop)] == [keep]


def test_opting_back_in_does_not_resurrect_old_reminders_but_new_jobs_get_them(shop):
    tech = shop.technician()
    cid = customer(shop, "Changed Mind", "9000000004")
    shop.job(tech=tech, day=day(1), customer_id=cid)
    shop.boss.patch(f"/customers/{cid}", json={"whatsapp_opt_out": True})
    shop.boss.patch(f"/customers/{cid}", json={"whatsapp_opt_out": False})
    assert due(shop) == []
    shop.job(tech=tech, day=day(1), customer_id=cid)
    assert len(due(shop)) == 1


def test_the_opt_out_flag_is_part_of_the_customer_and_defaults_to_false(shop):
    created = shop.boss.get(f"/customers/{shop.customer}").json()
    assert created["whatsapp_opt_out"] is False
    assert shop.boss.patch(f"/customers/{shop.customer}", json={"whatsapp_opt_out": None}).status_code == 422


# --- database rules -----------------------------------------------------------------------------------------------------

def test_the_database_allows_only_one_reminder_of_each_kind_per_job(shop, owner):
    job = shop.job(tech=shop.technician(), day=day(2))
    with pytest.raises(psycopg.errors.UniqueViolation):
        owner.execute("INSERT INTO reminders (business_id, customer_id, job_id, kind, due_on) VALUES (%s, %s, %s, 'job_confirmation', %s)",
                      (shop.business, shop.customer, job["id"], today_local()))


def test_the_database_keeps_status_sent_time_and_handler_consistent(shop, owner):
    job = shop.job(tech=shop.technician(), day=day(2))
    [reminder] = everything(shop)
    with pytest.raises(psycopg.errors.CheckViolation):      # sent but no sent time
        owner.execute("UPDATE reminders SET status = 'sent', handled_by = %s WHERE id = %s", (shop.owner_user["id"], reminder["id"]))
    with pytest.raises(psycopg.errors.CheckViolation):      # pending yet already handled
        owner.execute("UPDATE reminders SET handled_by = %s WHERE id = %s", (shop.owner_user["id"], reminder["id"]))
    assert job


# --- the list and its filters ----------------------------------------------------------------------------------------------

def test_the_default_list_is_what_is_due_and_pending_oldest_first(shop):
    tech = shop.technician()
    shop.job(tech=tech, day=day(1))                      # due today
    shop.job(tech=tech, day=day(4))                      # due in 3 days: upcoming
    shop.completed_job()                                 # warranty reminder: upcoming
    assert [r["kind"] for r in due(shop)] == ["job_confirmation"]
    assert len(reminders(shop, when="upcoming")) == 2 and len(everything(shop)) == 3
    assert [r["kind"] for r in reminders(shop, when="all", kind="warranty_expiry")] == ["warranty_expiry"]
    dates = [r["due_on"] for r in everything(shop)]
    assert dates == sorted(dates)


def test_status_filters_and_paging(shop):
    tech = shop.technician()
    for n in (1, 1, 1):
        shop.job(tech=tech, day=day(n))
    ids = [r["id"] for r in due(shop)]
    shop.boss.post(f"/reminders/{ids[0]}/sent")
    shop.boss.post(f"/reminders/{ids[1]}/skip")
    assert [r["id"] for r in reminders(shop, status="sent")] == [ids[0]]
    assert [r["id"] for r in reminders(shop, status="skipped")] == [ids[1]]
    assert [r["id"] for r in reminders(shop, status="pending")] == [ids[2]]
    assert len(everything(shop)) == 3
    assert len(reminders(shop, status="all", limit=2)) == 2 and len(reminders(shop, status="all", limit=2, offset=2)) == 1


@pytest.mark.parametrize("params", [{"status": "done"}, {"when": "soon"}, {"kind": "followup"}, {"kind": "x"}, {"limit": 0}, {"limit": 101}, {"offset": -1}])
def test_bad_list_filters_are_rejected(shop, params):
    assert shop.boss.get("/reminders", params=params).status_code == 422


# --- what the message says ---------------------------------------------------------------------------------------------------

def test_the_default_confirmation_message_reads_well_and_has_no_money_or_technician(shop):
    tech = shop.technician("777.77")
    shop.job(tech=tech, day=day(1), lines=[{"service_id": shop.drilling, "area_sqft": "1200"}, {"service_id": shop.gel, "area_sqft": "300"}])
    business = shop.boss.get("/business").json()["name"]
    [reminder] = due(shop)
    assert reminder["message"] == (f"Hello Mehul Shah, this is {business}. Our technician will visit you on {pretty(1)} for Drilling and Gel. "
                                   "Please reply YES to confirm. Reply STOP if you do not want these messages.")
    for private in ("₹", "2.50", "3000", "777", "technician pay"):
        assert private not in reminder["message"], private


def test_the_default_warranty_message(shop):
    shop.completed_job()
    business = shop.boss.get("/business").json()["name"]
    [reminder] = everything(shop)
    ends = add_months(today_local(), 24).strftime("%d %b %Y")
    assert reminder["message"] == (f"Hello Mehul Shah, this is {business}. Your warranty for Drilling ends on {ends}. "
                                   "We can treat your home again to keep the pests away. Reply to book a visit. "
                                   "Reply STOP if you do not want these messages.")


def test_the_link_opens_whatsapp_with_exactly_this_message_typed(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    link = reminder["whatsapp_link"]
    assert link.startswith("https://wa.me/919876543210?text=") and reminder["link_problem"] is None
    assert message_of(link) == reminder["message"]
    assert list(parse_qs(urlparse(link).query)) == ["text"]                          # only one parameter


@pytest.mark.parametrize("phone, number", [
    ("9876543210", "919876543210"),          # 10 digits: the country code is added
    ("+442071234567", "442071234567"),       # an explicit + is trusted
    ("919876543210", "919876543210"),        # already has a country code
    ("09876543210", "919876543210"),         # a leading 0 is a local dialling prefix
    ("12345", None),                         # too short to dial
])
def test_phone_numbers_become_whatsapp_numbers(shop, phone, number):
    cid = customer(shop, "Phone Test", phone)
    shop.job(tech=shop.technician(), day=day(1), customer_id=cid)
    [reminder] = [r for r in due(shop) if r["customer"]["id"] == cid]
    if number:
        assert reminder["whatsapp_link"].startswith(f"https://wa.me/{number}?text=") and reminder["link_problem"] is None
    else:
        assert reminder["whatsapp_link"] is None and "too short" in reminder["link_problem"]


def test_names_cannot_break_the_message_or_the_link(shop):
    tricky = [customer(shop, "{date}", "9000000011"), customer(shop, "A & B?text=hacked&x=1", "9000000012"),
              customer(shop, "रमेश શાહ 🐜", "9000000013"), customer(shop, "<script>alert(1)</script>", "9000000014")]
    tech = shop.technician()
    for cid in tricky:
        shop.job(tech=tech, day=day(1), customer_id=cid)
    by_customer = {r["customer"]["id"]: r for r in due(shop)}
    for cid, name in zip(tricky, ["{date}", "A & B?text=hacked&x=1", "रमेश શાહ 🐜", "<script>alert(1)</script>"]):
        reminder = by_customer[cid]
        assert f"Hello {name}," in reminder["message"]                                # shown exactly as typed, not re-filled
        assert message_of(reminder["whatsapp_link"]) == reminder["message"]            # the link carries it faithfully
        assert list(parse_qs(urlparse(reminder["whatsapp_link"]).query)) == ["text"]    # no extra parameters smuggled in
        assert " " not in reminder["whatsapp_link"] and "<" not in reminder["whatsapp_link"]


def test_link_helpers_directly():
    assert whatsapp_link(None, "x") is None
    assert whatsapp_link("919876543210", "a b") == "https://wa.me/919876543210?text=a%20b"
    assert whatsapp_number("9876543210", "44") == "449876543210"


# --- settings -----------------------------------------------------------------------------------------------------------------

def test_the_settings_start_with_built_in_wording_and_show_previews(shop):
    seen = shop.boss.get("/reminders/settings").json()
    assert seen["confirmation_text"] == DEFAULT_CONFIRMATION and seen["warranty_lead_days"] == 30 and seen["country_code"] == "91"
    assert "{customer_name}" in seen["placeholders"] and "{expires_on}" in seen["placeholders"]
    assert "Ramesh Shah" in seen["confirmation_preview"] and "{customer_name}" not in seen["confirmation_preview"]


def test_the_owner_can_write_the_messages_in_gujarati_and_they_are_used(shop):
    shop.boss.patch("/reminders/settings", json={"confirmation_text": "નમસ્તે {customer_name}, {business_name} તરફથી. આવતીકાલે {date} ના રોજ {service} માટે મુલાકાત.",
                                                 "warranty_text": "{customer_name}, {service} ની વોરંટી {expires_on} એ પૂરી થાય છે."})
    shop.job(tech=shop.technician(), day=day(1))
    shop.completed_job()
    messages = {r["kind"]: r["message"] for r in everything(shop)}
    assert messages["job_confirmation"].startswith("નમસ્તે Mehul Shah,") and pretty(1) in messages["job_confirmation"]
    assert "વોરંટી" in messages["warranty_expiry"] and "Drilling" in messages["warranty_expiry"]
    assert message_of([r for r in everything(shop) if r["kind"] == "job_confirmation"][0]["whatsapp_link"]).startswith("નમસ્તે")


def test_null_goes_back_to_the_built_in_wording(shop):
    shop.boss.patch("/reminders/settings", json={"confirmation_text": "Custom {customer_name}", "warranty_lead_days": 10, "country_code": "44"})
    back = shop.boss.patch("/reminders/settings", json={"confirmation_text": None, "warranty_lead_days": None, "country_code": None}).json()
    assert back["confirmation_text"] == DEFAULT_CONFIRMATION and back["warranty_lead_days"] == 30 and back["country_code"] == "91"


@pytest.mark.parametrize("bad", [
    {}, {"confirmation_text": "Hello {customer_nmae}"}, {"confirmation_text": "Hello {price}"}, {"confirmation_text": "   "},
    {"confirmation_text": "x" * 601}, {"confirmation_text": "a\u0000b"}, {"warranty_text": "{technician}"},
    {"warranty_lead_days": 0}, {"warranty_lead_days": 366}, {"warranty_lead_days": "soon"}, {"warranty_lead_days": 1.5},
    {"country_code": "abc"}, {"country_code": "1234"}, {"country_code": "+91"}, {"country_code": ""},
])
def test_bad_settings_are_rejected_and_nothing_changes(shop, bad):
    before = shop.boss.get("/reminders/settings").json()
    assert shop.boss.patch("/reminders/settings", json=bad).status_code == 422
    assert shop.boss.get("/reminders/settings").json() == before


def test_text_that_only_looks_like_code_is_never_run(shop):
    shop.boss.patch("/reminders/settings", json={"confirmation_text": "Hi {customer_name.__class__} {0} {customer_name!r} %s {__import__('os')}"})
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    assert reminder["message"] == "Hi {customer_name.__class__} {0} {customer_name!r} %s {__import__('os')}"   # untouched, harmless


def test_a_custom_country_code_is_added_to_ten_digit_numbers(shop):
    shop.boss.patch("/reminders/settings", json={"country_code": "44"})
    shop.job(tech=shop.technician(), day=day(1))
    assert due(shop)[0]["whatsapp_link"].startswith("https://wa.me/449876543210?text=")


def test_a_new_lead_time_only_applies_to_reminders_made_afterwards(shop):
    shop.completed_job()
    [original] = everything(shop)
    shop.boss.patch("/reminders/settings", json={"warranty_lead_days": 60})
    shop.completed_job()
    now = {r["id"]: r["due_on"] for r in everything(shop)}
    assert now[original["id"]] == original["due_on"]                                 # the old one did not move
    newer = [due_on for rid, due_on in now.items() if rid != original["id"]]
    assert newer == [(add_months(today_local(), 24) - timedelta(days=60)).isoformat()]


def test_only_the_owner_changes_settings_staff_can_read_them(shop):
    staff = shop.staff()
    assert staff.get("/reminders/settings").status_code == 200
    assert staff.patch("/reminders/settings", json={"warranty_lead_days": 5}).status_code == 403
    assert shop.technician()["client"].get("/reminders/settings").status_code == 403
    assert shop.boss.get("/reminders/settings").json()["warranty_lead_days"] == 30


def test_settings_changes_are_audited_without_the_wording(shop, owner):
    shop.boss.patch("/reminders/settings", json={"confirmation_text": "Secret wording {customer_name}", "warranty_lead_days": 20})
    detail = owner.execute("SELECT detail FROM audit_log WHERE business_id = %s AND action = 'reminder_settings_updated'", (shop.business,)).fetchone()[0]
    assert detail == {"fields": ["confirmation_text", "warranty_lead_days"]}


# --- marking sent, skipped, reopening ------------------------------------------------------------------------------------------

def test_marking_a_reminder_sent_moves_it_out_of_the_to_do_list(shop, owner):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    sent = shop.boss.post(f"/reminders/{reminder['id']}/sent")
    assert sent.status_code == 200 and sent.json()["status"] == "sent" and sent.json()["sent_at"]
    assert due(shop) == [] and reminders(shop, status="sent", when="all")[0]["id"] == reminder["id"]
    assert owner.execute("SELECT handled_by FROM reminders WHERE id = %s", (reminder["id"],)).fetchone()[0] == shop.owner_user["id"]


def test_a_reminder_can_only_be_handled_once(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    rid = reminder["id"]
    assert shop.boss.post(f"/reminders/{rid}/sent").status_code == 200
    for again in (shop.boss.post(f"/reminders/{rid}/sent"), shop.boss.post(f"/reminders/{rid}/skip")):
        assert again.status_code == 409 and "not pending" in again.json()["detail"]
    assert shop.boss.get(f"/reminders/{rid}").json()["status"] == "sent"


def test_skip_and_reopen(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    rid = reminder["id"]
    assert shop.boss.post(f"/reminders/{rid}/reopen").status_code == 409                # already pending
    assert shop.boss.post(f"/reminders/{rid}/skip").json()["status"] == "skipped"
    back = shop.boss.post(f"/reminders/{rid}/reopen").json()
    assert back["status"] == "pending" and back["sent_at"] is None
    shop.boss.post(f"/reminders/{rid}/sent")
    assert shop.boss.post(f"/reminders/{rid}/reopen").json()["status"] == "pending"


def test_missing_reminders_are_404_and_bad_ids_are_rejected(shop):
    for action in ("sent", "skip", "reopen"):
        assert shop.boss.post(f"/reminders/999999999/{action}").status_code == 404
    assert shop.boss.get("/reminders/999999999").status_code == 404
    for bad in ("abc", "0", "-1", "99999999999999999999"):
        assert shop.boss.get(f"/reminders/{bad}").status_code == 422
        assert shop.boss.post(f"/reminders/{bad}/sent").status_code == 422


def test_handling_reminders_is_audited(shop, owner):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    rid = reminder["id"]
    shop.boss.post(f"/reminders/{rid}/sent")
    shop.boss.post(f"/reminders/{rid}/reopen")
    shop.boss.post(f"/reminders/{rid}/skip")
    actions = [r[0] for r in owner.execute("SELECT action FROM audit_log WHERE business_id = %s AND entity = 'reminder' ORDER BY id", (shop.business,)).fetchall()]
    assert actions == ["reminder_sent", "reminder_reopened", "reminder_skipped"]


# --- who may use it ------------------------------------------------------------------------------------------------------------------

def test_office_staff_can_work_the_list_but_technicians_cannot_touch_reminders(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    rid = reminder["id"]
    tech = shop.technician()["client"]
    for call in (lambda: tech.get("/reminders"), lambda: tech.get(f"/reminders/{rid}"), lambda: tech.post(f"/reminders/{rid}/sent"),
                 lambda: tech.post(f"/reminders/{rid}/skip"), lambda: tech.post(f"/reminders/{rid}/reopen"), lambda: tech.get("/reminders/settings")):
        assert call().status_code == 403
    staff = shop.staff()
    assert len(staff.get("/reminders").json()) == 1 and staff.post(f"/reminders/{rid}/sent").status_code == 200


def test_every_reminder_endpoint_needs_a_login():
    anonymous = TestClient(app)
    for call in (lambda: anonymous.get("/reminders"), lambda: anonymous.get("/reminders/1"), lambda: anonymous.post("/reminders/1/sent"),
                 lambda: anonymous.post("/reminders/1/skip"), lambda: anonymous.post("/reminders/1/reopen"),
                 lambda: anonymous.get("/reminders/settings"), lambda: anonymous.patch("/reminders/settings", json={"warranty_lead_days": 5})):
        assert call().status_code == 401


def test_changes_from_a_foreign_origin_are_refused(shop):
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    evil = {"Origin": "https://evil.example"}
    for call in (lambda: shop.boss.post(f"/reminders/{reminder['id']}/sent", headers=evil), lambda: shop.boss.post(f"/reminders/{reminder['id']}/skip", headers=evil),
                 lambda: shop.boss.post(f"/reminders/{reminder['id']}/reopen", headers=evil),
                 lambda: shop.boss.patch("/reminders/settings", json={"warranty_lead_days": 5}, headers=evil)):
        assert call().status_code == 403
    assert shop.boss.get(f"/reminders/{reminder['id']}").json()["status"] == "pending"
    assert shop.boss.get("/reminders/settings").json()["warranty_lead_days"] == 30


# --- one business must never touch another's reminders ------------------------------------------------------------------------------------

def test_one_business_cannot_see_or_handle_anothers_reminders(shop, world, owner):
    rival = Shop(world)
    shop.job(tech=shop.technician(), day=day(1))
    [reminder] = due(shop)
    rid = reminder["id"]

    assert everything(rival) == [] and reminders(rival, when="upcoming") == []
    missing = rival.boss.get("/reminders/999999999")
    probes = [rival.boss.get(f"/reminders/{rid}"), rival.boss.post(f"/reminders/{rid}/sent"),
              rival.boss.post(f"/reminders/{rid}/skip"), rival.boss.post(f"/reminders/{rid}/reopen")]
    for probe in probes:
        assert probe.status_code == 404 and probe.json() == missing.json() and "Mehul" not in probe.text
    assert owner.execute("SELECT status FROM reminders WHERE id = %s", (rid,)).fetchone() == ("pending",)


def test_each_business_has_its_own_reminder_settings(shop, world):
    rival = Shop(world)
    shop.boss.patch("/reminders/settings", json={"confirmation_text": "Ours {customer_name}", "warranty_lead_days": 7, "country_code": "44"})
    theirs = rival.boss.get("/reminders/settings").json()
    assert theirs["confirmation_text"] == DEFAULT_CONFIRMATION and theirs["warranty_lead_days"] == 30 and theirs["country_code"] == "91"


def test_row_level_security_alone_still_protects_reminders(shop, world):
    """Defence in depth: a query with NO business filter still sees only the caller's own reminders."""
    from sqlalchemy import text

    from app.db import get_engine

    rival = Shop(world)
    shop.job(tech=shop.technician(), day=day(1))
    rival.job(tech=rival.technician(), day=day(1))
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(shop.business)})
        count = conn.execute(text("SELECT count(*) FROM reminders")).scalar_one()
    assert count == 1
