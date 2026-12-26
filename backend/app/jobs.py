"""Jobs: a quote that became real work, scheduled for a technician on a date.

Two audiences, two sets of endpoints:
  * the office (owner and staff) creates, schedules, and watches jobs: /jobs
  * a technician sees ONLY their own jobs, with the customer's contact details and what to do, and no
    prices and no pay: /my/jobs

A job COPIES the rate, warranty, and the technician's pay at the moment it is made, so later price
changes never rewrite it. Completing a job starts the warranty clock for each service on it.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, model_validator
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
from app.money import money
from app.quotes import BigId, QuoteLineIn, price_lines
from app.reminder_rules import create_followup_reminder, create_warranty_reminder, skip_pending, sync_confirmation
from app.timeutil import today_local
from app.validation import SafeText
from app.push import Outbox, Outgoing

router = APIRouter(prefix="/jobs", tags=["jobs"], dependencies=[Depends(require_same_origin)])
my_router = APIRouter(prefix="/my/jobs", tags=["my jobs (technician)"], dependencies=[Depends(require_same_origin)])

office = require_role("owner", "staff")
technician_only = require_role("technician")

JobId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Job id")]
Status = Literal["quoted", "scheduled", "completed", "cancelled"]

OFFICE = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff can manage jobs."}}
TECH = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only technicians use this."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such job (or not yours)."}}
CONFLICT = {409: {"model": ErrorOut, "description": "The job is not in a state that allows this."}}


# --- what goes in --------------------------------------------------------------------------------------

class NewJobIn(BaseModel):
    customer_id: BigId = Field(examples=[1])
    lines: list[QuoteLineIn] = Field(min_length=1, max_length=20, description="The services and square feet, as in the calculator.")
    technician_id: BigId | None = Field(default=None, description="Who will do it. With a date, the job becomes 'scheduled'.")
    scheduled_date: date | None = Field(default=None, description="From today up to a year ahead.")
    notes: SafeText | None = Field(default=None, max_length=2000, description="Instructions for the job. The technician can read them.")


class JobChange(BaseModel):
    """Send only what changes. Use this to schedule, reschedule, or reassign."""

    technician_id: BigId | None = None
    scheduled_date: date | None = None
    notes: SafeText | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def valid_change(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to update.")
        for required in ("technician_id", "scheduled_date"):
            if required in self.model_fields_set and getattr(self, required) is None:
                raise ValueError(f"{required} cannot be cleared.")
        return self


class CompleteIn(BaseModel):
    notes: SafeText | None = Field(default=None, max_length=2000, description="What was done, and anything to follow up.")


# --- what comes out (office) ------------------------------------------------------------------------------

class CustomerBrief(BaseModel):
    id: int
    name: str
    phone: str
    area: str | None


class PersonBrief(BaseModel):
    id: int
    name: str


class JobItemOut(BaseModel):
    service_id: int
    service_name: str
    area_sqft: Decimal
    rate_per_sqft: Decimal
    amount: Decimal
    warranty_months: int
    warranty_ends_on: date | None = Field(description="Set when the job is completed.")


class JobSummary(BaseModel):
    id: int
    status: Status
    scheduled_date: date | None
    customer: CustomerBrief
    technician: PersonBrief | None
    total_amount: Decimal
    customer_confirmed: bool
    created_at: datetime


class JobOut(JobSummary):
    items: list[JobItemOut]
    technician_cut: Decimal | None = Field(description="Owner only. Staff always see null.")
    notes: str | None
    completion_notes: str | None
    completed_at: datetime | None


# --- what comes out (technician): no prices, no pay ----------------------------------------------------------

class MyCustomer(BaseModel):
    name: str
    phone: str
    address: str | None
    area: str | None


class MyItem(BaseModel):
    service_name: str
    area_sqft: Decimal
    warranty_months: int


class MyJob(BaseModel):
    id: int
    status: Status
    scheduled_date: date | None
    customer: MyCustomer
    items: list[MyItem]
    notes: str | None
    completion_notes: str | None
    completed_at: datetime | None


# --- helpers --------------------------------------------------------------------------------------------------

def check_schedulable(day: date | None) -> None:
    """A job is booked from today up to a year ahead. This catches typos like 2025 for 2026."""
    if day is None:
        return
    today = today_local()
    if day < today:
        raise HTTPException(status_code=422, detail="The date is in the past.")
    if day > today + timedelta(days=366):
        raise HTTPException(status_code=422, detail="The date is more than a year away.")


def _summary(row, role: str) -> dict:
    return {
        "id": row["id"], "status": row["status"], "scheduled_date": row["scheduled_date"],
        "customer": {"id": row["c_id"], "name": row["c_name"], "phone": row["c_phone"], "area": row["c_area"]},
        "technician": {"id": row["t_id"], "name": row["t_name"]} if row["t_id"] is not None else None,
        "total_amount": row["total_amount"], "customer_confirmed": row["customer_confirmed"],
        "created_at": row["created_at"],
        # Pay is the owner's business only.
        "technician_cut": row["technician_cut"] if role == "owner" else None,
        "notes": row["notes"], "completion_notes": row["completion_notes"], "completed_at": row["completed_at"],
    }


def items_for(conn: Connection, business_id: int, job_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        text("SELECT i.service_id, s.name AS service_name, i.area_sqft, i.rate_per_sqft, i.amount, "
             "i.warranty_months, i.warranty_ends_on "
             "FROM job_items i JOIN services s ON s.id = i.service_id AND s.business_id = i.business_id "
             "WHERE i.business_id = :b AND i.job_id = :id ORDER BY i.id"),
        {"b": business_id, "id": job_id},
    ).mappings().all()]


def load_job(conn: Connection, me: CurrentUser, job_id: int) -> dict:
    row = conn.execute(
        text("SELECT j.id, j.status, j.scheduled_date, j.total_amount, j.technician_cut, j.customer_confirmed, "
             "j.notes, j.completion_notes, j.completed_at, j.created_at, "
             "c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.area AS c_area, "
             "u.id AS t_id, u.name AS t_name "
             "FROM jobs j "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "LEFT JOIN users u ON u.id = j.technician_id AND u.business_id = j.business_id "
             "WHERE j.business_id = :b AND j.id = :id"),
        {"b": me.business_id, "id": job_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    job = _summary(row, me.role)
    job["items"] = items_for(conn, me.business_id, job_id)
    return job


def _active_technician(conn: Connection, business_id: int, technician_id: int):
    row = conn.execute(
        text("SELECT id, job_cut FROM users WHERE id = :id AND business_id = :b AND role = 'technician' AND is_active"),
        {"id": technician_id, "b": business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Technician not found.")
    return row


def _complete(conn: Connection, me: CurrentUser, request: Request, job_id: int, notes: str | None,
              only_technician: int | None) -> None:
    """Mark a job done. One atomic statement, so pressing the button twice completes it once."""
    today = today_local()
    done = conn.execute(
        text("UPDATE jobs SET status = 'completed', completed_at = now(), completion_notes = :notes "
             "WHERE id = :id AND business_id = :b AND status = 'scheduled' AND scheduled_date <= :today "
             "AND (CAST(:tech AS bigint) IS NULL OR technician_id = :tech) RETURNING id"),
        {"id": job_id, "b": me.business_id, "notes": notes, "today": today, "tech": only_technician},
    ).first()
    if done is None:
        current = conn.execute(
            text("SELECT status, scheduled_date, technician_id FROM jobs WHERE id = :id AND business_id = :b"),
            {"id": job_id, "b": me.business_id},
        ).mappings().first()
        # A technician asking about someone else's job gets the same answer as for a job that doesn't exist.
        if current is None or (only_technician is not None and current["technician_id"] != only_technician):
            raise HTTPException(status_code=404, detail="Job not found.")
        if current["status"] == "completed":
            raise HTTPException(status_code=409, detail="This job is already completed.")
        if current["status"] == "cancelled":
            raise HTTPException(status_code=409, detail="This job was cancelled.")
        if current["status"] == "quoted":
            raise HTTPException(status_code=409, detail="This job is not scheduled yet.")
        raise HTTPException(status_code=409, detail="This job is scheduled for a later date.")
    # The warranty starts today (in the business's time zone) and runs for each service's own months.
    conn.execute(
        text("UPDATE job_items SET warranty_ends_on = CASE WHEN warranty_months > 0 "
             "THEN CAST(CAST(:today AS date) + make_interval(months => warranty_months) AS date) ELSE NULL END "
             "WHERE job_id = :id AND business_id = :b"),
        {"today": today, "id": job_id, "b": me.business_id},
    )
    skip_pending(conn, me.business_id, job_id, ["job_confirmation"], me.id)  # the visit happened
    create_warranty_reminder(conn, me.business_id, job_id)                    # remind before the warranty ends
    create_followup_reminder(conn, me.business_id, job_id)                    # "is everything fine?" (if turned on)
    audit(conn, me.business_id, me.id, "job_completed", client_ip(request), "job", job_id)


# --- the office ------------------------------------------------------------------------------------------------

@router.post(
    "",
    status_code=201,
    response_model=JobOut,
    summary="Create a job from a quote",
    description=(
        "Owner or staff. Prices the services exactly like the calculator, and **copies** the rates, the "
        "warranty, and the technician's pay into the job. With a technician and a date the job is "
        "'scheduled'; without both it stays 'quoted'."
    ),
    responses={**OFFICE, **NOT_FOUND, 422: {"model": ErrorOut, "description": "Invalid numbers, a date in the past, or a total too large."}},
)
def create_job(body: NewJobIn, request: Request, me: CurrentUser = Depends(office), outbox: Outbox = Outgoing, conn: Connection = TenantDb):
    # `outbox` must stay BEFORE `conn`: it is sent only after the save has committed (see app/push.py).
    check_schedulable(body.scheduled_date)
    customer = conn.execute(
        text("SELECT id, anonymized_at FROM customers WHERE id = :id AND business_id = :b"),
        {"id": body.customer_id, "b": me.business_id},
    ).mappings().first()
    if customer is None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    if customer["anonymized_at"] is not None:
        raise HTTPException(status_code=409, detail="This customer's data was erased. Add them as a new customer instead.")
    cut = Decimal("0")
    if body.technician_id is not None:
        cut = _active_technician(conn, me.business_id, body.technician_id)["job_cut"]

    lines, total = price_lines(conn, me.business_id, body.lines)
    status = "scheduled" if (body.technician_id is not None and body.scheduled_date is not None) else "quoted"
    job_id = conn.execute(
        text("INSERT INTO jobs (business_id, customer_id, technician_id, status, scheduled_date, notes, "
             "total_amount, technician_cut) VALUES (:b, :cust, :tech, :status, :day, :notes, :total, :cut) RETURNING id"),
        {"b": me.business_id, "cust": body.customer_id, "tech": body.technician_id, "status": status,
         "day": body.scheduled_date, "notes": body.notes, "total": total, "cut": cut},
    ).scalar_one()
    for line in lines:
        conn.execute(
            text("INSERT INTO job_items (business_id, job_id, service_id, area_sqft, rate_per_sqft, amount, warranty_months) "
                 "VALUES (:b, :job, :service, :area, :rate, :amount, :warranty)"),
            {"b": me.business_id, "job": job_id, "service": line["service_id"], "area": line["area_sqft"],
             "rate": line["rate_per_sqft"], "amount": line["amount"], "warranty": line["warranty_months"]},
        )
    if status == "scheduled":
        sync_confirmation(conn, me.business_id, job_id, body.scheduled_date, me.id, date_changed=False)
        outbox.job_assigned(me.business_id, body.technician_id)  # tell the technician, after this is saved
    audit(conn, me.business_id, me.id, "job_created", client_ip(request), "job", job_id, {"status": status})
    return load_job(conn, me, job_id)


@router.get(
    "",
    response_model=list[JobSummary],
    summary="List jobs",
    description=(
        "Owner or staff. Filter by status, by a range of dates, by technician, or by customer. Use it to see "
        "who is free on a day, what is overdue, or one customer's history. Jobs without a date come last."
    ),
    responses={**OFFICE},
)
def list_jobs(
    status: Annotated[Status | None, Query(description="quoted, scheduled, completed, or cancelled")] = None,
    date_from: Annotated[date | None, Query(description="From this date (inclusive)")] = None,
    date_to: Annotated[date | None, Query(description="Up to this date (inclusive)")] = None,
    technician_id: Annotated[BigId | None, Query()] = None,
    customer_id: Annotated[BigId | None, Query()] = None,
    confirmed: Annotated[bool | None, Query(description="true = the customer confirmed the visit, false = not yet")] = None,
    invoiced: Annotated[bool | None, Query(description="true = the job has a bill, false = it has none yet (with status=completed: "
                                                       "the finished jobs still to be billed, the same ones Home counts)")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    rows = conn.execute(
        text("SELECT j.id, j.status, j.scheduled_date, j.total_amount, j.technician_cut, j.customer_confirmed, "
             "j.notes, j.completion_notes, j.completed_at, j.created_at, "
             "c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.area AS c_area, "
             "u.id AS t_id, u.name AS t_name "
             "FROM jobs j "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "LEFT JOIN users u ON u.id = j.technician_id AND u.business_id = j.business_id "
             "WHERE j.business_id = :b "
             "AND (CAST(:status AS text) IS NULL OR j.status = :status) "
             "AND (CAST(:date_from AS date) IS NULL OR j.scheduled_date >= :date_from) "
             "AND (CAST(:date_to AS date) IS NULL OR j.scheduled_date <= :date_to) "
             "AND (CAST(:tech AS bigint) IS NULL OR j.technician_id = :tech) "
             "AND (CAST(:cust AS bigint) IS NULL OR j.customer_id = :cust) "
             "AND (CAST(:confirmed AS boolean) IS NULL OR j.customer_confirmed = :confirmed) "
             "AND (CAST(:invoiced AS boolean) IS NULL OR EXISTS (SELECT 1 FROM invoices i WHERE i.job_id = j.id "
             "AND i.business_id = j.business_id) = :invoiced) "
             "ORDER BY j.scheduled_date NULLS LAST, j.id LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "status": status, "date_from": date_from, "date_to": date_to,
         "tech": technician_id, "cust": customer_id, "confirmed": confirmed, "invoiced": invoiced, "limit": limit, "offset": offset},
    ).mappings().all()
    return [_summary(r, me.role) for r in rows]


@router.get(
    "/{job_id}",
    response_model=JobOut,
    summary="Get one job",
    description="Owner or staff. Includes each service with the rate and warranty that were copied into the job.",
    responses={**OFFICE, **NOT_FOUND},
)
def get_job(job_id: JobId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return load_job(conn, me, job_id)


@router.patch(
    "/{job_id}",
    response_model=JobOut,
    summary="Schedule, reschedule, or reassign a job",
    description=(
        "Owner or staff. Setting both a technician and a date makes a quoted job 'scheduled'. Changing the "
        "technician copies the new technician's current pay into the job. Finished jobs cannot be changed."
    ),
    responses={**OFFICE, **NOT_FOUND, **CONFLICT, 422: {"model": ErrorOut, "description": "A date in the past, or invalid input."}},
)
def change_job(
    job_id: JobId,
    body: JobChange,
    request: Request,
    me: CurrentUser = Depends(office),
    outbox: Outbox = Outgoing,  # must stay BEFORE `conn`: sent only after the save has committed (see app/push.py)
    conn: Connection = TenantDb,
):
    job = conn.execute(
        text("SELECT id, status, technician_id, scheduled_date FROM jobs WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": job_id, "b": me.business_id},
    ).mappings().first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] not in ("quoted", "scheduled"):
        raise HTTPException(status_code=409, detail="A finished job cannot be changed.")

    sent = body.model_fields_set
    check_schedulable(body.scheduled_date if "scheduled_date" in sent else None)
    cut = Decimal("0")
    if "technician_id" in sent:
        cut = _active_technician(conn, me.business_id, body.technician_id)["job_cut"]

    new_tech = body.technician_id if "technician_id" in sent else job["technician_id"]
    new_day = body.scheduled_date if "scheduled_date" in sent else job["scheduled_date"]
    status = "scheduled" if (new_tech is not None and new_day is not None) else job["status"]

    conn.execute(
        text("UPDATE jobs SET "
             "technician_id = CASE WHEN :set_tech THEN :tech ELSE technician_id END, "
             "technician_cut = CASE WHEN :set_tech THEN :cut ELSE technician_cut END, "
             "customer_confirmed = CASE WHEN :set_day AND CAST(:day AS date) IS DISTINCT FROM scheduled_date THEN false ELSE customer_confirmed END, "
             "scheduled_date = CASE WHEN :set_day THEN :day ELSE scheduled_date END, "
             "notes = CASE WHEN :set_notes THEN :notes ELSE notes END, "
             "status = :status "
             "WHERE id = :id AND business_id = :b"),
        {"id": job_id, "b": me.business_id, "status": status, "cut": cut,
         "set_tech": "technician_id" in sent, "tech": body.technician_id,
         "set_day": "scheduled_date" in sent, "day": body.scheduled_date,
         "set_notes": "notes" in sent, "notes": body.notes},
    )
    became_scheduled = job["status"] == "quoted" and status == "scheduled"
    date_changed = "scheduled_date" in sent and new_day != job["scheduled_date"]
    if status == "scheduled" and new_tech is not None and (became_scheduled or new_tech != job["technician_id"]):
        outbox.job_assigned(me.business_id, new_tech)  # a new technician, or the job just became scheduled: tell them
    if status == "scheduled" and (became_scheduled or date_changed):
        sync_confirmation(conn, me.business_id, job_id, new_day, me.id, date_changed=date_changed)
    audit(conn, me.business_id, me.id, "job_updated", client_ip(request), "job", job_id, {"status": status})
    return load_job(conn, me, job_id)


@router.post(
    "/{job_id}/cancel",
    response_model=JobOut,
    summary="Cancel a job",
    description="Owner or staff. Only a quoted or scheduled job can be cancelled.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def cancel_job(job_id: JobId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    row = conn.execute(
        text("UPDATE jobs SET status = 'cancelled' WHERE id = :id AND business_id = :b "
             "AND status IN ('quoted', 'scheduled') RETURNING id"),
        {"id": job_id, "b": me.business_id},
    ).first()
    if row is None:
        load_job(conn, me, job_id)  # raises 404 if it doesn't exist
        raise HTTPException(status_code=409, detail="Only a quoted or scheduled job can be cancelled.")
    skip_pending(conn, me.business_id, job_id, ["job_confirmation", "warranty_expiry"], me.id)
    audit(conn, me.business_id, me.id, "job_cancelled", client_ip(request), "job", job_id)
    return load_job(conn, me, job_id)


def _set_confirmation(conn: Connection, me: CurrentUser, request: Request, job_id: int, confirmed: bool) -> None:
    """Record what the person read in WhatsApp. Pressing it again changes nothing and is not recorded twice."""
    job = conn.execute(
        text("SELECT status, customer_confirmed FROM jobs WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": job_id, "b": me.business_id},
    ).mappings().first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] != "scheduled":
        raise HTTPException(status_code=409, detail="Only a scheduled job can be confirmed or unconfirmed.")
    if job["customer_confirmed"] != confirmed:
        conn.execute(text("UPDATE jobs SET customer_confirmed = :c WHERE id = :id AND business_id = :b"),
                     {"c": confirmed, "id": job_id, "b": me.business_id})
        audit(conn, me.business_id, me.id, "job_confirmed" if confirmed else "job_unconfirmed", client_ip(request), "job", job_id)
    if confirmed:  # no need to ask a customer who has already said yes
        skip_pending(conn, me.business_id, job_id, ["job_confirmation"], me.id)


@router.post(
    "/{job_id}/confirm",
    response_model=JobOut,
    summary="The customer confirmed the visit",
    description=(
        "Owner or staff. Your friend reads the customer's YES in his own WhatsApp (or hears it on the phone) and taps this "
        "to record it. **It sends nothing to the customer.** It also skips the job's pending reminder, because there is no "
        "need to ask again. If the visit is later moved to another date, the confirmation is cleared."
    ),
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def confirm_job(job_id: JobId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    _set_confirmation(conn, me, request, job_id, True)
    return load_job(conn, me, job_id)


@router.post(
    "/{job_id}/unconfirm",
    response_model=JobOut,
    summary="Undo a confirmation recorded by mistake",
    description="Owner or staff. Sends nothing to the customer.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def unconfirm_job(job_id: JobId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    _set_confirmation(conn, me, request, job_id, False)
    return load_job(conn, me, job_id)


@router.post(
    "/{job_id}/complete",
    response_model=JobOut,
    summary="Mark a job done (office)",
    description=(
        "Owner or staff, for when a technician can't do it on their phone. The job must be scheduled for today "
        "or earlier. The warranty clock starts today for every service on the job."
    ),
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def complete_job_office(
    job_id: JobId,
    body: CompleteIn,
    request: Request,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    _complete(conn, me, request, job_id, body.notes, only_technician=None)
    return load_job(conn, me, job_id)


# --- the technician's own view ---------------------------------------------------------------------------------

def _my_jobs(conn: Connection, me: CurrentUser, day: date | None, job_id: int | None) -> list[dict]:
    rows = conn.execute(
        text("SELECT j.id, j.status, j.scheduled_date, j.notes, j.completion_notes, j.completed_at, "
             "c.name AS c_name, c.phone AS c_phone, c.address AS c_address, c.area AS c_area "
             "FROM jobs j JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE j.business_id = :b AND j.technician_id = :me AND j.status IN ('scheduled', 'completed') "
             "AND (CAST(:day AS date) IS NULL OR j.scheduled_date = :day) "
             "AND (CAST(:id AS bigint) IS NULL OR j.id = :id) "
             "ORDER BY j.scheduled_date, j.id"),
        {"b": me.business_id, "me": me.id, "day": day, "id": job_id},
    ).mappings().all()
    jobs = []
    for row in rows:
        items = conn.execute(
            text("SELECT s.name AS service_name, i.area_sqft, i.warranty_months "
                 "FROM job_items i JOIN services s ON s.id = i.service_id AND s.business_id = i.business_id "
                 "WHERE i.business_id = :b AND i.job_id = :id ORDER BY i.id"),
            {"b": me.business_id, "id": row["id"]},
        ).mappings().all()
        jobs.append({
            "id": row["id"], "status": row["status"], "scheduled_date": row["scheduled_date"],
            "customer": {"name": row["c_name"], "phone": row["c_phone"], "address": row["c_address"], "area": row["c_area"]},
            "items": [dict(i) for i in items], "notes": row["notes"],
            "completion_notes": row["completion_notes"], "completed_at": row["completed_at"],
        })
    return jobs


@my_router.get(
    "",
    response_model=list[MyJob],
    summary="My jobs for a day",
    description=(
        "Technician only. Your own jobs for one day (today, in the business's time zone, unless you pass `day`), "
        "with the customer's name, phone, and address and what to do. No prices and no pay are shown."
    ),
    responses={**TECH},
)
def my_jobs(
    day: Annotated[date | None, Query(description="Defaults to today")] = None,
    me: CurrentUser = Depends(technician_only),
    conn: Connection = TenantDb,
):
    return _my_jobs(conn, me, day or today_local(), None)


@my_router.get(
    "/{job_id}",
    response_model=MyJob,
    summary="One of my jobs",
    description="Technician only. A job assigned to someone else looks exactly like a job that doesn't exist.",
    responses={**TECH, **NOT_FOUND},
)
def my_job(job_id: JobId, me: CurrentUser = Depends(technician_only), conn: Connection = TenantDb):
    found = _my_jobs(conn, me, None, job_id)
    if not found:
        raise HTTPException(status_code=404, detail="Job not found.")
    return found[0]


@my_router.post(
    "/{job_id}/complete",
    response_model=MyJob,
    summary="I finished this job",
    description=(
        "Technician only. Marks one of your own jobs done, with an optional note. The job must be scheduled for "
        "today or earlier. This starts the warranty for the customer, and pressing it twice is safe."
    ),
    responses={**TECH, **NOT_FOUND, **CONFLICT},
)
def my_job_complete(
    job_id: JobId,
    body: CompleteIn,
    request: Request,
    me: CurrentUser = Depends(technician_only),
    conn: Connection = TenantDb,
):
    _complete(conn, me, request, job_id, body.notes, only_technician=me.id)
    return _my_jobs(conn, me, None, job_id)[0]
