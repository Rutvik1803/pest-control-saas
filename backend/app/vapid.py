"""The VAPID key pair that proves to a push service that a message really comes from this server.

Kept apart from app/push.py so the settings can check the pair at start-up without importing the sending code.
A key is written as base64url text so it fits in an environment variable: the private key as PKCS8 DER, the public key as
the 65-byte uncompressed point the browser needs ("applicationServerKey").
"""
import base64
import re

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def new_key_pair() -> tuple[str, str]:
    """(public key, private key), both as text. Run once with scripts/make_vapid_keys.py, never in the app."""
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    return public_key_of(_b64(private)), _b64(private)


def private_key_object(private: str) -> ec.EllipticCurvePrivateKey:
    key = serialization.load_der_private_key(_unb64(private), password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise ValueError("The VAPID private key must be a P-256 key.")
    return key


def public_key_of(private: str) -> str:
    key = private_key_object(private)
    point = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64(point)


# What the signing library accepts as "who is sending" (its own check, copied so the settings can refuse a bad value at start-up
# instead of every message failing later): a mail address, or a bare https:// host name with no path and no port.
_SUBJECT = re.compile(r"^(mailto:[^@\s]+@[\w-]+(\.[\w-]+)+|https://(localhost|[\w-]+\.[\w.-]+))$", re.IGNORECASE)


def subject_is_valid(subject: str) -> bool:
    return bool(_SUBJECT.match(subject))
