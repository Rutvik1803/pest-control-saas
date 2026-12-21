"""When reminders exist, what they say, and how to open them in WhatsApp. No web routes here.

Reminders are created at the moment something happens, in the SAME transaction as that change, so a
reminder can never exist for a change that didn't save, and a change can never forget its reminder:

  * a job becomes scheduled        -> a day-before CONFIRMATION, due the day before the visit
  * a job is rescheduled           -> the confirmation moves to the new date (and is pending again)
  * a job is cancelled             -> its pending reminders are skipped
  * a job is completed             -> its pending confirmation is skipped, and a WARRANTY reminder is
                                      made, due `lead` days before the earliest warranty ends
  * a customer opts out            -> all their pending reminders are skipped, and none are made

There is no scheduler to run: a reminder simply shows up in "Today's reminders" once its date arrives.

Sending is click-to-send: the app builds a wa.me link with the message already typed, and a PERSON taps
Send in WhatsApp. The app never sends anything by itself.
"""
import re
from datetime import date, timedelta
from urllib.parse import quote

from sqlalchemy import Connection, text

from app.timeutil import today_local

DEFAULT_LEAD_DAYS = 30
DEFAULT_COUNTRY_CODE = "91"  # India

DEFAULT_CONFIRMATION = (
    "Hello {customer_name}, this is {business_name}. Our technician will visit you on {date} for {service}. "
    "Please reply YES to confirm. Reply STOP if you do not want these messages."
)
DEFAULT_WARRANTY = (
    "Hello {customer_name}, this is {business_name}. Your warranty for {service} ends on {expires_on}. "
    "We can treat your home again to keep the pests away. Reply to book a visit. "
    "Reply STOP if you do not want these messages."
)

DEFAULT_FOLLOWUP = (
    "Hello {customer_name}, this is {business_name}. We visited you on {date} for {service}. Is everything fine? "
    "If you see any pests again, please tell us and we will come back. Reply STOP if you do not want these messages."
)
DEFAULT_PAYMENT = (
    "Hello {customer_name}, this is {business_name}. A gentle reminder that invoice {invoice_number} for {amount} "
    "is still unpaid. Thank you! Reply STOP if you do not want these messages."
)
# Both extras are OFF until the owner turns them on (0 days = off), so nobody gets messages they did not ask for.
DEFAULT_FOLLOWUP_DAYS = 0
DEFAULT_PAYMENT_DAYS = 0

PLACEHOLDERS = ("customer_name", "business_name", "date", "service", "expires_on", "amount", "invoice_number")
_PLACEHOLDER = re.compile(r"\{([A-Za-z_]+)\}")


def unknown_placeholders(template: str) -> set[str]:
    """Anything in {braces} that is not one of the blanks we fill in."""
    return {name for name in _PLACEHOLDER.findall(template) if name not in PLACEHOLDERS}


def render(template: str, values: dict[str, str]) -> str:
    """Fill the blanks in ONE pass. A customer named "{date}" stays "{date}": values are never re-read
    for blanks, and the template is never run as code (no str.format, no attribute access)."""
    return _PLACEHOLDER.sub(lambda match: values.get(match.group(1), match.group(0)), template)


def pretty_date(day: date | None) -> str:
    return day.strftime("%d %b %Y") if day else ""


def list_services(names: list[str]) -> str:
    """'Drilling', 'Drilling and Gel', 'Drilling, Gel and Termite', 'Drilling, Gel, Termite and 2 more'."""
    if not names:
        return "pest control"
    if len(names) == 1:
        return names[0]
    if len(names) <= 3:
        return ", ".join(names[:-1]) + " and " + names[-1]
    return ", ".join(names[:3]) + f" and {len(names) - 3} more"


def whatsapp_number(phone: str, country_code: str) -> str | None:
    """The number in the form wa.me wants: country code first, digits only, no +, no leading zeros.
    Returns None if it can't be made into a dialable number (the app then says why)."""
    digits = re.sub(r"\D", "", phone or "")
    if phone and phone.startswith("+"):
        number = digits
    else:
        digits = digits.lstrip("0")  # a leading 0 is a local dialling prefix, not part of the number
        if len(digits) == 10:
            number = country_code + digits
        elif 11 <= len(digits) <= 15:
            number = digits  # already includes a country code
        else:
            return None
    return number if 8 <= len(number) <= 15 else None


def whatsapp_link(number: str | None, message: str) -> str | None:
    """https://wa.me/<number>?text=<message>. The message is fully URL-encoded, so nothing in a customer's
    name can add or change a parameter."""
    return f"https://wa.me/{number}?text={quote(message, safe='')}" if number else None


# --- settings --------------------------------------------------------------------------------------------------

def load_settings(conn: Connection, business_id: int) -> dict:
    row = conn.execute(text("SELECT name, settings FROM businesses WHERE id = :b"), {"b": business_id}).mappings().one()
    stored = row["settings"] or {}
    return {
        "business_name": row["name"],
        "confirmation_text": stored.get("reminder_confirmation_text") or DEFAULT_CONFIRMATION,
        "warranty_text": stored.get("reminder_warranty_text") or DEFAULT_WARRANTY,
        "lead_days": int(stored.get("reminder_lead_days") or DEFAULT_LEAD_DAYS),
        "followup_text": stored.get("reminder_followup_text") or DEFAULT_FOLLOWUP,
        "payment_text": stored.get("reminder_payment_text") or DEFAULT_PAYMENT,
        "followup_days": int(stored.get("reminder_followup_days", DEFAULT_FOLLOWUP_DAYS)),   # 0 is a real value: off
        "payment_days": int(stored.get("reminder_payment_days", DEFAULT_PAYMENT_DAYS)),
        "country_code": stored.get("reminder_country_code") or DEFAULT_COUNTRY_CODE,
    }


# --- creating, moving, and skipping reminders ------------------------------------------------------------------

def _job_customer(conn: Connection, business_id: int, job_id: int):
    return conn.execute(
        text("SELECT j.customer_id, c.whatsapp_opt_out FROM jobs j "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE j.id = :job AND j.business_id = :b"),
        {"job": job_id, "b": business_id},
    ).mappings().first()


def skip_pending(conn: Connection, business_id: int, job_id: int, kinds: list[str], by_user_id: int) -> None:
    """Skip a job's pending reminders of these kinds (already-sent ones are history and stay as they are)."""
    conn.execute(
        text("UPDATE reminders SET status = 'skipped', handled_by = :me "
             "WHERE business_id = :b AND job_id = :job AND status = 'pending' AND kind = ANY(:kinds)"),
        {"me": by_user_id, "b": business_id, "job": job_id, "kinds": kinds},
    )


def skip_pending_for_customer(conn: Connection, business_id: int, customer_id: int, by_user_id: int) -> None:
    """The customer opted out: nothing pending may ever be sent to them."""
    conn.execute(
        text("UPDATE reminders SET status = 'skipped', handled_by = :me "
             "WHERE business_id = :b AND customer_id = :c AND status = 'pending'"),
        {"me": by_user_id, "b": business_id, "c": customer_id},
    )


def sync_confirmation(conn: Connection, business_id: int, job_id: int, scheduled_date: date,
                      by_user_id: int, date_changed: bool) -> None:
    """Make the job's day-before confirmation match its date.

    date_changed=True means the visit moved: the customer must be told the NEW date, so even a confirmation
    that was already sent becomes pending again. A visit today or in the past gets no confirmation (the day
    before is gone), and a customer who opted out gets none."""
    job = _job_customer(conn, business_id, job_id)
    if job is None:
        return
    if scheduled_date <= today_local() or job["whatsapp_opt_out"]:
        skip_pending(conn, business_id, job_id, ["job_confirmation"], by_user_id)
        return
    conn.execute(
        text("INSERT INTO reminders (business_id, customer_id, job_id, kind, due_on) "
             "VALUES (:b, :c, :job, 'job_confirmation', :due) "
             "ON CONFLICT (business_id, job_id, kind) WHERE job_id IS NOT NULL DO UPDATE "
             "SET due_on = EXCLUDED.due_on, status = 'pending', sent_at = NULL, handled_by = NULL "
             "WHERE :reset OR reminders.status = 'pending'"),
        {"b": business_id, "c": job["customer_id"], "job": job_id, "due": scheduled_date - timedelta(days=1),
         "reset": date_changed},
    )


def create_warranty_reminder(conn: Connection, business_id: int, job_id: int) -> None:
    """After a job is completed: remind the customer shortly before the earliest warranty on it ends."""
    job = _job_customer(conn, business_id, job_id)
    ends = conn.execute(
        text("SELECT min(warranty_ends_on) FROM job_items WHERE job_id = :job AND business_id = :b"),
        {"job": job_id, "b": business_id},
    ).scalar_one()
    if job is None or ends is None or job["whatsapp_opt_out"]:
        return
    lead = load_settings(conn, business_id)["lead_days"]
    due = max(today_local(), ends - timedelta(days=lead))  # never in the past: a short warranty is due now
    conn.execute(
        text("INSERT INTO reminders (business_id, customer_id, job_id, kind, due_on) "
             "VALUES (:b, :c, :job, 'warranty_expiry', :due) "
             "ON CONFLICT (business_id, job_id, kind) WHERE job_id IS NOT NULL DO NOTHING"),
        {"b": business_id, "c": job["customer_id"], "job": job_id, "due": due},
    )


def create_followup_reminder(conn: Connection, business_id: int, job_id: int) -> None:
    """After a job is completed: ask the customer, some days later, whether everything is fine (if the owner turned this on)."""
    days = load_settings(conn, business_id)["followup_days"]
    job = _job_customer(conn, business_id, job_id)
    if days <= 0 or job is None or job["whatsapp_opt_out"]:
        return
    conn.execute(
        text("INSERT INTO reminders (business_id, customer_id, job_id, kind, due_on) VALUES (:b, :c, :job, 'followup', :due) "
             "ON CONFLICT (business_id, job_id, kind) WHERE job_id IS NOT NULL DO NOTHING"),
        {"b": business_id, "c": job["customer_id"], "job": job_id, "due": today_local() + timedelta(days=days)},
    )


def create_payment_reminder(conn: Connection, business_id: int, job_id: int, reset: bool) -> None:
    """A gentle reminder for an unpaid bill, some days after it was made (if the owner turned this on).
    reset=True is for a payment that was undone: the reminder is made pending again."""
    days = load_settings(conn, business_id)["payment_days"]
    job = _job_customer(conn, business_id, job_id)
    invoice = conn.execute(text("SELECT status, amount FROM invoices WHERE job_id = :job AND business_id = :b"),
                           {"job": job_id, "b": business_id}).mappings().first()
    if days <= 0 or job is None or job["whatsapp_opt_out"] or invoice is None or invoice["status"] != "unpaid" or invoice["amount"] <= 0:
        return
    conn.execute(
        text("INSERT INTO reminders (business_id, customer_id, job_id, kind, due_on) VALUES (:b, :c, :job, 'payment_due', :due) "
             "ON CONFLICT (business_id, job_id, kind) WHERE job_id IS NOT NULL DO UPDATE "
             "SET due_on = EXCLUDED.due_on, status = 'pending', sent_at = NULL, handled_by = NULL WHERE :reset"),
        {"b": business_id, "c": job["customer_id"], "job": job_id, "due": today_local() + timedelta(days=days), "reset": reset},
    )
