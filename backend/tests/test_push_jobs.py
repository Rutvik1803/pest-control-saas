"""A technician is told when a job is assigned to them, after it is saved, and a problem with notifications can never stop a job being saved."""
import inspect
import time

import psycopg
import pytest

from app import jobs, push
from app.config import settings
from tests.helpers import dsn
from tests.push_helpers import Device, push_off, push_on, recorder  # noqa: F401  (fixtures)
from tests.shop import TODAY, TOMORROW, Shop

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def with_phone(tech, count=1):
    """Turn notifications on for this technician on `count` phones; returns the devices."""
    devices = [Device() for _ in range(count)]
    for device in devices:
        assert tech["client"].post("/push/subscriptions", json=device.body()).status_code == 201
    return devices


def endpoints_told(recorder):
    return [e for e, _ in recorder.sent]


# --- when a technician is told ----------------------------------------------------------------------------------------------

def test_a_job_made_for_a_technician_tells_that_technicians_phone(shop, push_on, recorder):
    tech = shop.technician()
    [phone] = with_phone(tech)
    shop.job(tech=tech, day=TOMORROW())
    assert recorder.sent == [(phone.endpoint, push.JOB_ASSIGNED)]


def test_every_phone_of_that_technician_is_told_and_nobody_else(world, push_on, recorder):
    mine, other_business = Shop(world), Shop(world)
    tech, colleague = mine.technician(), mine.technician()
    owner_phone = Device()
    mine.boss.post("/push/subscriptions", json=owner_phone.body())          # the owner has notifications on too
    their_tech = other_business.technician()
    phones = with_phone(tech, 2)
    colleague_phone = with_phone(colleague)[0]
    stranger_phone = with_phone(their_tech)[0]                              # another business's technician
    mine.job(tech=tech, day=TODAY())
    assert sorted(endpoints_told(recorder)) == sorted(p.endpoint for p in phones)
    assert colleague_phone.endpoint not in endpoints_told(recorder) and stranger_phone.endpoint not in endpoints_told(recorder)
    assert owner_phone.endpoint not in endpoints_told(recorder)


def test_a_quote_or_a_half_planned_job_tells_nobody(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech)
    shop.job()                                  # a quote: no technician, no date
    shop.job(tech=tech)                         # a technician but no date: still only a quote
    shop.job(day=TOMORROW())                    # a date but no technician
    assert recorder.sent == []


def test_giving_a_quote_a_technician_and_a_date_tells_them(shop, push_on, recorder):
    tech = shop.technician()
    [phone] = with_phone(tech)
    quote = shop.job()
    assert shop.boss.patch(f"/jobs/{quote['id']}", json={"technician_id": tech["id"]}).status_code == 200
    assert recorder.sent == []                                                         # still no date
    assert shop.boss.patch(f"/jobs/{quote['id']}", json={"scheduled_date": TOMORROW()}).status_code == 200
    assert endpoints_told(recorder) == [phone.endpoint]                                # now it is scheduled


def test_moving_a_job_to_another_technician_tells_only_the_new_one(shop, push_on, recorder):
    old, new = shop.technician(), shop.technician()
    [old_phone], [new_phone] = with_phone(old), with_phone(new)
    job = shop.job(tech=old, day=TOMORROW())
    recorder.sent.clear()
    assert shop.boss.patch(f"/jobs/{job['id']}", json={"technician_id": new["id"]}).status_code == 200
    assert endpoints_told(recorder) == [new_phone.endpoint]
    assert old_phone.endpoint not in endpoints_told(recorder)


@pytest.mark.parametrize("change", [
    {"scheduled_date": "TOMORROW2"},          # only the day moved: the same technician, not "assigned"
    {"notes": "Bring the long ladder"},       # a note
    {"technician_id": "SAME"},                # the same technician chosen again
])
def test_other_changes_to_a_job_do_not_send_a_new_job_message(shop, push_on, recorder, change):
    tech = shop.technician()
    with_phone(tech)
    job = shop.job(tech=tech, day=TOMORROW())
    recorder.sent.clear()
    body = {k: (tech["id"] if v == "SAME" else (shop_day_after(TOMORROW()) if v == "TOMORROW2" else v)) for k, v in change.items()}
    assert shop.boss.patch(f"/jobs/{job['id']}", json=body).status_code == 200
    assert recorder.sent == []


def shop_day_after(day: str) -> str:
    from datetime import date, timedelta

    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def test_cancelling_or_finishing_a_job_sends_nothing(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech)
    job = shop.job(tech=tech, day=TODAY())
    recorder.sent.clear()
    shop.completed_job(tech=tech)  # makes and finishes another job; finishing is not "assigned"
    told_for_the_new_job = len(recorder.sent)
    recorder.sent.clear()
    assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 200
    assert shop.boss.post(f"/jobs/{shop.job(tech=tech, day=TOMORROW())['id']}/cancel").status_code == 200
    assert told_for_the_new_job == 1                       # the "assigned" message for the job made inside completed_job
    assert len(recorder.sent) == 1                         # only the job just made above; finishing and cancelling told nobody


# --- what the message says --------------------------------------------------------------------------------------------------

def test_the_message_names_no_customer(shop, push_on, recorder):
    """The customer in this shop is 'Mehul Shah', 9876543210, 12 Shyamal Society, Satellite. None of it may be on a lock screen."""
    tech = shop.technician()
    with_phone(tech)
    shop.job(tech=tech, day=TODAY(), notes="Gate code 4455, ask for the owner's mother")
    [(_, message)] = recorder.sent
    everything = str(message)
    for private in ("Mehul", "Shah", "9876543210", "Shyamal", "Satellite", "4455", "mother", "₹"):
        assert private not in everything, private
    assert message == push.JOB_ASSIGNED


# --- after the save, and never in the way ------------------------------------------------------------------------------------

def test_the_message_is_sent_only_after_the_job_is_saved(shop, push_on, recorder):
    """At the moment of sending, a separate database connection (which sees only committed data) must already see the job."""
    tech = shop.technician()
    with_phone(tech)
    seen = []

    def check(subscription, message):
        with psycopg.connect(dsn(settings.migration_database_url), autocommit=True) as conn:
            seen.append(conn.execute("SELECT count(*) FROM jobs WHERE business_id = %s AND technician_id = %s", (shop.business, tech["id"])).fetchone()[0])

    recorder.on_send = check
    shop.job(tech=tech, day=TODAY())
    assert seen == [1]


def test_the_outbox_comes_before_the_database_in_the_endpoint_so_it_closes_after_the_commit():
    for endpoint in (jobs.create_job, jobs.change_job):
        names = list(inspect.signature(endpoint).parameters)
        assert names.index("outbox") < names.index("conn"), endpoint.__name__


def test_a_request_that_fails_sends_nothing(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech)
    assert shop.boss.post("/jobs", json={"customer_id": 999999999, "technician_id": tech["id"], "scheduled_date": TOMORROW(),
                                         "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]}).status_code == 404
    assert shop.boss.post("/jobs", json={"customer_id": shop.customer, "technician_id": tech["id"], "scheduled_date": "2020-01-01",
                                         "lines": [{"service_id": shop.drilling, "area_sqft": "100"}]}).status_code == 422
    assert shop.boss.patch("/jobs/999999999", json={"technician_id": tech["id"]}).status_code == 404
    assert recorder.sent == []


def test_a_push_service_that_blows_up_cannot_stop_a_job_being_saved(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech)
    recorder.raise_error = True
    job = shop.job(tech=tech, day=TOMORROW())                                      # shop.job asserts the 201
    assert shop.boss.get(f"/jobs/{job['id']}").json()["status"] == "scheduled"


def test_even_a_failure_inside_the_sender_itself_cannot_stop_a_job_being_saved(shop, push_on, recorder, monkeypatch):
    """Not only a push service answering badly: the lookup of the technician's phones can fail too (the database is busy, say)."""
    tech = shop.technician()
    with_phone(tech)

    def boom(*args, **kwargs):
        raise RuntimeError("the database could not be reached")

    monkeypatch.setattr(push, "_subscriptions_of", boom)
    job = shop.job(tech=tech, day=TOMORROW())                                       # shop.job asserts the 201
    assert shop.boss.get(f"/jobs/{job['id']}").json()["status"] == "scheduled"


def test_one_phone_failing_does_not_stop_the_technicians_other_phones(shop, push_on, recorder, monkeypatch):
    tech = shop.technician()
    bad, good = with_phone(tech, 2)
    real = recorder.__call__

    def picky(subscription, payload):
        if subscription["endpoint"] == bad.endpoint:
            raise RuntimeError("boom")
        return real(subscription, payload)

    monkeypatch.setattr(push, "deliver", picky)
    shop.job(tech=tech, day=TOMORROW())
    assert endpoints_told(recorder) == [good.endpoint]


def test_a_slow_push_service_does_not_make_saving_slow(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech, 2)
    recorder.delay = 6                                    # the push service takes far longer than we will wait
    started = time.time()
    job = shop.job(tech=tech, day=TOMORROW())
    assert time.time() - started < push.PUSH_BUDGET_SECONDS + 2.5
    assert shop.boss.get(f"/jobs/{job['id']}").status_code == 200


def test_with_no_push_keys_a_job_is_saved_and_nothing_is_attempted(shop, push_off, recorder):
    tech = shop.technician()
    shop.job(tech=tech, day=TOMORROW())
    assert recorder.sent == []


# --- devices the push service no longer knows --------------------------------------------------------------------------------

def stored(shop):
    with psycopg.connect(dsn(settings.migration_database_url), autocommit=True) as conn:
        return [r[0] for r in conn.execute("SELECT endpoint FROM push_subscriptions WHERE business_id = %s ORDER BY id", (shop.business,))]


@pytest.mark.parametrize("status", [404, 410])
def test_a_device_the_push_service_says_is_gone_is_forgotten(shop, push_on, recorder, status):
    tech = shop.technician()
    gone, alive = with_phone(tech, 2)
    recorder.per_endpoint[gone.endpoint] = status
    shop.job(tech=tech, day=TOMORROW())
    assert stored(shop) == [alive.endpoint]


@pytest.mark.parametrize("status", [0, 400, 401, 403, 413, 429, 500, 503])
def test_a_device_is_kept_when_the_problem_may_be_ours_or_only_for_now(shop, push_on, recorder, status):
    tech = shop.technician()
    [phone] = with_phone(tech)
    recorder.per_endpoint[phone.endpoint] = status
    shop.job(tech=tech, day=TOMORROW())
    assert stored(shop) == [phone.endpoint]


def test_a_deactivated_person_is_no_longer_sent_anything(shop, push_on, recorder):
    tech = shop.technician()
    with_phone(tech)
    assert shop.boss.post(f"/users/{tech['id']}/deactivate").status_code in (200, 204)
    assert push.send_to_user(shop.business, tech["id"], push.JOB_ASSIGNED) == 0
    assert recorder.sent == []


def test_a_stored_address_that_fails_the_check_is_dropped_and_never_called(shop, push_on, recorder):
    """The table only accepts https addresses, but should one that is not a known push service get in, the server must not call it."""
    tech = shop.technician()
    with psycopg.connect(dsn(settings.migration_database_url), autocommit=True) as conn:
        conn.execute("INSERT INTO push_subscriptions (business_id, user_id, endpoint, p256dh, auth) VALUES (%s, %s, %s, %s, %s)",
                     (shop.business, tech["id"], "https://169.254.169.254/latest/meta-data/", "a" * 30, "b" * 20))
    assert push.send_to_user(shop.business, tech["id"], push.JOB_ASSIGNED) == 0
    assert recorder.sent == [] and stored(shop) == []
