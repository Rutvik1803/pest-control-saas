"""Technician payouts: what each technician is owed, paying them with a numbered receipt, and voiding a mistake.

OWNER ONLY. Staff and technicians get nothing here: what a technician is paid is the owner's business.

A job's pay (`jobs.technician_cut`) was copied from the technician when the job was made. A technician is
owed that amount for every COMPLETED job until the owner pays it out.

Paying makes a RECEIPT (PAY-00001, PAY-00002, ...): one batch of jobs paid at one moment, with the jobs and
amounts frozen so the receipt never changes. Paying is explicit and all-or-nothing: the owner names the jobs,
and if any named job is not payable (not completed, someone else's, already paid) nothing at all changes.
Rows are locked in id order, so two simultaneous requests take turns instead of deadlocking, and a job can
never be paid twice. A mistaken payout is VOIDED, not deleted: the receipt stays in the history marked void,
and its jobs become unpaid again.
"""
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path as PathParam, Query, Request
from fastapi.responses import HTMLResponse
from jinja2 import Environment, FileSystemLoader, select_autoescape
from pydantic import BaseModel, Field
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
from app.business import BusinessOut, load_business
from app.config import settings
from app.invoices import _local_date, _pretty, inr
from app.jobs import JobId
from app.money import JobCut
from app.quotes import BigId

router = APIRouter(prefix="/payouts", tags=["technician payouts"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")

PayoutId = Annotated[int, PathParam(ge=1, le=2**63 - 1, description="Payout (receipt) id")]

OWNER = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the business owner can see or change payouts."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such technician, job, or payout in your business."}}
CONFLICT = {409: {"model": ErrorOut, "description": "Not allowed in the current state. Nothing was changed."}}

Total = Annotated[Decimal, Field(ge=0, le=200_000_000, max_digits=12, decimal_places=2)]
PayStatus = Literal["unpaid", "paid", "all"]

NOT_PAYABLE = ("Some of those jobs are not completed, are not this technician's, or are already paid. "
               "Nothing was changed.")

_templates = Environment(
    loader=FileSystemLoader(Path(__file__).parent / "templates"),
    autoescape=select_autoescape(["html"]),  # every {{ value }} is escaped
)
_templates.filters["inr"] = inr


# --- shapes -------------------------------------------------------------------------------------------------------

class TechnicianSummary(BaseModel):
    technician_id: int
    name: str
    is_active: bool
    unpaid_jobs: int
    unpaid_total: Decimal = Field(description="What you owe this technician now.")
    paid_jobs: int
    paid_total: Decimal
    unpaid_jobs_with_no_pay_set: int = Field(
        description="Completed, unpaid jobs whose pay is 0. Usually means the technician's pay was never set. Fix it with PATCH /payouts/jobs/{id}.")


class PayoutJob(BaseModel):
    job_id: int
    completed_at: datetime
    customer_name: str
    technician_cut: Decimal
    technician_paid_at: datetime | None


class PayoutIn(BaseModel):
    technician_id: BigId
    job_ids: list[BigId] = Field(min_length=1, max_length=200, description="The completed jobs to pay out (at most 200).")
    expected_total: Total | None = Field(
        default=None,
        description="Optional safety check. If the jobs add up to something else (the screen was out of date), nothing is changed.")


class PayoutResult(BaseModel):
    payout_id: int
    receipt_number: str = Field(description="For example PAY-00001. Print the receipt at /payouts/{id}/receipt.")
    technician_id: int
    jobs: int
    total: Decimal


class PayoutSummaryRow(BaseModel):
    payout_id: int
    receipt_number: str
    technician_id: int
    technician_name: str
    jobs: int
    total: Decimal
    paid_at: datetime
    voided_at: datetime | None


class PayoutLine(BaseModel):
    job_id: int
    customer_name: str
    completed_at: datetime | None
    amount: Decimal


class PayoutDetail(PayoutSummaryRow):
    paid_by_name: str
    voided_by_name: str | None
    items: list[PayoutLine]
    business: BusinessOut


class CutChange(BaseModel):
    technician_cut: JobCut = Field(examples=["500.00"], description="The corrected pay for this one job.")


# --- helpers -----------------------------------------------------------------------------------------------------------

def _require_technician(conn: Connection, business_id: int, technician_id: int) -> None:
    """A technician of THIS business. Another business's technician looks identical to a missing one.
    (users has no row-level security, so this filter is the protection.) Deactivated technicians still
    count: you still owe a person who has left."""
    row = conn.execute(
        text("SELECT 1 FROM users WHERE id = :id AND business_id = :b AND role = 'technician'"),
        {"id": technician_id, "b": business_id},
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Technician not found.")


def _lock_unpaid_jobs(conn: Connection, business_id: int, technician_id: int, job_ids: list[int]) -> list[dict]:
    """Lock the named jobs that are payable, in id order. Fewer rows than asked means something wasn't
    eligible, and the caller refuses the whole request."""
    return [dict(r) for r in conn.execute(
        text("SELECT id, technician_cut FROM jobs "
             "WHERE business_id = :b AND technician_id = :t AND status = 'completed' AND id = ANY(:ids) "
             "AND technician_paid_at IS NULL ORDER BY id FOR UPDATE"),
        {"b": business_id, "t": technician_id, "ids": job_ids},
    ).mappings().all()]


def load_payout(conn: Connection, business_id: int, payout_id: int) -> dict:
    row = conn.execute(
        text("SELECT p.id AS payout_id, p.receipt_number, p.technician_id, t.name AS technician_name, p.jobs_count AS jobs, "
             "p.total, p.paid_at, p.voided_at, pb.name AS paid_by_name, vb.name AS voided_by_name "
             "FROM payouts p "
             "JOIN users t ON t.id = p.technician_id AND t.business_id = p.business_id "
             "JOIN users pb ON pb.id = p.paid_by AND pb.business_id = p.business_id "
             "LEFT JOIN users vb ON vb.id = p.voided_by AND vb.business_id = p.business_id "
             "WHERE p.business_id = :b AND p.id = :id"),
        {"b": business_id, "id": payout_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Payout not found.")
    items = conn.execute(
        text("SELECT i.job_id, c.name AS customer_name, j.completed_at, i.amount "
             "FROM payout_items i "
             "JOIN jobs j ON j.id = i.job_id AND j.business_id = i.business_id "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE i.business_id = :b AND i.payout_id = :id ORDER BY j.completed_at, i.job_id"),
        {"b": business_id, "id": payout_id},
    ).mappings().all()
    return {**dict(row), "items": [dict(i) for i in items], "business": load_business(conn, business_id)}


# --- what is owed ------------------------------------------------------------------------------------------------------

@router.get(
    "/summary",
    response_model=list[TechnicianSummary],
    summary="What do I owe each technician?",
    description="Owner only. One line per technician: how many completed jobs are unpaid and the total owed, plus what has been paid so far.",
    responses={**OWNER},
)
def summary(me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    return conn.execute(
        text("SELECT u.id AS technician_id, u.name, u.is_active, "
             "count(j.id) FILTER (WHERE j.technician_paid_at IS NULL) AS unpaid_jobs, "
             "CAST(COALESCE(sum(j.technician_cut) FILTER (WHERE j.technician_paid_at IS NULL), 0) AS numeric(12,2)) AS unpaid_total, "
             "count(j.id) FILTER (WHERE j.technician_paid_at IS NOT NULL) AS paid_jobs, "
             "CAST(COALESCE(sum(j.technician_cut) FILTER (WHERE j.technician_paid_at IS NOT NULL), 0) AS numeric(12,2)) AS paid_total, "
             "count(j.id) FILTER (WHERE j.technician_paid_at IS NULL AND j.technician_cut = 0) AS unpaid_jobs_with_no_pay_set "
             "FROM users u LEFT JOIN jobs j ON j.technician_id = u.id AND j.business_id = u.business_id AND j.status = 'completed' "
             "WHERE u.business_id = :b AND u.role = 'technician' GROUP BY u.id, u.name, u.is_active ORDER BY u.name, u.id"),
        {"b": me.business_id},
    ).mappings().all()


@router.get(
    "/jobs",
    response_model=list[PayoutJob],
    summary="The completed jobs behind a technician's balance",
    description="Owner only. Oldest first, so you can pay them in order. Choose `unpaid` (default), `paid`, or `all`.",
    responses={**OWNER, **NOT_FOUND},
)
def payout_jobs(
    technician_id: Annotated[BigId, Query()],
    status: Annotated[PayStatus, Query()] = "unpaid",
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    _require_technician(conn, me.business_id, technician_id)
    return conn.execute(
        text("SELECT j.id AS job_id, j.completed_at, c.name AS customer_name, j.technician_cut, j.technician_paid_at "
             "FROM jobs j JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE j.business_id = :b AND j.technician_id = :t AND j.status = 'completed' "
             "AND (:status = 'all' OR (:status = 'unpaid' AND j.technician_paid_at IS NULL) "
             "OR (:status = 'paid' AND j.technician_paid_at IS NOT NULL)) "
             "ORDER BY j.completed_at, j.id LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "t": technician_id, "status": status, "limit": limit, "offset": offset},
    ).mappings().all()


# --- paying, with a receipt ----------------------------------------------------------------------------------------------

@router.post(
    "/pay",
    status_code=201,
    response_model=PayoutResult,
    summary="Pay a technician for these jobs",
    description=(
        "Owner only. Marks the named completed jobs as paid out and makes a numbered **receipt** (PAY-00001, ...) "
        "with those jobs and amounts frozen on it. **All or nothing:** if any job is not completed, belongs to someone "
        "else, or is already paid, nothing changes. Send `expected_total` to also refuse if the jobs don't add up to "
        "the amount you saw."
    ),
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def pay(body: PayoutIn, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    _require_technician(conn, me.business_id, body.technician_id)
    ids = sorted(set(body.job_ids))
    rows = _lock_unpaid_jobs(conn, me.business_id, body.technician_id, ids)
    if len(rows) != len(ids):
        raise HTTPException(status_code=409, detail=NOT_PAYABLE)
    total = sum((r["technician_cut"] for r in rows), Decimal("0"))
    if body.expected_total is not None and body.expected_total != total:
        raise HTTPException(status_code=409, detail="The jobs add up to a different amount than expected. Nothing was changed.")

    # The row lock on the business makes parallel payouts take turns; a failure below rolls the counter back.
    number = conn.execute(
        text("UPDATE businesses SET payout_seq = payout_seq + 1 WHERE id = :b RETURNING payout_seq"),
        {"b": me.business_id},
    ).scalar_one()
    receipt_number = f"PAY-{number:05d}"
    payout_id = conn.execute(
        text("INSERT INTO payouts (business_id, technician_id, receipt_number, jobs_count, total, paid_by) "
             "VALUES (:b, :t, :number, :count, :total, :me) RETURNING id"),
        {"b": me.business_id, "t": body.technician_id, "number": receipt_number, "count": len(ids),
         "total": total, "me": me.id},
    ).scalar_one()
    for row in rows:  # freeze each job and its amount on the receipt
        conn.execute(
            text("INSERT INTO payout_items (business_id, payout_id, job_id, amount) VALUES (:b, :p, :job, :amount)"),
            {"b": me.business_id, "p": payout_id, "job": row["id"], "amount": row["technician_cut"]},
        )
    conn.execute(
        text("UPDATE jobs SET technician_paid_at = now(), payout_id = :p WHERE business_id = :b AND id = ANY(:ids)"),
        {"p": payout_id, "b": me.business_id, "ids": ids},
    )
    audit(conn, me.business_id, me.id, "technician_paid", client_ip(request), "payout", payout_id,
          {"receipt": receipt_number, "jobs": len(ids), "total": str(total)})
    return {"payout_id": payout_id, "receipt_number": receipt_number, "technician_id": body.technician_id,
            "jobs": len(ids), "total": total}


@router.get(
    "/history",
    response_model=list[PayoutSummaryRow],
    summary="Payout history",
    description="Owner only. Every receipt, newest first, including voided ones. Filter by technician.",
    responses={**OWNER, **NOT_FOUND},
)
def history(
    technician_id: Annotated[BigId | None, Query()] = None,
    include_voided: Annotated[bool, Query(description="Also show voided receipts")] = True,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    if technician_id is not None:
        _require_technician(conn, me.business_id, technician_id)
    return conn.execute(
        text("SELECT p.id AS payout_id, p.receipt_number, p.technician_id, t.name AS technician_name, "
             "p.jobs_count AS jobs, p.total, p.paid_at, p.voided_at "
             "FROM payouts p JOIN users t ON t.id = p.technician_id AND t.business_id = p.business_id "
             "WHERE p.business_id = :b AND (CAST(:tech AS bigint) IS NULL OR p.technician_id = :tech) "
             "AND (:voided OR p.voided_at IS NULL) ORDER BY p.id DESC LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "tech": technician_id, "voided": include_voided, "limit": limit, "offset": offset},
    ).mappings().all()


@router.get(
    "/{payout_id}",
    response_model=PayoutDetail,
    summary="One payout receipt",
    description="Owner only. The receipt with each job and the amount that was paid for it, frozen at the time.",
    responses={**OWNER, **NOT_FOUND},
)
def get_payout(payout_id: PayoutId, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    return load_payout(conn, me.business_id, payout_id)


@router.get(
    "/{payout_id}/receipt",
    response_class=HTMLResponse,
    summary="The printable payout receipt",
    description=(
        "Owner only. A page to print or save as PDF and hand to the technician: your business details, the receipt "
        "number and date, the technician, each job with its amount, the total, and signature lines. A voided receipt "
        "is clearly marked VOID."
    ),
    responses={**OWNER, **NOT_FOUND, 200: {"content": {"text/html": {}}, "description": "The receipt as a web page."}},
)
def receipt(payout_id: PayoutId, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    html = render_receipt(load_payout(conn, me.business_id, payout_id))
    return HTMLResponse(
        html,
        headers={
            # No scripts, images or outside resources are needed, so forbid them all (see the bill page).
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "Cache-Control": "no-store",
        },
    )


def render_receipt(payout: dict) -> str:
    """The printable receipt as HTML, from a payout as returned by load_payout. Pure: no database."""
    return _templates.get_template("payout_receipt.html").render(
        payout=payout, business=payout["business"], items=payout["items"],
        paid_on=_pretty(_local_date(payout["paid_at"])), voided_on=_pretty(_local_date(payout["voided_at"])),
        item_dates=[_pretty(_local_date(i["completed_at"])) for i in payout["items"]],
    )


@router.post(
    "/{payout_id}/void",
    response_model=PayoutDetail,
    summary="Void a payout recorded by mistake",
    description=(
        "Owner only. The whole receipt is voided: it stays in the history marked VOID, and every job on it becomes "
        "unpaid again. To correct just part of a payout, void it and pay the right jobs again. A receipt can only be "
        "voided once, and the void is recorded in the audit log."
    ),
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def void(payout_id: PayoutId, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    row = conn.execute(
        text("SELECT receipt_number, jobs_count, total, voided_at FROM payouts WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": payout_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Payout not found.")
    if row["voided_at"] is not None:
        raise HTTPException(status_code=409, detail="This payout is already voided.")
    conn.execute(
        text("UPDATE payouts SET voided_at = now(), voided_by = :me WHERE id = :id AND business_id = :b"),
        {"me": me.id, "id": payout_id, "b": me.business_id},
    )
    conn.execute(  # its jobs are owed again
        text("UPDATE jobs SET technician_paid_at = NULL, payout_id = NULL WHERE business_id = :b AND payout_id = :id"),
        {"b": me.business_id, "id": payout_id},
    )
    audit(conn, me.business_id, me.id, "payout_voided", client_ip(request), "payout", payout_id,
          {"receipt": row["receipt_number"], "jobs": row["jobs_count"], "total": str(row["total"])})
    return load_payout(conn, me.business_id, payout_id)


# --- correcting the pay on one job ---------------------------------------------------------------------------------------

@router.patch(
    "/jobs/{job_id}",
    response_model=PayoutJob,
    summary="Correct the pay on one completed job",
    description=(
        "Owner only. For a completed job that has **not** been paid out yet, for example when the technician's pay "
        "was never set (0) or the job needed a different amount. The old and new amounts are recorded."
    ),
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def correct_pay(job_id: JobId, body: CutChange, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    job = conn.execute(
        text("SELECT status, technician_id, technician_cut, technician_paid_at FROM jobs "
             "WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": job_id, "b": me.business_id},
    ).mappings().first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] != "completed" or job["technician_id"] is None:
        raise HTTPException(status_code=409, detail="Only a completed job with a technician has pay to correct.")
    if job["technician_paid_at"] is not None:
        raise HTTPException(status_code=409, detail="This job is already paid out. Void the payout first.")
    row = conn.execute(
        text("UPDATE jobs j SET technician_cut = :cut FROM customers c "
             "WHERE j.id = :id AND j.business_id = :b AND c.id = j.customer_id AND c.business_id = j.business_id "
             "RETURNING j.id AS job_id, j.completed_at, c.name AS customer_name, j.technician_cut, j.technician_paid_at"),
        {"cut": body.technician_cut, "id": job_id, "b": me.business_id},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "job_pay_corrected", client_ip(request), "job", job_id,
          {"from": str(job["technician_cut"]), "to": str(body.technician_cut)})
    return row
