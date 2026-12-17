"""Password hashing and session tokens. No database access here."""
import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

MIN_PASSWORD_LENGTH = 10  # applies whenever a password is created

_hasher = PasswordHasher()  # argon2id with sensible defaults
# Verifying against this when a user does not exist keeps response time similar, so an attacker
# cannot find out which phone numbers have accounts by timing the login.
_DUMMY_HASH = _hasher.hash("not-a-real-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):  # VerifyMismatchError is a VerificationError
        return False


def burn_time(password: str) -> None:
    """Do the same work as a real password check, for users that don't exist or can't log in."""
    verify_password(_DUMMY_HASH, password)


def new_session_token() -> str:
    """256 bits from the operating system's secure random source. This goes to the browser."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """What we store. A fast hash is fine here (unlike passwords) because the token is already
    256 bits of randomness, so there is nothing to brute-force."""
    return hashlib.sha256(token.encode()).hexdigest()
