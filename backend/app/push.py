"""Push notifications to a phone: "a job was assigned to you".

How it fits together
* A device (phone or browser) subscribes once, after the person taps "Turn on notifications". The browser gives us a push address
  (the endpoint) and two keys; we store them against that person (table push_subscriptions, private to the business).
* When something happens (today: a job is assigned to a technician) the endpoint code puts a message in the OUTBOX. The outbox is
  sent only after the database has COMMITTED, so a technician is never told about a job that is not saved. A failed push can
  never fail the request: it is best effort, and the job is in the app either way.
* The message is encrypted for that one device (the standard "web push", done by the pywebpush library) and signed with our VAPID
  key. Nothing about a customer is ever in it: a lock screen can be read by anyone holding the phone.

Safety
* The endpoint is an address the SERVER will call, so it must be https and belong to a known push service (Google, Apple,
  Mozilla, Microsoft). Otherwise a user could make the server call any address it can reach.
* A device that the push service says is gone (404 or 410) is forgotten at once.
* If the VAPID settings are not set the whole feature is off and nothing else changes.
"""
import base64
import json
import logging
from concurrent.futures import ThreadPoolExecutor, wait
from functools import lru_cache
from typing import Iterator
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.auth import (
    NOT_LOGGED_IN,
    CurrentUser,
    ErrorOut,
    MessageOut,
    TenantDb,
    _set_business,
    audit,
    client_ip,
    current_user,
    require_same_origin,
)
from app.config import settings
from app.db import get_engine

log = logging.getLogger("app.push")

router = APIRouter(prefix="/push", tags=["push notifications"], dependencies=[Depends(require_same_origin)])

# The push services browsers use. Anything else is refused, both when a device subscribes and again when we send.
ALLOWED_HOSTS = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
ALLOWED_HOST_SUFFIXES = (".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")

MAX_DEVICES_PER_PERSON = 5
PUSH_TIMEOUT_SECONDS = 2        # one request to a push service
PUSH_BUDGET_SECONDS = 3         # all devices of one person together; the page waiting on a save must not wait longer
MESSAGE_LIFETIME_SECONDS = 3600  # a phone that is off for more than an hour is not told about an old job

# What a lock screen may show. No customer name, phone or address, ever.
JOB_ASSIGNED = {"kind": "job_assigned", "title": "New job assigned", "body": "Open the app to see your visits.", "url": "/today"}
TEST_MESSAGE = {"kind": "test", "title": "Notifications are on", "body": "This is a test from Pest Control.", "url": "/"}


# --- what a device sends -----------------------------------------------------------------------------------------------------

def _b64_length(value: str) -> int | None:
    try:
        return len(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
    except Exception:
        return None


def endpoint_problem(endpoint: str) -> str | None:
    """Why this push address is not acceptable, or None. The server calls this address, so it is checked strictly."""
    try:
        parts = urlsplit(endpoint)
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return "That push address is not valid."
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443) or not host:
        return "That push address is not valid."
    if host in ALLOWED_HOSTS or host.endswith(ALLOWED_HOST_SUFFIXES):
        return None
    return "That is not the address of a known push service."


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200, description="The device's public key (base64url).")
    auth: str = Field(min_length=10, max_length=100, description="The device's shared secret (base64url).")


class SubscribeIn(BaseModel):
    endpoint: str = Field(min_length=20, max_length=2048, description="The push address the browser gave this device.")
    keys: PushKeys


class UnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=20, max_length=2048)


class PushConfigOut(BaseModel):
    enabled: bool = Field(description="False when the server has no push keys set; then the screen says so.")
    public_key: str | None = Field(description="What the browser needs to subscribe. Not a secret.")


class TestOut(BaseModel):
    sent: int = Field(description="How many of your devices were reached.")


NOT_SET_UP = {409: {"model": ErrorOut, "description": "The server has no push keys set, or you have no device subscribed."}}


# --- the VAPID key and one delivery -------------------------------------------------------------------------------------------

@lru_cache
def _vapid():
    from py_vapid import Vapid02

    from app.vapid import private_key_object
    from cryptography.hazmat.primitives import serialization

    der = private_key_object(settings.vapid_private_key.get_secret_value()).private_bytes(
        serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    return Vapid02.from_string(base64.urlsafe_b64encode(der).decode())


def deliver(subscription: dict, payload: str) -> int:
    """Send one message to one device and say what the push service answered (0 = no answer). Replaced in most tests."""
    from pywebpush import WebPushException, webpush

    try:
        response = webpush(
            subscription_info={"endpoint": subscription["endpoint"], "keys": {"p256dh": subscription["p256dh"], "auth": subscription["auth"]}},
            data=payload, vapid_private_key=_vapid(), vapid_claims={"sub": settings.vapid_subject},
            ttl=MESSAGE_LIFETIME_SECONDS, timeout=PUSH_TIMEOUT_SECONDS, headers={"Urgency": "high"},
        )
        return response.status_code
    except WebPushException as problem:
        return problem.response.status_code if problem.response is not None else 0
    except Exception:  # a network problem, a timeout: not the device's fault, so it is kept
        return 0


def _subscriptions_of(business_id: int, user_id: int) -> list[dict]:
    with get_engine().begin() as conn:
        _set_business(conn, business_id)
        rows = conn.execute(
            text("SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s "
                 "JOIN users u ON u.id = s.user_id AND u.business_id = s.business_id "
                 "WHERE s.business_id = :b AND s.user_id = :u AND u.is_active ORDER BY s.id"),
            {"b": business_id, "u": user_id},
        ).mappings().all()
    return [dict(r) for r in rows]


def _forget(business_id: int, ids: list[int]) -> None:
    if not ids:
        return
    with get_engine().begin() as conn:
        _set_business(conn, business_id)
        conn.execute(text("DELETE FROM push_subscriptions WHERE business_id = :b AND id = ANY(:ids)"), {"b": business_id, "ids": ids})


def send_to_user(business_id: int, user_id: int, message: dict) -> int:
    """Send to every device of one person; return how many were reached. Never raises for a delivery problem."""
    devices = _subscriptions_of(business_id, user_id)
    if not devices:
        return 0
    payload = json.dumps(message, separators=(",", ":"))
    gone: list[int] = []
    reached = 0
    sendable = []
    for device in devices:
        if endpoint_problem(device["endpoint"]):  # a stored address that no longer passes the check is dropped, never called
            gone.append(device["id"])
        else:
            sendable.append(device)
    pool = ThreadPoolExecutor(max_workers=max(1, min(MAX_DEVICES_PER_PERSON, len(sendable))))
    try:
        futures = {pool.submit(deliver, device, payload): device for device in sendable}
        done, not_done = wait(futures, timeout=PUSH_BUDGET_SECONDS)  # a slow push service must not hold up the save
        for future in done:
            try:
                status = future.result()
            except Exception:  # one device failing in an unexpected way must not stop the others being counted and tidied
                status = 0
            if 200 <= status < 300:
                reached += 1
            elif status in (404, 410):
                gone.append(futures[future]["id"])
            elif status in (400, 401, 403):
                log.warning("a push service refused our message (HTTP %s): check the VAPID settings", status)
        if not_done:
            log.warning("%s push delivery(ies) were still waiting after %s s", len(not_done), PUSH_BUDGET_SECONDS)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    _forget(business_id, gone)
    return reached


# --- the outbox: send only after the save has committed ---------------------------------------------------------------------

class Outbox:
    def __init__(self):
        self._items: list[tuple[int, int, dict]] = []

    def job_assigned(self, business_id: int, technician_id: int) -> None:
        self._items.append((business_id, technician_id, JOB_ASSIGNED))

    def flush(self) -> None:
        if not settings.push_enabled:
            return
        for business_id, user_id, message in self._items:
            try:
                send_to_user(business_id, user_id, message)
            except Exception:  # best effort: the job is saved and visible in the app whatever happens here
                log.warning("a push notification could not be sent", exc_info=False)


def _outbox() -> Iterator[Outbox]:
    box = Outbox()
    yield box          # the endpoint runs here. If it raises, the generator is not resumed normally and nothing is sent.
    box.flush()


# Use in an endpoint BEFORE `conn: Connection = TenantDb` in the parameter list. FastAPI closes dependencies in the reverse
# order it opened them, so this one closes AFTER the transaction has committed. tests/test_push_jobs.py proves the order.
Outgoing = Depends(_outbox, scope="function")


# --- the endpoints ---------------------------------------------------------------------------------------------------------

@router.get("/config", response_model=PushConfigOut, summary="Can this server send notifications, and the key a device needs",
            description="Any signed-in person. The public key is not a secret; it is what the browser needs to subscribe.",
            responses={**NOT_LOGGED_IN})
def push_config(me: CurrentUser = Depends(current_user)):
    return {"enabled": settings.push_enabled, "public_key": settings.vapid_public_key if settings.push_enabled else None}


@router.post("/subscriptions", status_code=201, response_model=MessageOut, summary="Turn notifications on for this device",
             description=("Any signed-in person. Stores this device's push address for you. If the same device was used by someone else "
                          f"of the same business it moves to you. You keep at most {MAX_DEVICES_PER_PERSON} devices (the oldest is dropped)."),
             responses={**NOT_LOGGED_IN, **NOT_SET_UP, 422: {"model": ErrorOut, "description": "Not an address of a known push service."}})
def subscribe(body: SubscribeIn, request: Request, me: CurrentUser = Depends(current_user), conn: Connection = TenantDb):
    if not settings.push_enabled:
        raise HTTPException(status_code=409, detail="Notifications are not set up on the server yet.")
    problem = endpoint_problem(body.endpoint)
    if problem is None and (_b64_length(body.keys.p256dh) != 65 or _b64_length(body.keys.auth) != 16):
        problem = "That device's keys are not valid."
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    conn.execute(
        text("INSERT INTO push_subscriptions (business_id, user_id, endpoint, p256dh, auth) VALUES (:b, :u, :e, :p, :a) "
             "ON CONFLICT (business_id, endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, "
             "auth = EXCLUDED.auth, created_at = now()"),
        {"b": me.business_id, "u": me.id, "e": body.endpoint, "p": body.keys.p256dh, "a": body.keys.auth},
    )
    conn.execute(
        text("DELETE FROM push_subscriptions WHERE business_id = :b AND user_id = :u AND id NOT IN "
             "(SELECT id FROM push_subscriptions WHERE business_id = :b AND user_id = :u ORDER BY created_at DESC, id DESC LIMIT :n)"),
        {"b": me.business_id, "u": me.id, "n": MAX_DEVICES_PER_PERSON},
    )
    audit(conn, me.business_id, me.id, "push_enabled", client_ip(request))
    return {"status": "subscribed"}


@router.post("/unsubscribe", status_code=204, summary="Turn notifications off for this device",
             description="Any signed-in person, for their own device only. Turning off a device that is not yours, or not known, answers the same way.",
             responses={**NOT_LOGGED_IN})
def unsubscribe(body: UnsubscribeIn, request: Request, me: CurrentUser = Depends(current_user), conn: Connection = TenantDb):
    deleted = conn.execute(
        text("DELETE FROM push_subscriptions WHERE business_id = :b AND user_id = :u AND endpoint = :e RETURNING id"),
        {"b": me.business_id, "u": me.id, "e": body.endpoint},
    ).first()
    if deleted:
        audit(conn, me.business_id, me.id, "push_disabled", client_ip(request))
    return Response(status_code=204)


@router.post("/test", response_model=TestOut, summary="Send a test notification to my own devices",
             description="Any signed-in person. Sends only to the devices you turned on, so you can see that it works.",
             responses={**NOT_LOGGED_IN, **NOT_SET_UP})
def send_test(me: CurrentUser = Depends(current_user), conn: Connection = TenantDb):
    if not settings.push_enabled:
        raise HTTPException(status_code=409, detail="Notifications are not set up on the server yet.")
    mine = conn.execute(text("SELECT count(*) FROM push_subscriptions WHERE business_id = :b AND user_id = :u"),
                        {"b": me.business_id, "u": me.id}).scalar_one()
    if mine == 0:
        raise HTTPException(status_code=409, detail="Turn notifications on for this device first.")
    return {"sent": send_to_user(me.business_id, me.id, TEST_MESSAGE)}
