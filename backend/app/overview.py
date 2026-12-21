"""The office's morning glance: what needs attention today. Owner and staff; technician money only for the owner."""
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin
from app.timeutil import today_local

router = APIRouter(prefix="/overview", tags=["overview"], dependencies=[Depends(require_same_origin)])
office = require_role("owner", "staff")


class OverviewOut(BaseModel):
    today: date
    jobs_today: int = Field(description="Scheduled for today and not finished.")
    jobs_tomorrow: int
    overdue_jobs: int = Field(description="Scheduled for an earlier day and still not completed or cancelled.")
    unconfirmed_tomorrow: int = Field(description="Tomorrow's visits the customer has not confirmed: the ones to phone.")
    completed_not_invoiced: int = Field(description="Finished jobs that have no bill yet.")
    unpaid_invoices: int
    unpaid_total: Decimal
    reminders_due: int = Field(description="WhatsApp reminders waiting to be sent today.")
    warranties_expiring: int = Field(description="Warranties ending within `expiring_within_days`.")
    technicians_owed_jobs: int | None = Field(description="Owner only. Completed jobs not yet paid out.")
    technicians_owed_total: Decimal | None = Field(description="Owner only. What you owe technicians now.")


@router.get(
    "",
    response_model=OverviewOut,
    summary="Today at a glance",
    description="Owner or staff. Counts of what needs attention. What is owed to technicians is shown to the owner only.",
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff."}},
)
def overview(
    expiring_within_days: Annotated[int, Query(ge=1, le=365)] = 30,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    today = today_local()
    one = lambda sql, **p: conn.execute(text(sql), {"b": me.business_id, **p}).mappings().one()  # noqa: E731
    jobs = one(
        "SELECT count(*) FILTER (WHERE scheduled_date = :today) AS today, "
        "count(*) FILTER (WHERE scheduled_date = :tomorrow) AS tomorrow, "
        "count(*) FILTER (WHERE scheduled_date < :today) AS overdue, "
        "count(*) FILTER (WHERE scheduled_date = :tomorrow AND NOT customer_confirmed) AS unconfirmed "
        "FROM jobs WHERE business_id = :b AND status = 'scheduled'",
        today=today, tomorrow=today + timedelta(days=1))
    not_invoiced = one(
        "SELECT count(*) AS n FROM jobs j WHERE j.business_id = :b AND j.status = 'completed' "
        "AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.job_id = j.id AND i.business_id = j.business_id)")["n"]
    unpaid = one("SELECT count(*) AS n, CAST(COALESCE(sum(amount), 0) AS numeric(12,2)) AS total "
                 "FROM invoices WHERE business_id = :b AND status = 'unpaid'")
    due = one("SELECT count(*) AS n FROM reminders WHERE business_id = :b AND status = 'pending' AND due_on <= :today", today=today)["n"]
    expiring = one("SELECT count(*) AS n FROM job_items WHERE business_id = :b AND warranty_ends_on >= :today "
                   "AND warranty_ends_on <= CAST(:today AS date) + CAST(:days AS integer)", today=today, days=expiring_within_days)["n"]
    owed = {"n": None, "total": None}
    if me.role == "owner":
        owed = one("SELECT count(*) AS n, CAST(COALESCE(sum(technician_cut), 0) AS numeric(12,2)) AS total FROM jobs "
                   "WHERE business_id = :b AND status = 'completed' AND technician_id IS NOT NULL AND technician_paid_at IS NULL")
    return {"today": today, "jobs_today": jobs["today"], "jobs_tomorrow": jobs["tomorrow"], "overdue_jobs": jobs["overdue"],
            "unconfirmed_tomorrow": jobs["unconfirmed"], "completed_not_invoiced": not_invoiced, "unpaid_invoices": unpaid["n"],
            "unpaid_total": unpaid["total"], "reminders_due": due, "warranties_expiring": expiring,
            "technicians_owed_jobs": owed["n"], "technicians_owed_total": owed["total"]}
