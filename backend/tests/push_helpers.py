"""Shared pieces for the push notification tests: a real device key pair, a fake push service on this machine, and the settings."""
import base64
import json
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from pydantic import SecretStr
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from app import push
from app.config import settings
from app.vapid import new_key_pair

SUBJECT = "https://example.org"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class Device:
    """What a phone's browser creates when it subscribes: a push address plus a key pair and a small secret."""

    def __init__(self, endpoint: str | None = None):
        self.private = ec.generate_private_key(ec.SECP256R1())
        self.auth_bytes = os.urandom(16)
        self.endpoint = endpoint or f"https://fcm.googleapis.com/fcm/send/{b64(os.urandom(24))}"

    @property
    def p256dh(self) -> str:
        return b64(self.private.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))

    @property
    def auth(self) -> str:
        return b64(self.auth_bytes)

    def body(self) -> dict:
        """The JSON a browser sends to POST /push/subscriptions."""
        return {"endpoint": self.endpoint, "keys": {"p256dh": self.p256dh, "auth": self.auth}}

    def stored(self) -> dict:
        return {"endpoint": self.endpoint, "p256dh": self.p256dh, "auth": self.auth}

    def decrypt(self, content: bytes) -> dict:
        import http_ece

        return json.loads(http_ece.decrypt(content, private_key=self.private, auth_secret=self.auth_bytes, version="aes128gcm"))


@pytest.fixture
def push_on(monkeypatch):
    """The server has push keys set (a fresh pair for every test)."""
    public, private = new_key_pair()
    monkeypatch.setattr(settings, "vapid_public_key", public)
    monkeypatch.setattr(settings, "vapid_private_key", SecretStr(private))
    monkeypatch.setattr(settings, "vapid_subject", SUBJECT)
    push._vapid.cache_clear()
    yield public
    push._vapid.cache_clear()


@pytest.fixture
def push_off(monkeypatch):
    monkeypatch.setattr(settings, "vapid_public_key", None)
    monkeypatch.setattr(settings, "vapid_private_key", None)
    monkeypatch.setattr(settings, "vapid_subject", None)
    push._vapid.cache_clear()


class Recorder:
    """Stands in for the real delivery: remembers every (endpoint, message) and answers with a status you choose."""

    def __init__(self):
        self.sent: list[tuple[str, dict]] = []
        self.status = 201
        self.per_endpoint: dict[str, int] = {}
        self.raise_error = False
        self.delay = 0.0
        self.on_send = None

    def __call__(self, subscription: dict, payload: str) -> int:
        if self.on_send:
            self.on_send(subscription, json.loads(payload))
        if self.delay:
            time.sleep(self.delay)
        if self.raise_error:
            raise RuntimeError("the push service blew up")
        self.sent.append((subscription["endpoint"], json.loads(payload)))
        return self.per_endpoint.get(subscription["endpoint"], self.status)

    def to(self, endpoint: str) -> list[dict]:
        return [message for e, message in self.sent if e == endpoint]


@pytest.fixture
def recorder(monkeypatch):
    fake = Recorder()
    monkeypatch.setattr(push, "deliver", fake)
    return fake


class FakePushService:
    """A real HTTP server on this machine that behaves like a push service and keeps what it was sent."""

    def __init__(self, status: int = 201, delay: float = 0.0):
        self.status, self.delay, self.requests = status, delay, []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                outer.requests.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
                if outer.delay:
                    time.sleep(outer.delay)
                self.send_response(outer.status)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):  # keep the test output quiet
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    @property
    def origin(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def endpoint(self, name: str = "device") -> str:
        return f"{self.origin}/push/{name}"

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def check_vapid_header(header: str, audience: str, public_key: str, subject: str = SUBJECT) -> dict:
    """Proves the Authorization header is a genuine VAPID signature by OUR key: returns the signed claims."""
    match = re.fullmatch(r"vapid t=([\w-]+\.[\w-]+\.[\w-]+),\s*k=([\w-]+)", header.strip())
    assert match, header
    token, key = match.groups()
    assert key == public_key
    head, claims_part, signature = token.split(".")
    assert json.loads(unb64(head)) == {"typ": "JWT", "alg": "ES256"}
    claims = json.loads(unb64(claims_part))
    assert claims["aud"] == audience and claims["sub"] == subject
    assert 0 < claims["exp"] - time.time() <= 24 * 3600  # a push service refuses anything longer than a day
    raw = unb64(signature)
    assert len(raw) == 64
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(public_key))
    public.verify(der, f"{head}.{claims_part}".encode(), ec.ECDSA(hashes.SHA256()))  # raises if it is not our signature
    return claims
