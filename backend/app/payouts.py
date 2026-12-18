"""Technician payouts: what each technician is owed, paying them, and undoing a mistake.

OWNER ONLY. Staff and technicians get nothing here: what a technician is paid is the owner's business.

A job's pay (`jobs.technician_cut`) was copied from the technician when the job was made. A technician is
owed that amount for every COMPLETED job until the owner marks it paid (`jobs.technician_paid_at`).

Paying is explicit and all-or-nothing: the owner names the jobs, and if any named job is not payable
(not completed, someone else's, already paid) nothing at all changes. Rows are locked in id order, so two
simultaneous requests take turns instead of deadlocking, and the same job can never be paid twice.
"""
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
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
from app.jobs import JobId
from app.money import JobCut
from app.quotes import BigId

router = APIRouter(prefix="/payouts", tags=["technician payouts"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")

OWNER = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the business owner can see or change payouts."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such technician or job in your business."}}
CONFLICT = {409: {"model": ErrorOut, "description": "Not allowed in the current state. Nothing was changed."}}

Total = Annotated[Decimal, Field(ge=0, le=200_000_000, max_digits=12, decimal_places=2)]
PayStatus = Literal["unpaid", "paid", "all"]

NOT_PAYABLE = ("Some of those jobs are not completed, are not this technician's, or are already paid. "
               "Nothing was changed.")
NOT_UNDOABLE = ("Some of those jobs are not paid out to this technician. Nothing was changed.")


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
    technician_id: int
    jobs: int
    total: Decimal


class UndoIn(BaseModel):
    technician_id: BigId
    job_ids: list[BigId] = Field(min_length=1, max_length=200)


class CutChange(BaseModel):
    technician_cut: JobCut = Field(examples=["500.00"], description="The corrected pay for this one job.")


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


def _lock_jobs(conn: Connection, business_id: int, technician_id: int, job_ids: list[int], paid: bool) -> list[dict]:
    """Lock the named jobs that are payable (or undoable), in id order. Fewer rows than asked means
    something wasn't eligible, and the caller refuses the whole request."""
    return [dict(r) for r in conn.execute(
        text("SELECT id, technician_cut FROM jobs "
             "WHERE business_id = :b AND technician_id = :t AND status = 'completed' AND id = ANY(:ids) "
             "AND (technician_paid_at IS NOT NULL) = :paid ORDER BY id FOR UPDATE"),
        {"b": business_id, "t": technician_id, "ids": job_ids, "paid": paid},
    ).mappings().all()]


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


@router.post(
    "/pay",
    response_model=PayoutResult,
    summary="Pay a technician for these jobs",
    description=(
        "Owner only. Marks the named completed jobs as paid out and returns how many and the total. "
        "**All or nothing:** if any job is not completed, belongs to someone else, or is already paid, nothing changes. "
        "Send `expected_total` to also refuse if the jobs don't add up to the amount you saw."
    ),
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def pay(body: PayoutIn, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    _require_technician(conn, me.business_id, body.technician_id)
    ids = sorted(set(body.job_ids))
    rows = _lock_jobs(conn, me.business_id, body.technician_id, ids, paid=False)
    if len(rows) != len(ids):
        raise HTTPException(status_code=409, detail=NOT_PAYABLE)
    total = sum((r["technician_cut"] for r in rows), Decimal("0"))
    if body.expected_total is not None and body.expected_total != total:
        raise HTTPException(status_code=409, detail="The jobs add up to a different amount than expected. Nothing was changed.")
    conn.execute(
        text("UPDATE jobs SET technician_paid_at = now() WHERE business_id = :b AND id = ANY(:ids)"),
        {"b": me.business_id, "ids": ids},
    )
    audit(conn, me.business_id, me.id, "technician_paid", client_ip(request), "user", body.technician_id,
          {"jobs": len(ids), "total": str(total)})
    return {"technician_id": body.technician_id, "jobs": len(ids), "total": total}


@router.post(
    "/undo",
    response_model=PayoutResult,
    summary="Undo a payout recorded by mistake",
    description="Owner only. Puts the named jobs back to unpaid. All or nothing, and the undo is recorded in the audit log.",
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def undo(body: UndoIn, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    _require_technician(conn, me.business_id, body.technician_id)
    ids = sorted(set(body.job_ids))
    rows = _lock_jobs(conn, me.business_id, body.technician_id, ids, paid=True)
    if len(rows) != len(ids):
        raise HTTPException(status_code=409, detail=NOT_UNDOABLE)
    total = sum((r["technician_cut"] for r in rows), Decimal("0"))
    conn.execute(
        text("UPDATE jobs SET technician_paid_at = NULL WHERE business_id = :b AND id = ANY(:ids)"),
        {"b": me.business_id, "ids": ids},
    )
    audit(conn, me.business_id, me.id, "technician_payout_undone", client_ip(request), "user", body.technician_id,
          {"jobs": len(ids), "total": str(total)})
    return {"technician_id": body.technician_id, "jobs": len(ids), "total": total}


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
        raise HTTPException(status_code=409, detail="This job is already paid out. Undo the payout first.")
    row = conn.execute(
        text("UPDATE jobs j SET technician_cut = :cut FROM customers c "
             "WHERE j.id = :id AND j.business_id = :b AND c.id = j.customer_id AND c.business_id = j.business_id "
             "RETURNING j.id AS job_id, j.completed_at, c.name AS customer_name, j.technician_cut, j.technician_paid_at"),
        {"cut": body.technician_cut, "id": job_id, "b": me.business_id},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "job_pay_corrected", client_ip(request), "job", job_id,
          {"from": str(job["technician_cut"]), "to": str(body.technician_cut)})
    return row
