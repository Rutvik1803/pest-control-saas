"""The real sending: our VAPID signature, the encryption only the device can undo, and how a slow or broken push service is handled.
A fake push service on this machine receives the request; the test then decrypts it with the device's own private key."""
import json
import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from pydantic import SecretStr

from app import push
from app.config import Settings, settings
from app.vapid import new_key_pair, private_key_object, public_key_of
from tests.push_helpers import SUBJECT, Device, FakePushService, check_vapid_header, push_on  # noqa: F401  (push_on is a fixture)


@pytest.fixture
def service():
    fake = FakePushService()
    yield fake
    fake.close()


def send(device: Device, service: FakePushService, message: dict | None = None) -> int:
    subscription = {**device.stored(), "endpoint": service.endpoint()}
    return push.deliver(subscription, json.dumps(message or push.JOB_ASSIGNED))


# --- what actually goes over the wire -------------------------------------------------------------------------------------------

def test_the_message_arrives_signed_by_us_and_only_the_device_can_read_it(push_on, service):
    device = Device()
    assert send(device, service) == 201
    [request] = service.requests
    headers = request["headers"]
    assert request["path"] == "/push/device"
    assert headers["content-encoding"] == "aes128gcm" and headers["ttl"] == str(push.MESSAGE_LIFETIME_SECONDS) and headers["urgency"] == "high"
    claims = check_vapid_header(headers["authorization"], service.origin, push_on)  # a genuine signature by OUR private key
    assert claims["sub"] == SUBJECT
    assert request["body"] != json.dumps(push.JOB_ASSIGNED).encode() and b"New job assigned" not in request["body"]  # encrypted in transit
    assert device.decrypt(request["body"]) == push.JOB_ASSIGNED  # and the device's own key reads it exactly


def test_another_devices_key_cannot_read_the_message(push_on, service):
    device, stranger = Device(), Device()
    send(device, service)
    with pytest.raises(Exception):
        stranger.decrypt(service.requests[0]["body"])


def test_every_message_is_encrypted_afresh(push_on, service):
    device = Device()
    send(device, service)
    send(device, service)
    first, second = (r["body"] for r in service.requests)
    assert first != second  # a new salt and key each time: nothing can be replayed or compared


def test_what_a_lock_screen_can_show_is_generic():
    """Anyone holding the phone can read the lock screen, so a message never carries customer details."""
    for message in (push.JOB_ASSIGNED, push.TEST_MESSAGE):
        assert set(message) == {"kind", "title", "body", "url"}
        assert message["url"].startswith("/") and not message["url"].startswith("//")
        text = json.dumps(message).lower()
        for private in ("phone", "address", "customer", "₹", "rs.", "@"):
            assert private not in text, private


# --- how a push service's answer is understood ---------------------------------------------------------------------------------

@pytest.mark.parametrize("status", [201, 202, 404, 410, 400, 401, 403, 413, 429, 500, 503])
def test_the_push_services_answer_is_passed_on_as_it_is(push_on, status):
    fake = FakePushService(status=status)
    try:
        assert send(Device(), fake) == status
    finally:
        fake.close()


def test_a_push_service_that_is_not_there_answers_zero_and_does_not_raise(push_on):
    fake = FakePushService()
    device, endpoint = Device(), fake.endpoint()
    fake.close()  # nothing listens on that port any more
    assert push.deliver({**device.stored(), "endpoint": endpoint}, json.dumps(push.JOB_ASSIGNED)) == 0


def test_a_slow_push_service_is_given_up_on_quickly(push_on):
    fake = FakePushService(delay=6)
    started = time.time()
    try:
        assert send(Device(), fake) == 0
    finally:
        fake.close()
    assert time.time() - started < push.PUSH_TIMEOUT_SECONDS + 2


def test_broken_device_keys_do_not_raise(push_on, service):
    bad = {"endpoint": service.endpoint(), "p256dh": "AAAA" * 10, "auth": "AAAA" * 4}
    assert push.deliver(bad, json.dumps(push.JOB_ASSIGNED)) == 0


# --- the key pair and the settings ---------------------------------------------------------------------------------------------

def test_a_new_pair_belongs_together_and_every_pair_is_different():
    one, two = new_key_pair(), new_key_pair()
    assert public_key_of(one[1]) == one[0] and one != two
    assert len(__import__("base64").urlsafe_b64decode(one[0] + "==")) == 65  # the browser's "applicationServerKey" form


def test_only_a_p256_key_is_accepted_as_the_private_key():
    other = ec.generate_private_key(ec.SECP384R1()).private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    rsa_key = rsa.generate_private_key(65537, 2048).private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    for der in (other, rsa_key):
        with pytest.raises(ValueError):
            private_key_object(__import__("base64").urlsafe_b64encode(der).decode())


def test_the_push_settings_are_all_or_nothing_and_must_match():
    public, private = new_key_pair()
    good = dict(vapid_public_key=public, vapid_private_key=private, vapid_subject="https://example.org")
    assert Settings(_env_file=None, **good).push_enabled
    assert Settings(_env_file=None, vapid_public_key=public, vapid_private_key=private, vapid_subject="mailto:a@example.org").push_enabled
    assert not Settings(_env_file=None).push_enabled
    for broken in ({**good, "vapid_subject": None}, {**good, "vapid_private_key": None}, {**good, "vapid_public_key": None},
                   {**good, "vapid_subject": "example.org"}, {**good, "vapid_public_key": new_key_pair()[0]}):
        with pytest.raises(ValueError) as problem:
            Settings(_env_file=None, **broken)
        assert private not in str(problem.value)  # a start-up mistake never prints the secret


def test_the_private_key_never_shows_in_a_printout(push_on):
    assert isinstance(settings.vapid_private_key, SecretStr)
    secret = settings.vapid_private_key.get_secret_value()
    assert secret not in repr(settings) and secret not in str(settings) and secret not in settings.model_dump_json()
