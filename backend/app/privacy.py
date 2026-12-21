"""A customer's right to see their data and to have it erased.

* Export (owner only): everything we hold about one customer as JSON: their details, jobs, bills, reminders, and the
  list of photos. Technician pay is not customer data and is left out.
* Erase (owner only): the customer keeps their id, so jobs and bills still add up, but their name, phone, address, area,
  and notes are replaced, their photos are deleted for good (the files too), the notes on their jobs are cleared, their
  pending reminders are skipped, and they are marked as opted out. It cannot be undone, and an erased customer cannot be
  edited or given new jobs.
Bills keep their number and amount. Whether tax rules oblige you to keep a customer's NAME on old bills is a question for
an accountant; erasing is the owner's decision, and it is recorded in the audit log.
"""
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, audit, client_ip, require_role, require_same_origin
from app.jobs import items_for
from app.photos import delete_photos_for_jobs
from app.reminder_rules import skip_pending_for_customer

router = APIRouter(prefix="/customers", tags=["privacy"], dependencies=[Depends(require_same_origin)])
owner_only = require_role("owner")

CustomerId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Customer id")]
OWNER = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the business owner."}, 404: {"model": ErrorOut, "description": "No such customer."}}


class ExportOut(BaseModel):
    exported_at: datetime
    customer: dict[str, Any]
    jobs: list[dict[str, Any]]
    invoices: list[dict[str, Any]]
    reminders: list[dict[str, Any]]
    photos: list[dict[str, Any]]


class ErasureIn(BaseModel):
    confirm: Literal["ERASE"] = Field(description='Type exactly "ERASE". This cannot be undone.')


class ErasureOut(BaseModel):
    customer_id: int
    jobs_cleared: int
    photos_deleted: int


def _plain(row: dict) -> dict:
    return {k: (str(v) if isinstance(v, Decimal) else v) for k, v in dict(row).items()}


@router.get(
    "/{customer_id}/export",
    response_model=ExportOut,
    summary="Everything we hold about a customer",
    description="Owner only. For answering a customer's request to see their data. Technician pay and photo files are not included (photos are listed).",
    responses={**OWNER},
)
def export_customer(customer_id: CustomerId, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    b = me.business_id
    customer = conn.execute(
        text("SELECT id, name, phone, address, area, notes, whatsapp_opt_out, created_at, anonymized_at FROM customers WHERE id = :id AND business_id = :b"),
        {"id": customer_id, "b": b}).mappings().first()
    if customer is None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    jobs = conn.execute(
        text("SELECT id, status, scheduled_date, completed_at, notes, completion_notes, total_amount, customer_confirmed, created_at "
             "FROM jobs WHERE customer_id = :c AND business_id = :b ORDER BY id"), {"c": customer_id, "b": b}).mappings().all()
    return {
        "exported_at": datetime.now().astimezone(),
        "customer": _plain(customer),
        "jobs": [{**_plain(j), "items": [_plain(i) for i in items_for(conn, b, j["id"])]} for j in jobs],
        "invoices": [_plain(r) for r in conn.execute(
            text("SELECT i.invoice_number, i.amount, i.status, i.payment_method, i.issued_at, i.paid_at, i.job_id FROM invoices i "
                 "JOIN jobs j ON j.id = i.job_id AND j.business_id = i.business_id WHERE j.customer_id = :c AND i.business_id = :b ORDER BY i.id"),
            {"c": customer_id, "b": b}).mappings().all()],
        "reminders": [_plain(r) for r in conn.execute(
            text("SELECT kind, due_on, status, sent_at, job_id FROM reminders WHERE customer_id = :c AND business_id = :b ORDER BY id"),
            {"c": customer_id, "b": b}).mappings().all()],
        "photos": [_plain(r) for r in conn.execute(
            text("SELECT p.id, p.job_id, p.created_at, p.size_bytes FROM job_photos p JOIN jobs j ON j.id = p.job_id AND j.business_id = p.business_id "
                 "WHERE j.customer_id = :c AND p.business_id = :b ORDER BY p.id"), {"c": customer_id, "b": b}).mappings().all()],
    }


@router.post(
    "/{customer_id}/erase",
    response_model=ErasureOut,
    summary="Erase a customer's personal data",
    description=(
        "Owner only. **Cannot be undone.** Replaces the customer's name, phone, address, area, and notes, deletes their photos "
        "(the files too), clears the notes on their jobs, skips their pending reminders, and marks them opted out. Jobs and bills "
        "stay, so your numbers still add up. Send `{\"confirm\": \"ERASE\"}` to proceed."
    ),
    responses={**OWNER, 409: {"model": ErrorOut, "description": "Already erased."}, 422: {"model": ErrorOut, "description": "Confirmation missing."}},
)
def erase_customer(customer_id: CustomerId, body: ErasureIn, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    b = me.business_id
    row = conn.execute(text("SELECT anonymized_at FROM customers WHERE id = :id AND business_id = :b FOR UPDATE"),
                       {"id": customer_id, "b": b}).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    if row["anonymized_at"] is not None:
        raise HTTPException(status_code=409, detail="This customer has already been erased.")
    job_ids = [r[0] for r in conn.execute(text("SELECT id FROM jobs WHERE customer_id = :c AND business_id = :b"), {"c": customer_id, "b": b}).all()]
    photos = delete_photos_for_jobs(conn, b, job_ids) if job_ids else 0
    conn.execute(text("UPDATE jobs SET notes = NULL, completion_notes = NULL WHERE customer_id = :c AND business_id = :b"), {"c": customer_id, "b": b})
    conn.execute(
        text("UPDATE customers SET name = :name, phone = '', address = NULL, area = NULL, notes = NULL, whatsapp_opt_out = true, "
             "anonymized_at = now() WHERE id = :id AND business_id = :b"),
        {"name": f"Erased customer #{customer_id}", "id": customer_id, "b": b})
    skip_pending_for_customer(conn, b, customer_id, me.id)
    audit(conn, b, me.id, "customer_erased", client_ip(request), "customer", customer_id, {"jobs": len(job_ids), "photos": photos})
    return {"customer_id": customer_id, "jobs_cleared": len(job_ids), "photos_deleted": photos}
