"""The business's own details, printed on every bill: name, phone, address, UPI id, and warranty terms.

The owner sets them once. Staff can read them. There is no business id in any URL: you can only ever
read or change the business you are logged in to, so there is nothing to tamper with.
"""
import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request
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
from app.validation import Phone, SafeText

router = APIRouter(prefix="/business", tags=["business"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")
office = require_role("owner", "staff")

UPI_ID = re.compile(r"[A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,64}")


class BusinessOut(BaseModel):
    name: str
    phone: str | None
    address: str | None
    upi_id: str | None
    warranty_terms: str | None


class BusinessUpdate(BaseModel):
    """Send only what changes. Send null for phone, address, upi_id, or warranty_terms to clear them."""

    name: SafeText | None = Field(default=None, min_length=1, max_length=100, examples=["Shah Pest Control"])
    phone: Phone | None = Field(default=None, examples=["9876543210"])
    address: SafeText | None = Field(default=None, max_length=300)
    upi_id: SafeText | None = Field(default=None, max_length=100, examples=["shahpest@okaxis"],
                                    description="Printed on the bill so customers can pay by UPI.")
    warranty_terms: SafeText | None = Field(default=None, max_length=1000,
                                            description="Printed on every bill, for example what the warranty does and doesn't cover.")

    @field_validator("name", "address", "warranty_terms", mode="after")
    @classmethod
    def tidy(cls, value):
        return value.strip() or None if value is not None else None

    @field_validator("upi_id", mode="after")
    @classmethod
    def valid_upi(cls, value):
        if value is None:
            return None
        value = value.strip()
        if not UPI_ID.fullmatch(value):
            raise ValueError("A UPI id looks like name@bank.")
        return value

    @model_validator(mode="after")
    def valid_change(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to update.")
        if "name" in self.model_fields_set and not self.name:
            raise ValueError("The business name cannot be cleared.")
        return self


def _out(row) -> dict:
    settings = row["settings"] or {}
    return {"name": row["name"], "phone": settings.get("phone"), "address": settings.get("address"),
            "upi_id": settings.get("upi_id"), "warranty_terms": settings.get("warranty_terms")}


def load_business(conn: Connection, business_id: int) -> dict:
    row = conn.execute(text("SELECT name, settings FROM businesses WHERE id = :b"), {"b": business_id}).mappings().one()
    return _out(row)


@router.get(
    "",
    response_model=BusinessOut,
    summary="Show my business details",
    description="Owner or staff. These are printed on every bill.",
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Technicians cannot see this."}},
)
def get_business(me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return load_business(conn, me.business_id)


@router.patch(
    "",
    response_model=BusinessOut,
    summary="Change my business details",
    description=("Owner only. Send only the fields to change. Bills, service reports and payout receipts read these details "
                 "when they are opened, so a change shows on older ones too. WhatsApp reminders use the new name from then on."),
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner can change these."}},
)
def update_business(body: BusinessUpdate, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    sent = body.model_fields_set
    patch = {field: getattr(body, field) for field in ("phone", "address", "upi_id", "warranty_terms") if field in sent}
    row = conn.execute(
        # name is a real column; everything else is merged into the settings document. One fixed statement.
        text("UPDATE businesses SET name = CASE WHEN :set_name THEN :name ELSE name END, "
             "settings = settings || CAST(:patch AS jsonb) WHERE id = :b RETURNING name, settings"),
        {"b": me.business_id, "set_name": "name" in sent, "name": body.name, "patch": json.dumps(patch)},
    ).mappings().first()
    if row is None:  # cannot happen for a logged-in user; fail safe
        raise HTTPException(status_code=404, detail="Business not found.")
    audit(conn, me.business_id, me.id, "business_updated", client_ip(request), "business", me.business_id,
          {"fields": sorted(sent)})
    return _out(row)
