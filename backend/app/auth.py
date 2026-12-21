"""Login, logout, the current user, and the tenant-scoped database connection."""
import ipaddress
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import APIKeyCookie
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.config import settings
from app.db import get_engine
from app.security import burn_time, hash_token, new_session_token, verify_password
from app.validation import SafeText

IS_PRODUCTION = settings.environment == "production"
# "__Host-" is a browser rule: the cookie must be Secure, have no Domain, and Path=/. It stops
# another subdomain from planting or overwriting our cookie. It only works over HTTPS, so production only.
COOKIE_NAME = "__Host-session" if IS_PRODUCTION else "session"
LOGIN_ERROR = "Invalid phone or password."  # one message for every failure, on purpose

# Tells the Swagger page which endpoints need a login. auto_error=False because we raise our own 401.
session_cookie = APIKeyCookie(
    name=COOKIE_NAME,
    auto_error=False,
    description="Set automatically by POST /auth/login. In Swagger, just call login first.",
)


def require_same_origin(request: Request) -> None:
    """Basic CSRF defence on top of SameSite cookies: browsers always send Origin on cross-site
    POSTs, so a foreign Origin is refused. Requests with no Origin (curl, tests) are allowed."""
    origin = request.headers.get("origin")
    if origin is None:
        return
    allowed = set(settings.cors_origins)
    if not IS_PRODUCTION:
        # The Swagger page (/docs) is served from the API's own address, and browsers send that
        # address as Origin. Allowed in development only. Production has no /docs.
        allowed.add(f"{request.url.scheme}://{request.headers.get('host', '')}")
    if origin not in allowed:
        raise HTTPException(status_code=403, detail="Forbidden.")


router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(require_same_origin)])


class LoginIn(BaseModel):
    phone: SafeText = Field(min_length=5, max_length=20, examples=["9876543210"])
    password: str = Field(min_length=1, max_length=200, examples=["your-password"])


class UserOut(BaseModel):
    id: int
    name: str
    role: Literal["owner", "staff", "technician"]
    business_id: int


class MessageOut(BaseModel):
    status: str


class ErrorOut(BaseModel):
    detail: str


NOT_LOGGED_IN = {401: {"model": ErrorOut, "description": "Not logged in, or the session has ended."}}


@dataclass(frozen=True)
class CurrentUser:
    id: int
    business_id: int
    name: str
    role: str


def client_ip(request: Request) -> str | None:
    host = request.client.host if request.client else None
    try:
        return str(ipaddress.ip_address(host)) if host else None
    except ValueError:
        return None


def _set_business(conn: Connection, business_id: int) -> None:
    """Tell the database which business this transaction belongs to (row-level security reads it).
    is_local=true means it resets itself when the transaction ends."""
    conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(business_id)})


def audit(conn: Connection, business_id: int, user_id: int, action: str, ip: str | None,
          entity: str | None = None, entity_id: int | None = None, detail: dict | None = None) -> None:
    """Record who did what. `detail` is for small non-personal facts such as a price change
    ({"from": "2.50", "to": "3.00"}). Never pass passwords, tokens, or customer details."""
    _set_business(conn, business_id)
    conn.execute(
        text("INSERT INTO audit_log (business_id, user_id, action, entity, entity_id, detail, ip) "
             "VALUES (:b, :u, :a, :e, :eid, CAST(:detail AS jsonb), CAST(:ip AS inet))"),
        {"b": business_id, "u": user_id, "a": action, "e": entity, "eid": entity_id,
         "detail": json.dumps(detail or {}), "ip": ip},
    )


def record_failed_login(conn: Connection, user_id: int, business_id: int, now: datetime, ip: str | None, action: str) -> None:
    """Count a wrong password. One atomic statement, so parallel guesses cannot slip past the counter. When it
    reaches the limit the account locks, and the lock is recorded in the audit log so the owner can see it."""
    locked_until = conn.execute(
        text("""UPDATE users SET
                  locked_until = CASE WHEN failed_login_count + 1 >= :max THEN :until ELSE locked_until END,
                  failed_login_count = CASE WHEN failed_login_count + 1 >= :max THEN 0
                                            ELSE failed_login_count + 1 END
                WHERE id = :id RETURNING locked_until"""),
        {"max": settings.max_failed_logins, "until": now + timedelta(minutes=settings.lockout_minutes), "id": user_id},
    ).scalar_one()
    audit(conn, business_id, user_id, action, ip)
    if locked_until is not None and locked_until > now:
        audit(conn, business_id, user_id, "account_locked", ip)


def revoke_all_sessions(conn: Connection, user_id: int) -> None:
    """Log a user out of every device. Use after a password change or when an account is compromised."""
    conn.execute(text("DELETE FROM sessions WHERE user_id = :u"), {"u": user_id})


def _create_session(conn: Connection, user_id: int, now: datetime) -> str:
    token = new_session_token()
    conn.execute(
        text("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (:u, :h, :e)"),
        {"u": user_id, "h": hash_token(token), "e": now + timedelta(hours=settings.session_hours)},
    )
    # Housekeeping: drop this user's expired sessions so the table doesn't grow forever.
    conn.execute(text("DELETE FROM sessions WHERE user_id = :u AND expires_at <= :now"),
                 {"u": user_id, "now": now})
    return token


@router.post(
    "/login",
    response_model=UserOut,
    summary="Log in",
    description=(
        "Checks the phone number and password. On success the server sets the session cookie "
        "(`HttpOnly`, valid 12 hours) and returns the user.\n\n"
        "Every failure returns the same 401 message, so nobody can tell which phone numbers have "
        "accounts. After 5 wrong passwords in a row the account is locked for 15 minutes."
    ),
    responses={
        401: {"model": ErrorOut, "description": "Wrong phone or password, account locked, or account disabled."},
        403: {"model": ErrorOut, "description": "Request came from a website that is not allowed."},
    },
)
def login(body: LoginIn, request: Request, response: Response):
    now = datetime.now(timezone.utc)
    ip = client_ip(request)
    user = None
    token = None

    # Everything that must be saved (failure counters, audit rows, the new session) happens inside
    # this block and is committed when it ends. The 401 is raised AFTER the block: raising inside
    # would roll the failure counter back and an attacker would get unlimited guesses.
    with get_engine().begin() as conn:
        user = conn.execute(
            text("SELECT id, business_id, name, role, password_hash, is_active, locked_until "
                 "FROM users WHERE phone = :p"),
            {"p": body.phone.strip()},
        ).mappings().first()

        if user is None:
            burn_time(body.password)
        elif not user["is_active"] or (user["locked_until"] and user["locked_until"] > now):
            burn_time(body.password)  # locked or disabled: refuse without even checking the password
        elif verify_password(user["password_hash"], body.password):
            conn.execute(
                text("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = :id"),
                {"id": user["id"]},
            )
            audit(conn, user["business_id"], user["id"], "login_success", ip)
            token = _create_session(conn, user["id"], now)
        else:
            record_failed_login(conn, user["id"], user["business_id"], now, ip, "login_failed")

    if token is None:
        raise HTTPException(status_code=401, detail=LOGIN_ERROR)

    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.session_hours * 3600,
        httponly=True,  # JavaScript cannot read it, so an XSS bug cannot steal the session
        secure=IS_PRODUCTION,  # HTTPS only in production
        samesite="lax",
        path="/",
    )
    return {"id": user["id"], "name": user["name"], "role": user["role"], "business_id": user["business_id"]}


@router.post(
    "/logout",
    response_model=MessageOut,
    summary="Log out",
    description=(
        "Deletes the session on the server, so even a copied cookie stops working at once, and clears "
        "the cookie in the browser. Safe to call when already logged out."
    ),
    responses={403: {"model": ErrorOut, "description": "Request came from a website that is not allowed."}},
)
def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME)
    if token:
        with get_engine().begin() as conn:
            conn.execute(text("DELETE FROM sessions WHERE token_hash = :h"), {"h": hash_token(token)})
    response.delete_cookie(COOKIE_NAME, path="/", secure=IS_PRODUCTION, httponly=True, samesite="lax")
    return {"status": "logged out"}


def current_user(token: str | None = Depends(session_cookie)) -> CurrentUser:
    """Who is making this request? Looked up in the database every time, so logging out, deactivating
    a user, or revoking sessions takes effect immediately."""
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    with get_engine().connect() as conn:
        row = conn.execute(
            text("""SELECT u.id, u.business_id, u.name, u.role
                    FROM sessions s JOIN users u ON u.id = s.user_id
                    WHERE s.token_hash = :h AND s.expires_at > now() AND u.is_active"""),
            {"h": hash_token(token)},
        ).mappings().first()
    if row is None:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    return CurrentUser(id=row["id"], business_id=row["business_id"], name=row["name"], role=row["role"])


def require_role(*roles: str):
    """Use as Depends(require_role('owner', 'staff')). The server decides, never the frontend."""
    def checker(user: CurrentUser = Depends(current_user)) -> CurrentUser:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Forbidden.")
        return user
    return checker


def tenant_db(user: CurrentUser = Depends(current_user)):
    """THE database connection for all business data. It is scoped to the logged-in user's own
    business (taken from the database, never from the request), so row-level security hides
    every other business. Use this in every endpoint that touches business data."""
    with get_engine().begin() as conn:
        _set_business(conn, user.business_id)
        yield conn


# Use THIS in endpoints (`conn: Connection = TenantDb`), never the plain tenant_db function.
# scope="function" makes the transaction commit as soon as the endpoint returns, BEFORE the response
# is sent. Without it FastAPI sends the response first and commits afterwards, so a client can be told
# "saved" a moment before it is saved, or "saved" when the commit then fails.
# tests/test_commit_before_response.py guards this against a real server.
TenantDb = Depends(tenant_db, scope="function")


@router.get(
    "/me",
    response_model=UserOut,
    summary="Who am I?",
    description="Returns the logged-in user. Handy to check that your session is still valid.",
    responses=NOT_LOGGED_IN,
)
def me(user: CurrentUser = Depends(current_user)):
    return {"id": user.id, "name": user.name, "role": user.role, "business_id": user.business_id}
