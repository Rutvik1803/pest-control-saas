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


# Passwords that are far too easy to guess. A short list on purpose: the real protection is the length rule,
# the lockout, and the rate limit. This stops the most obvious choices.
COMMON_PASSWORDS = {
    "password12", "password123", "password1234", "passw0rd123", "1234567890", "12345678901", "0123456789",
    "qwertyuiop", "qwerty12345", "asdfghjkl1", "iloveyou123", "welcome123", "admin12345", "letmein1234",
    "abcdefghij", "abcd123456", "changeme123", "pestcontrol", "pestcontrol1", "pestcontrol123",
}


def password_problem(new_password: str, *, phone: str | None = None, current_password: str | None = None) -> str | None:
    """Why this password is not acceptable, or None if it is fine. Length is checked by the request model."""
    lowered = new_password.lower()
    if current_password is not None and new_password == current_password:
        return "The new password must be different from the current one."
    if len(set(new_password)) < 4:
        return "That password is too simple. Mix more different characters."
    if lowered in COMMON_PASSWORDS:
        return "That password is too common. Choose something harder to guess."
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if len(digits) >= 7 and digits in "".join(ch for ch in new_password if ch.isdigit()):
        return "The password must not contain your phone number."
    return None
