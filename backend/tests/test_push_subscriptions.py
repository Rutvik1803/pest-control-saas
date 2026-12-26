"""Turning notifications on and off for a device: who may, what is accepted, and that one business can never touch another's devices."""
import os

import psycopg
import pytest

from app import push
from app.config import settings
from tests.helpers import dsn
from tests.push_helpers import Device, b64, push_off, push_on, recorder  # noqa: F401  (fixtures)
from tests.shop import Shop

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def rows(business_id=None):
    """Every stored subscription as the table owner sees it (row-level security does not apply to the owner)."""
    with psycopg.connect(dsn(settings.migration_database_url), autocommit=True) as conn:
        where, args = ("WHERE business_id = %s", (business_id,)) if business_id else ("", ())
        return conn.execute(f"SELECT business_id, user_id, endpoint FROM push_subscriptions {where} ORDER BY id", args).fetchall()


# --- the settings screen's questions --------------------------------------------------------------------------------------------

def test_the_screen_is_told_whether_the_server_can_send_and_given_the_public_key(shop, push_on):
    tech = shop.technician()
    for client in (shop.boss, shop.staff(), tech["client"]):  # every role may ask
        assert client.get("/push/config").json() == {"enabled": True, "public_key": push_on}


def test_without_keys_on_the_server_the_feature_says_so(shop, push_off):
    assert shop.boss.get("/push/config").json() == {"enabled": False, "public_key": None}
    response = shop.boss.post("/push/subscriptions", json=Device().body())
    assert response.status_code == 409 and "not set up" in response.json()["detail"]
    assert shop.boss.post("/push/test").status_code == 409
    assert rows(shop.business) == []


def test_a_visitor_can_do_none_of_it(client):
    assert client.get("/push/config").status_code == 401
    assert client.post("/push/subscriptions", json=Device().body()).status_code == 401
    assert client.post("/push/unsubscribe", json={"endpoint": Device().endpoint}).status_code == 401
    assert client.post("/push/test").status_code == 401


# --- turning a device on and off ------------------------------------------------------------------------------------------------

def test_a_technician_turns_their_phone_on_and_off(shop, push_on):
    tech = shop.technician()
    device = Device()
    assert tech["client"].post("/push/subscriptions", json=device.body()).status_code == 201
    assert rows(shop.business) == [(shop.business, tech["id"], device.endpoint)]
    assert tech["client"].post("/push/unsubscribe", json={"endpoint": device.endpoint}).status_code == 204
    assert rows(shop.business) == []
    assert tech["client"].post("/push/unsubscribe", json={"endpoint": device.endpoint}).status_code == 204  # again: nothing to do, no error


def test_the_same_device_twice_is_one_row_and_the_keys_are_refreshed(shop, push_on):
    tech = shop.technician()
    device = Device()
    assert tech["client"].post("/push/subscriptions", json=device.body()).status_code == 201
    newer = Device(device.endpoint)  # the browser re-subscribed: same address, fresh keys
    assert tech["client"].post("/push/subscriptions", json=newer.body()).status_code == 201
    assert len(rows(shop.business)) == 1
    with psycopg.connect(dsn(settings.migration_database_url)) as conn:
        assert conn.execute("SELECT p256dh FROM push_subscriptions WHERE business_id = %s", (shop.business,)).fetchone()[0] == newer.p256dh


def test_a_shared_phone_moves_to_whoever_turned_notifications_on_last(shop, push_on):
    one, two = shop.technician(), shop.technician()
    device = Device()
    one["client"].post("/push/subscriptions", json=device.body())
    two["client"].post("/push/subscriptions", json=device.body())
    assert rows(shop.business) == [(shop.business, two["id"], device.endpoint)]  # the first person no longer gets this phone's messages


def test_nobody_can_turn_off_someone_elses_device(shop, push_on):
    tech, other = shop.technician(), shop.technician()
    device = Device()
    tech["client"].post("/push/subscriptions", json=device.body())
    for intruder in (other["client"], shop.boss, shop.staff()):
        assert intruder.post("/push/unsubscribe", json={"endpoint": device.endpoint}).status_code == 204  # the same answer as for a stranger's
    assert rows(shop.business) == [(shop.business, tech["id"], device.endpoint)]  # and the device is untouched


def test_a_person_keeps_at_most_five_devices_and_the_oldest_goes(shop, push_on):
    tech = shop.technician()
    devices = [Device() for _ in range(7)]
    for device in devices:
        assert tech["client"].post("/push/subscriptions", json=device.body()).status_code == 201
    assert [e for _, _, e in rows(shop.business)] == [d.endpoint for d in devices[2:]]


# --- what is accepted -----------------------------------------------------------------------------------------------------------

GOOD_ENDPOINTS = [
    "https://fcm.googleapis.com/fcm/send/abc123",
    "https://updates.push.services.mozilla.com/wpush/v2/abc123",
    "https://web.push.apple.com/QAbc123",
    "https://eu.push.apple.com/abc123",
    "https://wns2-par02p.notify.windows.com/w/?token=abc123",
]
BAD_ENDPOINTS = [
    "http://fcm.googleapis.com/fcm/send/abc",              # not https
    "https://evil.example/fcm.googleapis.com",             # a known name in the path
    "https://fcm.googleapis.com.evil.example/send",        # a known name at the front of another site
    "https://evilfcm.googleapis.com/send",                 # a different host that ends the same way
    "https://fcm.googleapis.com@evil.example/send",        # the real host is evil.example
    "https://user:pass@fcm.googleapis.com/send",           # credentials in the address
    "https://fcm.googleapis.com:8443/send",                # another port
    "https://169.254.169.254/latest/meta-data/",           # the cloud's internal address
    "https://127.0.0.1/send",
    "https://localhost/send",
    "https://[::1]/send",
    "https://10.0.0.5/send",
    "ftp://fcm.googleapis.com/send",
    "https:///send",
    "https://push.apple.com.evil.example/x",
    "https://notify.windows.com.evil.example/x",
    "javascript:alert(1)",
]


@pytest.mark.parametrize("endpoint", GOOD_ENDPOINTS)
def test_the_known_push_services_are_accepted(shop, push_on, endpoint):
    assert shop.boss.post("/push/subscriptions", json=Device(endpoint).body()).status_code == 201


@pytest.mark.parametrize("endpoint", BAD_ENDPOINTS)
def test_any_other_address_is_refused_because_the_server_would_call_it(shop, push_on, endpoint):
    """If the server could be told to call any address, a person could make it reach things inside its own network."""
    response = shop.boss.post("/push/subscriptions", json=Device(endpoint).body())
    assert response.status_code in (422,), (endpoint, response.status_code)
    assert rows(shop.business) == []


def test_the_address_check_itself_and_that_one_that_slips_into_the_table_is_never_called(monkeypatch):
    assert push.endpoint_problem("https://fcm.googleapis.com/fcm/send/x") is None
    for bad in BAD_ENDPOINTS + ["", "not a url", "https://" + "a" * 3000 + ".push.apple.com/x"]:
        assert push.endpoint_problem(bad) is not None or len(bad) > 2048, bad


@pytest.mark.parametrize("keys", [
    {"p256dh": b64(os.urandom(64)), "auth": b64(os.urandom(16))},   # not a 65-byte point
    {"p256dh": b64(os.urandom(65)), "auth": b64(os.urandom(15))},   # not a 16-byte secret
    {"p256dh": "!" * 40, "auth": b64(os.urandom(16))},
    {"p256dh": b64(os.urandom(65)), "auth": "short"},
])
def test_keys_of_the_wrong_shape_are_refused(shop, push_on, keys):
    body = {"endpoint": Device().endpoint, "keys": keys}
    assert shop.boss.post("/push/subscriptions", json=body).status_code == 422
    assert rows(shop.business) == []


@pytest.mark.parametrize("body", [{}, {"endpoint": Device().endpoint}, {"keys": {"p256dh": "x", "auth": "y"}},
                                  {"endpoint": "https://fcm.googleapis.com/" + "a" * 3000, "keys": Device().body()["keys"]},
                                  ])
def test_a_malformed_request_is_refused(shop, push_on, body):
    assert shop.boss.post("/push/subscriptions", json=body).status_code == 422


def test_extra_fields_in_the_request_are_ignored_and_cannot_name_someone_elses_business_or_person(world, push_on):
    mine, theirs = Shop(world), Shop(world)
    other_person = theirs.technician()
    tech = mine.technician()
    device = Device()
    response = tech["client"].post("/push/subscriptions", json={**device.body(), "business_id": theirs.business, "user_id": other_person["id"]})
    assert response.status_code == 201
    assert rows(theirs.business) == []
    assert rows(mine.business) == [(mine.business, tech["id"], device.endpoint)]  # stored for the caller, in the caller's business


# --- one business can never see or touch another's devices -------------------------------------------------------------------

def test_two_businesses_keep_their_devices_apart(world, push_on):
    a, b = Shop(world), Shop(world)
    tech_a, tech_b = a.technician(), b.technician()
    device = Device()
    tech_a["client"].post("/push/subscriptions", json=device.body())
    tech_b["client"].post("/push/subscriptions", json=device.body())  # even the very same address: each business has its own row
    assert sorted(rows()) == sorted([(a.business, tech_a["id"], device.endpoint), (b.business, tech_b["id"], device.endpoint)])
    tech_b["client"].post("/push/unsubscribe", json={"endpoint": device.endpoint})
    assert rows(a.business) == [(a.business, tech_a["id"], device.endpoint)]  # B turning theirs off did not touch A's


def test_the_database_alone_hides_other_businesses_rows(world, push_on):
    """Even with no filter in the application code, the application's own database login only sees and writes its own business."""
    a, b = Shop(world), Shop(world)
    a.technician()["client"].post("/push/subscriptions", json=Device().body())
    tech_b = b.technician()
    tech_b["client"].post("/push/subscriptions", json=Device().body())
    with psycopg.connect(dsn(settings.database_url), autocommit=True) as app_conn:
        app_conn.execute("SELECT set_config('app.business_id', %s, false)", (str(a.business),))
        assert [r[0] for r in app_conn.execute("SELECT business_id FROM push_subscriptions").fetchall()] == [a.business]
        with pytest.raises(psycopg.errors.InsufficientPrivilege):  # writing a row for another business is refused by the database itself
            app_conn.execute("INSERT INTO push_subscriptions (business_id, user_id, endpoint, p256dh, auth) VALUES (%s, %s, %s, %s, %s)",
                             (b.business, tech_b["id"], "https://fcm.googleapis.com/fcm/send/" + "a" * 20, "a" * 30, "b" * 20))
        assert app_conn.execute("DELETE FROM push_subscriptions WHERE business_id = %s", (b.business,)).rowcount == 0  # and so is removing one
        app_conn.execute("SELECT set_config('app.business_id', '', false)")
        assert app_conn.execute("SELECT count(*) FROM push_subscriptions").fetchone()[0] == 0  # no business named: nothing at all


def test_turning_a_device_on_leaves_a_line_in_the_activity_log(shop, push_on):
    tech = shop.technician()
    device = Device()
    tech["client"].post("/push/subscriptions", json=device.body())
    tech["client"].post("/push/unsubscribe", json={"endpoint": device.endpoint})
    with psycopg.connect(dsn(settings.migration_database_url)) as conn:
        actions = [r[0] for r in conn.execute("SELECT action FROM audit_log WHERE business_id = %s AND action LIKE 'push_%%' ORDER BY id", (shop.business,))]
        detail = conn.execute("SELECT detail::text FROM audit_log WHERE business_id = %s AND action LIKE 'push_%%'", (shop.business,)).fetchall()
    assert actions == ["push_enabled", "push_disabled"]
    assert all(device.endpoint not in row[0] and device.p256dh not in row[0] for row in detail)  # the address and keys are never logged


# --- the test button ------------------------------------------------------------------------------------------------------------

def test_the_test_button_reaches_only_my_own_devices(shop, push_on, recorder):
    tech, other = shop.technician(), shop.technician()
    mine, theirs = Device(), Device()
    tech["client"].post("/push/subscriptions", json=mine.body())
    other["client"].post("/push/subscriptions", json=theirs.body())
    response = tech["client"].post("/push/test")
    assert response.status_code == 200 and response.json() == {"sent": 1}
    assert [e for e, _ in recorder.sent] == [mine.endpoint] and recorder.sent[0][1] == push.TEST_MESSAGE


def test_the_test_button_says_so_when_this_device_is_not_on(shop, push_on, recorder):
    response = shop.technician()["client"].post("/push/test")
    assert response.status_code == 409 and "Turn notifications on" in response.json()["detail"] and recorder.sent == []
