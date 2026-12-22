"""Invoices: the bill for a completed job, payment tracking, and the printable bill page.

* One invoice per job, and only for a job that is completed.
* Numbers run 1, 2, 3, ... per business (INV-00001). They never repeat and never skip, even when two
  invoices are made at the same moment: the counter lives on the business row, which the database locks.
* An invoice records the amount the customer owes. The services on the bill come from the job, which can
  no longer change once it is completed.
* The bill never shows the technician's name or pay.
"""
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Path as PathParam, Query, Request
from fastapi.responses import HTMLResponse
from jinja2 import Environment, FileSystemLoader, select_autoescape
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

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
from app.customers import like_pattern
from app.jobs import JobId, items_for
from app.quotes import BigId
from app.reminder_rules import create_payment_reminder, skip_pending
from app.validation import SafeText

router = APIRouter(prefix="/invoices", tags=["invoices"], dependencies=[Depends(require_same_origin)])
job_invoice_router = APIRouter(prefix="/jobs", tags=["invoices"], dependencies=[Depends(require_same_origin)])

office = require_role("owner", "staff")
owner_only = require_role("owner")

InvoiceId = Annotated[int, PathParam(ge=1, le=2**63 - 1, description="Invoice id")]
Method = Literal["cash", "upi", "other"]
Status = Literal["unpaid", "paid"]

OFFICE = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff can use invoices."}}
OWNER = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner can do this."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such invoice (or job) in your business."}}
CONFLICT = {409: {"model": ErrorOut, "description": "The invoice or job is not in a state that allows this."}}

_templates = Environment(
    loader=FileSystemLoader(Path(__file__).parent / "templates"),
    autoescape=select_autoescape(["html"]),  # every {{ value }} is escaped, so customer text cannot inject markup
)


def inr(value) -> str:
    """Rupees with Indian digit grouping: 123456.7 becomes ₹1,23,456.70."""
    value = Decimal(value)
    sign = "-" if value < 0 else ""
    whole, fraction = f"{abs(value):.2f}".split(".")
    if len(whole) > 3:
        head, tail, groups = whole[:-3], whole[-3:], []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    return f"{sign}₹{whole}.{fraction}"


_templates.filters["inr"] = inr


# --- shapes ----------------------------------------------------------------------------------------------------

class PayIn(BaseModel):
    payment_method: Method = Field(description="How the customer paid.")


class CustomerOnBill(BaseModel):
    id: int
    name: str
    phone: str
    address: str | None
    area: str | None


class BillItem(BaseModel):
    service_id: int
    service_name: str
    area_sqft: Decimal
    rate_per_sqft: Decimal
    amount: Decimal
    warranty_months: int
    warranty_ends_on: date | None


class InvoiceSummary(BaseModel):
    id: int
    invoice_number: str
    status: Status
    amount: Decimal
    issued_at: datetime
    paid_at: datetime | None
    payment_method: Method | None
    job_id: int
    customer_name: str


class InvoiceOut(BaseModel):
    id: int
    invoice_number: str
    status: Status
    amount: Decimal
    issued_at: datetime
    paid_at: datetime | None
    payment_method: Method | None
    job_id: int
    service_completed_at: datetime | None
    customer: CustomerOnBill
    items: list[BillItem]
    business: BusinessOut


# --- helpers ----------------------------------------------------------------------------------------------------

def _local_date(moment: datetime | None) -> date | None:
    """A moment, as a calendar date in the business's own time zone."""
    return moment.astimezone(ZoneInfo(settings.business_timezone)).date() if moment else None


def _pretty(day: date | None) -> str | None:
    return day.strftime("%d %b %Y") if day else None


def load_invoice(conn: Connection, business_id: int, invoice_id: int) -> dict:
    row = conn.execute(
        text("SELECT inv.id, inv.invoice_number, inv.status, inv.amount, inv.payment_method, inv.issued_at, "
             "inv.paid_at, inv.job_id, j.completed_at, "
             "c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.address AS c_address, c.area AS c_area "
             "FROM invoices inv "
             "JOIN jobs j ON j.id = inv.job_id AND j.business_id = inv.business_id "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE inv.business_id = :b AND inv.id = :id"),
        {"b": business_id, "id": invoice_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    return {
        "id": row["id"], "invoice_number": row["invoice_number"], "status": row["status"], "amount": row["amount"],
        "payment_method": row["payment_method"], "issued_at": row["issued_at"], "paid_at": row["paid_at"],
        "job_id": row["job_id"], "service_completed_at": row["completed_at"],
        "customer": {"id": row["c_id"], "name": row["c_name"], "phone": row["c_phone"],
                     "address": row["c_address"], "area": row["c_area"]},
        "items": items_for(conn, business_id, row["job_id"]),
        "business": load_business(conn, business_id),
    }


# --- creating an invoice from a completed job ---------------------------------------------------------------------

@job_invoice_router.post(
    "/{job_id}/invoice",
    status_code=201,
    response_model=InvoiceOut,
    summary="Make the bill for a completed job",
    description=(
        "Owner or staff. The job must be completed, and a job gets one invoice. The invoice takes the next "
        "number in your sequence (INV-00001, INV-00002, ...) and is unpaid until you record a payment."
    ),
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def create_invoice(job_id: JobId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    job = conn.execute(
        text("SELECT id, status, total_amount FROM jobs WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": job_id, "b": me.business_id},
    ).mappings().first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] != "completed":
        raise HTTPException(status_code=409, detail="Only a completed job can be invoiced.")
    if conn.execute(text("SELECT 1 FROM invoices WHERE job_id = :id AND business_id = :b"),
                    {"id": job_id, "b": me.business_id}).first():
        raise HTTPException(status_code=409, detail="This job already has an invoice.")

    # The row lock on the business makes parallel requests take turns; if anything below fails, the whole
    # transaction rolls back, including this increment, so numbers never skip.
    number = conn.execute(
        text("UPDATE businesses SET invoice_seq = invoice_seq + 1 WHERE id = :b RETURNING invoice_seq"),
        {"b": me.business_id},
    ).scalar_one()
    invoice_number = f"INV-{number:05d}"
    try:
        invoice_id = conn.execute(
            text("INSERT INTO invoices (business_id, job_id, invoice_number, amount) "
                 "VALUES (:b, :job, :number, :amount) RETURNING id"),
            {"b": me.business_id, "job": job_id, "number": invoice_number, "amount": job["total_amount"]},
        ).scalar_one()
    except IntegrityError:  # two requests raced for the same job
        raise HTTPException(status_code=409, detail="This job already has an invoice.")
    audit(conn, me.business_id, me.id, "invoice_created", client_ip(request), "invoice", invoice_id,
          {"number": invoice_number})
    create_payment_reminder(conn, me.business_id, job_id, reset=False)        # a gentle nudge if it stays unpaid (if turned on)
    return load_invoice(conn, me.business_id, invoice_id)


# --- reading ----------------------------------------------------------------------------------------------------

@router.get(
    "",
    response_model=list[InvoiceSummary],
    summary="List invoices",
    description=(
        "Owner or staff. Newest first. Filter by status (find who still owes money), by customer, by job (a job has at most "
        "one bill), or search the invoice number or customer name."
    ),
    responses={**OFFICE},
)
def list_invoices(
    status: Annotated[Status | None, Query(description="unpaid or paid")] = None,
    customer_id: Annotated[BigId | None, Query()] = None,
    job_id: Annotated[BigId | None, Query(description="The bill of this job (a job has at most one), or an empty list")] = None,
    q: Annotated[SafeText | None, Query(max_length=100, description="Part of an invoice number or customer name")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    pattern = like_pattern((q or "").strip())
    rows = conn.execute(
        text("SELECT inv.id, inv.invoice_number, inv.status, inv.amount, inv.issued_at, inv.paid_at, "
             "inv.payment_method, inv.job_id, c.name AS customer_name "
             "FROM invoices inv "
             "JOIN jobs j ON j.id = inv.job_id AND j.business_id = inv.business_id "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE inv.business_id = :b "
             "AND (CAST(:status AS text) IS NULL OR inv.status = :status) "
             "AND (CAST(:cust AS bigint) IS NULL OR c.id = :cust) "
             "AND (CAST(:job AS bigint) IS NULL OR inv.job_id = :job) "
             "AND (inv.invoice_number ILIKE :pat ESCAPE '\\' OR c.name ILIKE :pat ESCAPE '\\') "
             "ORDER BY inv.id DESC LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "status": status, "cust": customer_id, "job": job_id, "pat": pattern, "limit": limit, "offset": offset},
    ).mappings().all()
    return rows


@router.get(
    "/{invoice_id}",
    response_model=InvoiceOut,
    summary="Get one invoice",
    description="Owner or staff. Includes the customer, the services with their warranty end dates, and your business details.",
    responses={**OFFICE, **NOT_FOUND},
)
def get_invoice(invoice_id: InvoiceId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return load_invoice(conn, me.business_id, invoice_id)


def render_bill(invoice: dict) -> str:
    """The printable bill as an HTML page, from an invoice as returned by load_invoice. Pure: no database,
    so a sample bill can be rendered with made-up data (scripts/sample_bill.py)."""
    method_labels = {"cash": "Paid in cash", "upi": "Paid by UPI", "other": "Paid"}
    return _templates.get_template("bill.html").render(
        invoice=invoice, business=invoice["business"], customer=invoice["customer"],
        items=[{**i, "area_sqft": f"{i['area_sqft']:,.2f}"} for i in invoice["items"]],
        issued_on=_pretty(_local_date(invoice["issued_at"])),
        service_date=_pretty(_local_date(invoice["service_completed_at"])),
        paid_on=_pretty(_local_date(invoice["paid_at"])),
        method_label=method_labels.get(invoice["payment_method"], "Paid"),
        warranties=[{"service_name": i["service_name"], "warranty_months": i["warranty_months"],
                     "ends_on": _pretty(i["warranty_ends_on"])} for i in invoice["items"] if i["warranty_ends_on"]],
    )


@router.get(
    "/{invoice_id}/bill",
    response_class=HTMLResponse,
    summary="The printable bill",
    description=(
        "Owner or staff. A clean page for the customer: your details, the customer, the services with area, rate and "
        "amount, the total, paid or unpaid, a warranty table with end dates, and your terms. Open it in a browser and "
        "use Print, then Save as PDF. It never shows the technician or their pay."
    ),
    responses={**OFFICE, **NOT_FOUND, 200: {"content": {"text/html": {}}, "description": "The bill as a web page."}},
)
def bill(invoice_id: InvoiceId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    invoice = load_invoice(conn, me.business_id, invoice_id)
    html = render_bill(invoice)
    return HTMLResponse(
        html,
        headers={
            # The page needs no scripts, images, or outside resources, so forbid them all. Even if markup got
            # past the escaping, nothing could run.
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "Cache-Control": "no-store",  # a bill holds personal data: don't leave it in a shared cache
        },
    )


# --- payment ----------------------------------------------------------------------------------------------------

@router.post(
    "/{invoice_id}/pay",
    response_model=InvoiceOut,
    summary="Record a payment",
    description="Owner or staff. Marks the invoice paid by cash, UPI, or other. Pressing it twice is safe: the second press is refused.",
    responses={**OFFICE, **NOT_FOUND, **CONFLICT},
)
def pay(invoice_id: InvoiceId, body: PayIn, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    done = conn.execute(
        # One atomic statement: only an unpaid invoice can become paid, and only once.
        text("UPDATE invoices SET status = 'paid', paid_at = now(), payment_method = :method "
             "WHERE id = :id AND business_id = :b AND status = 'unpaid' RETURNING id"),
        {"id": invoice_id, "b": me.business_id, "method": body.payment_method},
    ).first()
    if done is None:
        load_invoice(conn, me.business_id, invoice_id)  # 404 if it doesn't exist
        raise HTTPException(status_code=409, detail="This invoice is already paid.")
    audit(conn, me.business_id, me.id, "invoice_paid", client_ip(request), "invoice", invoice_id,
          {"method": body.payment_method})
    result = load_invoice(conn, me.business_id, invoice_id)
    skip_pending(conn, me.business_id, result["job_id"], ["payment_due"], me.id)   # paid: no need to remind
    return result


@router.post(
    "/{invoice_id}/undo-payment",
    response_model=InvoiceOut,
    summary="Undo a payment recorded by mistake",
    description="Owner only. Puts the invoice back to unpaid. The undo is recorded in the audit log.",
    responses={**OWNER, **NOT_FOUND, **CONFLICT},
)
def undo_payment(invoice_id: InvoiceId, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    done = conn.execute(
        text("UPDATE invoices SET status = 'unpaid', paid_at = NULL, payment_method = NULL "
             "WHERE id = :id AND business_id = :b AND status = 'paid' RETURNING id"),
        {"id": invoice_id, "b": me.business_id},
    ).first()
    if done is None:
        load_invoice(conn, me.business_id, invoice_id)
        raise HTTPException(status_code=409, detail="This invoice is not paid.")
    audit(conn, me.business_id, me.id, "invoice_payment_undone", client_ip(request), "invoice", invoice_id)
    result = load_invoice(conn, me.business_id, invoice_id)
    create_payment_reminder(conn, me.business_id, result["job_id"], reset=True)   # unpaid again: remind again
    return result
