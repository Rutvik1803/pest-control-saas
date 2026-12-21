"""Customers: create, search, view, and edit. Replaces the paper diary.

Every query filters by the logged-in user's business_id AND the table has row-level security, so there
are two independent layers keeping one business's customers away from another. There is deliberately
no delete endpoint in v1: customers carry job and warranty history, and real deletion needs a privacy
design (India's data protection law). See docs/security.md.
"""
import re
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import Connection, text

from app.auth import (
    NOT_LOGGED_IN,
    CurrentUser,
    ErrorOut,
    audit,
    client_ip,
    require_role,
    require_same_origin,
    TenantDb,
)
from app.reminder_rules import skip_pending_for_customer
from app.validation import Phone, SafeText

router = APIRouter(prefix="/customers", tags=["customers"], dependencies=[Depends(require_same_origin)])

# Owners and office staff manage customers. Technicians will see only the customers of their own jobs.
office = require_role("owner", "staff")

RESPONSES = {
    **NOT_LOGGED_IN,
    403: {"model": ErrorOut, "description": "Only the owner and office staff can manage customers."},
}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such customer in your business."}}

CustomerId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Customer id")]


def _clean_optional(value: str | None) -> str | None:
    """Trim spaces; an empty or blank value means 'nothing' and is stored as null."""
    if value is None:
        return None
    value = value.strip()
    return value or None


class CustomerBase(BaseModel):
    @field_validator("address", "area", "notes", check_fields=False)
    @classmethod
    def tidy(cls, value):
        return _clean_optional(value)

    @field_validator("name", check_fields=False)
    @classmethod
    def name_not_blank(cls, value):
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank.")
        return value


class CustomerIn(CustomerBase):
    name: SafeText = Field(min_length=1, max_length=100, examples=["Mehul Shah"])
    phone: Phone = Field(examples=["9876543210"], description="Digits only. Spaces and dashes are removed.")
    address: SafeText | None = Field(default=None, max_length=500, examples=["12, Shyamal Society, Satellite"])
    area: SafeText | None = Field(default=None, max_length=100, examples=["Satellite"],
                                  description="Neighbourhood. Searchable.")
    notes: SafeText | None = Field(default=None, max_length=2000)
    whatsapp_opt_out: bool = Field(default=False, description="true = this customer said STOP: they get no WhatsApp reminders.")


class CustomerUpdate(CustomerBase):
    """Send only the fields you want to change. Send null for address, area, or notes to clear them."""

    name: SafeText | None = Field(default=None, min_length=1, max_length=100)
    phone: Phone | None = None
    address: SafeText | None = Field(default=None, max_length=500)
    area: SafeText | None = Field(default=None, max_length=100)
    notes: SafeText | None = Field(default=None, max_length=2000)
    whatsapp_opt_out: bool | None = Field(default=None, description="true = no more WhatsApp reminders for this customer.")

    @model_validator(mode="after")
    def at_least_one_valid_change(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to update.")
        for required in ("name", "phone", "whatsapp_opt_out"):
            if required in self.model_fields_set and getattr(self, required) is None:
                raise ValueError(f"{required} cannot be cleared.")
        return self


class CustomerOut(BaseModel):
    id: int
    name: str
    phone: str
    address: str | None
    area: str | None
    notes: str | None
    whatsapp_opt_out: bool
    created_at: datetime


def like_pattern(search: str) -> str:
    """A 'contains' pattern in which % and _ are plain characters, so searching for '100%' finds
    '100%' and a lone '%' doesn't match everyone."""
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


@router.post(
    "",
    status_code=201,
    response_model=CustomerOut,
    summary="Add a customer",
    description="Owner or staff. The customer is created in your own business.",
    responses={**RESPONSES},
)
def add_customer(
    body: CustomerIn,
    request: Request,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    row = conn.execute(
        text("INSERT INTO customers (business_id, name, phone, address, area, notes, whatsapp_opt_out) "
             "VALUES (:b, :name, :phone, :address, :area, :notes, :whatsapp_opt_out) "
             "RETURNING id, name, phone, address, area, notes, whatsapp_opt_out, created_at"),
        {"b": me.business_id, **body.model_dump()},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "customer_created", client_ip(request), "customer", row["id"])
    return row


@router.get(
    "",
    response_model=list[CustomerOut],
    summary="Search customers",
    description=(
        "Owner or staff. Without `q`, lists customers A to Z. With `q`, finds customers whose name or "
        "area contains the text, or whose phone contains the digits (so the last 4 digits work). "
        "Ignores upper/lower case. Use `limit` and `offset` to page through results."
    ),
    responses={**RESPONSES},
)
def search_customers(
    q: Annotated[SafeText | None, Query(max_length=100, description="Name, area, or part of a phone number")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    term = (q or "").strip()
    rows = conn.execute(
        text("SELECT id, name, phone, address, area, notes, whatsapp_opt_out, created_at FROM customers "
             "WHERE business_id = :b "
             "AND (name ILIKE :pat ESCAPE '\\' OR area ILIKE :pat ESCAPE '\\' OR phone ILIKE :phone_pat ESCAPE '\\') "
             "ORDER BY name, id LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "pat": like_pattern(term),
         "phone_pat": like_pattern(re.sub(r"[ \-]", "", term)), "limit": limit, "offset": offset},
    ).mappings().all()
    return rows


@router.get(
    "/{customer_id}",
    response_model=CustomerOut,
    summary="Get one customer",
    description="Owner or staff.",
    responses={**RESPONSES, **NOT_FOUND},
)
def get_customer(customer_id: CustomerId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    row = conn.execute(
        text("SELECT id, name, phone, address, area, notes, whatsapp_opt_out, created_at FROM customers "
             "WHERE id = :id AND business_id = :b"),
        {"id": customer_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Customer not found.")
    return row


@router.patch(
    "/{customer_id}",
    response_model=CustomerOut,
    summary="Edit a customer",
    description="Owner or staff. Send only the fields to change. Send null for address, area, or notes to clear them.",
    responses={**RESPONSES, **NOT_FOUND},
)
def edit_customer(
    customer_id: CustomerId,
    body: CustomerUpdate,
    request: Request,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    changed = body.model_fields_set
    values = body.model_dump()
    row = conn.execute(
        # One fixed statement: each CASE keeps the old value unless that field was sent.
        text("UPDATE customers SET "
             "name = CASE WHEN :set_name THEN :name ELSE name END, "
             "phone = CASE WHEN :set_phone THEN :phone ELSE phone END, "
             "address = CASE WHEN :set_address THEN :address ELSE address END, "
             "area = CASE WHEN :set_area THEN :area ELSE area END, "
             "notes = CASE WHEN :set_notes THEN :notes ELSE notes END, "
             "whatsapp_opt_out = CASE WHEN :set_whatsapp_opt_out THEN :whatsapp_opt_out ELSE whatsapp_opt_out END "
             "WHERE id = :id AND business_id = :b AND anonymized_at IS NULL "
             "RETURNING id, name, phone, address, area, notes, whatsapp_opt_out, created_at"),
        {"id": customer_id, "b": me.business_id, **values,
         **{f"set_{field}": field in changed for field in ("name", "phone", "address", "area", "notes", "whatsapp_opt_out")}},
    ).mappings().first()
    if row is None:
        erased = conn.execute(text("SELECT 1 FROM customers WHERE id = :id AND business_id = :b"), {"id": customer_id, "b": me.business_id}).first()
        if erased:
            raise HTTPException(status_code=409, detail="This customer's data was erased and cannot be edited.")
        raise HTTPException(status_code=404, detail="Customer not found.")
    if "whatsapp_opt_out" in changed and row["whatsapp_opt_out"]:
        skip_pending_for_customer(conn, me.business_id, customer_id, me.id)  # they said STOP: nothing more goes out
    audit(conn, me.business_id, me.id, "customer_updated", client_ip(request), "customer", customer_id)
    return row
