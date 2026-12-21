"""Today's WhatsApp reminders: see what is due, open each in WhatsApp with the message typed, mark it sent or skipped.

Nothing is sent by the app. For each reminder it builds a wa.me link with the message already typed, and a
PERSON taps Send in WhatsApp. Then they mark the reminder sent here. See app/reminder_rules.py for when
reminders are created. Owner and office staff only: technicians do not contact customers.
"""
import json
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import Connection, text

from app.auth import (
    NOT_LOGGED_IN,
    CurrentUser,
    ErrorOut,
    TenantDb,
    audit,
    client_ip,
    require_role,
    require_same_origin,
)
from app.reminder_rules import (
    skip_pending_for_customer,
    DEFAULT_CONFIRMATION,
    DEFAULT_COUNTRY_CODE,
    DEFAULT_FOLLOWUP,
    DEFAULT_FOLLOWUP_DAYS,
    DEFAULT_LEAD_DAYS,
    DEFAULT_PAYMENT,
    DEFAULT_PAYMENT_DAYS,
    DEFAULT_WARRANTY,
    PLACEHOLDERS,
    list_services,
    load_settings,
    pretty_date,
    render,
    unknown_placeholders,
    whatsapp_link,
    whatsapp_number,
)
from app.invoices import inr
from app.timeutil import today_local
from app.validation import SafeText

router = APIRouter(prefix="/reminders", tags=["whatsapp reminders"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")
office = require_role("owner", "staff")

ReminderId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Reminder id")]
Kind = Literal["job_confirmation", "warranty_expiry", "followup", "payment_due"]
Status = Literal["pending", "sent", "skipped"]

OFFICE = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff handle reminders."}}
OWNER = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner can change reminder settings."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such reminder in your business."}}
CONFLICT = {409: {"model": ErrorOut, "description": "The reminder is not in a state that allows this."}}


class CustomerOnReminder(BaseModel):
    id: int
    name: str
    phone: str
    whatsapp_opt_out: bool = Field(description="true = this customer said STOP and gets no more reminders.")


class ReminderOut(BaseModel):
    id: int
    kind: Kind
    status: Status
    due_on: date = Field(description="From this day it shows in 'due'.")
    sent_at: datetime | None
    job_id: int | None
    scheduled_date: date | None
    customer: CustomerOnReminder
    message: str = Field(description="The text, with this customer's details filled in. The person can still edit it in WhatsApp.")
    whatsapp_link: str | None = Field(description="Open this to get WhatsApp with the message typed. Nothing is sent until a person taps Send.")
    link_problem: str | None = Field(description="Why there is no link, for example a phone number that is too short.")


class ReminderSettingsOut(BaseModel):
    confirmation_text: str
    warranty_text: str
    warranty_lead_days: int
    followup_text: str
    followup_days: int = Field(description="Days after a completed job to ask if everything is fine. 0 = off (the default).")
    payment_text: str
    payment_days: int = Field(description="Days after a bill is made to remind about it if still unpaid. 0 = off (the default).")
    country_code: str
    placeholders: list[str] = Field(description="The blanks you may use in the texts, written like {customer_name}.")
    confirmation_preview: str = Field(description="The confirmation text with example details, so you can see how it reads.")
    warranty_preview: str
    followup_preview: str
    payment_preview: str


class ReminderSettingsUpdate(BaseModel):
    """Send only what changes. Send null to go back to the built-in wording or value."""

    confirmation_text: SafeText | None = Field(default=None, max_length=600, description="Use blanks such as {customer_name}, {date}, {service}.")
    warranty_text: SafeText | None = Field(default=None, max_length=600)
    warranty_lead_days: int | None = Field(default=None, ge=1, le=365, description="How many days before a warranty ends to remind the customer.")
    followup_text: SafeText | None = Field(default=None, max_length=600)
    followup_days: int | None = Field(default=None, ge=0, le=365, description="Days after a job to ask if everything is fine. 0 turns it off.")
    payment_text: SafeText | None = Field(default=None, max_length=600, description="You can use {amount} and {invoice_number} here.")
    payment_days: int | None = Field(default=None, ge=0, le=365, description="Days after a bill to remind about it if unpaid. 0 turns it off.")
    country_code: str | None = Field(default=None, pattern=r"^[0-9]{1,3}$", examples=["91"], description="Added to 10-digit numbers. India is 91.")

    @field_validator("confirmation_text", "warranty_text", "followup_text", "payment_text", mode="after")
    @classmethod
    def only_known_blanks(cls, value):
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("The text cannot be blank. Send null to use the built-in wording.")
        unknown = unknown_placeholders(value)
        if unknown:
            raise ValueError(f"Unknown blank(s): {', '.join('{' + n + '}' for n in sorted(unknown))}. "
                             f"Allowed: {', '.join('{' + p + '}' for p in PLACEHOLDERS)}.")
        return value

    @model_validator(mode="after")
    def something_to_change(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to update.")
        return self


# --- building a reminder for display ----------------------------------------------------------------------------------

def _present(conn: Connection, business_id: int, rows, settings: dict) -> list[dict]:
    out = []
    for row in rows:
        items = conn.execute(
            text("SELECT s.name, i.warranty_ends_on FROM job_items i "
                 "JOIN services s ON s.id = i.service_id AND s.business_id = i.business_id "
                 "WHERE i.business_id = :b AND i.job_id = :job ORDER BY i.id"),
            {"b": business_id, "job": row["job_id"]},
        ).mappings().all() if row["job_id"] else []
        if row["kind"] == "warranty_expiry":
            dated = [i for i in items if i["warranty_ends_on"]]
            earliest = min((i["warranty_ends_on"] for i in dated), default=None)
            names = [i["name"] for i in dated if i["warranty_ends_on"] == earliest]
            template = settings["warranty_text"]
        else:
            earliest = None
            names = [i["name"] for i in items]
            template = {"followup": settings["followup_text"], "payment_due": settings["payment_text"]}.get(row["kind"], settings["confirmation_text"])
        bill = conn.execute(
            text("SELECT invoice_number, amount FROM invoices WHERE business_id = :b AND job_id = :job"),
            {"b": business_id, "job": row["job_id"]},
        ).mappings().first() if row["kind"] == "payment_due" and row["job_id"] else None
        message = render(template, {
            "amount": inr(bill["amount"]) if bill else "", "invoice_number": bill["invoice_number"] if bill else "",
            "customer_name": row["c_name"], "business_name": settings["business_name"],
            "date": pretty_date(row["scheduled_date"]), "service": list_services(names),
            "expires_on": pretty_date(earliest),
        })
        number = whatsapp_number(row["c_phone"], settings["country_code"])
        out.append({
            "id": row["id"], "kind": row["kind"], "status": row["status"], "due_on": row["due_on"], "sent_at": row["sent_at"],
            "job_id": row["job_id"], "scheduled_date": row["scheduled_date"],
            "customer": {"id": row["c_id"], "name": row["c_name"], "phone": row["c_phone"], "whatsapp_opt_out": row["c_opt_out"]},
            "message": message, "whatsapp_link": whatsapp_link(number, message),
            "link_problem": None if number else "This phone number is too short or not valid for WhatsApp. Fix it on the customer.",
        })
    return out


def _fetch(conn: Connection, business_id: int, reminder_id: int) -> dict:
    rows = conn.execute(
        text("SELECT r.id, r.kind, r.status, r.due_on, r.sent_at, r.job_id, c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.whatsapp_opt_out AS c_opt_out, "
             "j.scheduled_date FROM reminders r "
             "JOIN customers c ON c.id = r.customer_id AND c.business_id = r.business_id "
             "LEFT JOIN jobs j ON j.id = r.job_id AND j.business_id = r.business_id "
             "WHERE r.business_id = :b AND r.id = :id"),
        {"b": business_id, "id": reminder_id},
    ).mappings().all()
    if not rows:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    return _present(conn, business_id, rows, load_settings(conn, business_id))[0]


# --- settings (declared before /{reminder_id} so "settings" is not read as an id) ------------------------------------------

def _settings_out(conn: Connection, business_id: int) -> dict:
    s = load_settings(conn, business_id)
    sample = {"customer_name": "Ramesh Shah", "business_name": s["business_name"], "service": "Cockroach treatment",
              "date": pretty_date(today_local() + timedelta(days=1)), "expires_on": pretty_date(today_local() + timedelta(days=30)),
              "amount": inr("3000"), "invoice_number": "INV-00012"}
    return {"confirmation_text": s["confirmation_text"], "warranty_text": s["warranty_text"], "warranty_lead_days": s["lead_days"],
            "followup_text": s["followup_text"], "followup_days": s["followup_days"], "payment_text": s["payment_text"], "payment_days": s["payment_days"],
            "country_code": s["country_code"], "placeholders": [f"{{{p}}}" for p in PLACEHOLDERS],
            "confirmation_preview": render(s["confirmation_text"], sample), "warranty_preview": render(s["warranty_text"], sample),
            "followup_preview": render(s["followup_text"], sample), "payment_preview": render(s["payment_text"], sample)}


@router.get(
    "/settings",
    response_model=ReminderSettingsOut,
    summary="Reminder wording and timing",
    description="Owner or staff. The two messages, how many days before a warranty ends to remind, and the country code. Previews show how each message reads.",
    responses={**OFFICE},
)
def get_settings(me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _settings_out(conn, me.business_id)


@router.patch(
    "/settings",
    response_model=ReminderSettingsOut,
    summary="Change reminder wording and timing",
    description=(
        "Owner only. Write the messages in any language (Gujarati, Hindi, English). Use blanks such as {customer_name}, "
        "{business_name}, {date}, {service}, {expires_on}. Send null to go back to the built-in wording. New wording "
        "applies to reminders shown from now on; the lead days apply to warranty reminders created from now on."
    ),
    responses={**OWNER},
)
def change_settings(body: ReminderSettingsUpdate, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    sent = body.model_fields_set
    keys = {"confirmation_text": "reminder_confirmation_text", "warranty_text": "reminder_warranty_text",
            "warranty_lead_days": "reminder_lead_days", "country_code": "reminder_country_code",
            "followup_text": "reminder_followup_text", "followup_days": "reminder_followup_days",
            "payment_text": "reminder_payment_text", "payment_days": "reminder_payment_days"}
    patch = {keys[f]: getattr(body, f) for f in sent if getattr(body, f) is not None}
    remove = [keys[f] for f in sent if getattr(body, f) is None]   # null = back to the built-in value
    conn.execute(
        text("UPDATE businesses SET settings = (settings - CAST(:remove AS text[])) || CAST(:patch AS jsonb) WHERE id = :b"),
        {"b": me.business_id, "remove": remove, "patch": json.dumps(patch)},
    )
    audit(conn, me.business_id, me.id, "reminder_settings_updated", client_ip(request), "business", me.business_id,
          {"fields": sorted(sent)})
    return _settings_out(conn, me.business_id)


# --- the list and the actions ----------------------------------------------------------------------------------------------

@router.get(
    "",
    response_model=list[ReminderOut],
    summary="Today's reminders",
    description=(
        "Owner or staff. By default, the reminders that are **due now and still pending**: the day-before confirmations "
        "for tomorrow's visits and the warranty reminders that have come up. Each one has the message and a link that opens "
        "WhatsApp with it typed. Use `when=upcoming` to see what is coming, or `status` to see what was already sent."
    ),
    responses={**OFFICE},
)
def list_reminders(
    status: Annotated[Status | Literal["all"], Query(description="pending (default), sent, skipped, or all")] = "pending",
    when: Annotated[Literal["due", "upcoming", "all"], Query(description="due (default): due today or earlier. upcoming: due later.")] = "due",
    kind: Annotated[Kind | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    rows = conn.execute(
        text("SELECT r.id, r.kind, r.status, r.due_on, r.sent_at, r.job_id, c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.whatsapp_opt_out AS c_opt_out, "
             "j.scheduled_date FROM reminders r "
             "JOIN customers c ON c.id = r.customer_id AND c.business_id = r.business_id "
             "LEFT JOIN jobs j ON j.id = r.job_id AND j.business_id = r.business_id "
             "WHERE r.business_id = :b "
             "AND (CAST(:status AS text) IS NULL OR r.status = :status) "
             "AND (CAST(:kind AS text) IS NULL OR r.kind = :kind) "
             "AND (:when = 'all' OR (:when = 'due' AND r.due_on <= :today) OR (:when = 'upcoming' AND r.due_on > :today)) "
             "ORDER BY r.due_on, r.id LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "status": None if status == "all" else status, "kind": kind, "when": when,
         "today": today_local(), "limit": limit, "offset": offset},
    ).mappings().all()
    return _present(conn, me.business_id, rows, load_settings(conn, me.business_id))


@router.get(
    "/{reminder_id}",
    response_model=ReminderOut,
    summary="One reminder",
    description="Owner or staff.",
    responses={**OFFICE, **NOT_FOUND},
)
def get_reminder(reminder_id: ReminderId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _fetch(conn, me.business_id, reminder_id)


def _transition(conn: Connection, me: CurrentUser, request: Request, reminder_id: int, *, sql: str, action: str, refusal: str) -> dict:
    done = conn.execute(text(sql), {"id": reminder_id, "b": me.business_id, "me": me.id}).first()
    if done is None:
        _fetch(conn, me.business_id, reminder_id)  # 404 if it doesn't exist
        raise HTTPException(status_code=409, detail=refusal)
    audit(conn, me.business_id, me.id, action, client_ip(request), "reminder", reminder_id)
    return _fetch(conn, me.business_id, reminder_id)


@router.post(
    "/{reminder_id}/sent",
    response_model=ReminderOut,
    summary="I sent it",
    description="Owner or staff. Marks a pending reminder as sent, after you tapped Send in WhatsApp. Pressing it twice is safe: the second press is refused.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def mark_sent(reminder_id: ReminderId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _transition(
        conn, me, request, reminder_id, action="reminder_sent", refusal="This reminder is not pending.",
        sql="UPDATE reminders SET status = 'sent', sent_at = now(), handled_by = :me "
            "WHERE id = :id AND business_id = :b AND status = 'pending' RETURNING id")


@router.post(
    "/{reminder_id}/skip",
    response_model=ReminderOut,
    summary="Skip this reminder",
    description="Owner or staff. For when you decide not to send it, for example the customer already confirmed by phone.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def skip(reminder_id: ReminderId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _transition(
        conn, me, request, reminder_id, action="reminder_skipped", refusal="This reminder is not pending.",
        sql="UPDATE reminders SET status = 'skipped', handled_by = :me "
            "WHERE id = :id AND business_id = :b AND status = 'pending' RETURNING id")


@router.post(
    "/{reminder_id}/opt-out",
    response_model=ReminderOut,
    summary="The customer said STOP",
    description=(
        "Owner or staff. Your friend reads a STOP in WhatsApp and taps this once. The customer is flagged, every pending "
        "reminder for them is skipped (this one included), and none are created for them again. **It sends nothing to the "
        "customer.** A reminder that was already sent stays as history. To undo it, set `whatsapp_opt_out` back to false on the customer."
    ),
    responses={**OFFICE, **NOT_FOUND},
)
def opt_out(reminder_id: ReminderId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    row = conn.execute(
        text("SELECT customer_id FROM reminders WHERE id = :id AND business_id = :b"),
        {"id": reminder_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    changed = conn.execute(
        text("UPDATE customers SET whatsapp_opt_out = true WHERE id = :c AND business_id = :b AND NOT whatsapp_opt_out RETURNING id"),
        {"c": row["customer_id"], "b": me.business_id},
    ).first()
    skip_pending_for_customer(conn, me.business_id, row["customer_id"], me.id)
    if changed:  # recorded once, even if the button is pressed again
        audit(conn, me.business_id, me.id, "customer_opted_out", client_ip(request), "customer", row["customer_id"])
    return _fetch(conn, me.business_id, reminder_id)


@router.post(
    "/{reminder_id}/reopen",
    response_model=ReminderOut,
    summary="Put a reminder back to pending",
    description="Owner or staff. For a reminder marked sent or skipped by mistake.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def reopen(reminder_id: ReminderId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _transition(
        conn, me, request, reminder_id, action="reminder_reopened", refusal="This reminder is already pending.",
        sql="UPDATE reminders SET status = 'pending', sent_at = NULL, handled_by = NULL "
            "WHERE id = :id AND business_id = :b AND status IN ('sent', 'skipped') RETURNING id")
