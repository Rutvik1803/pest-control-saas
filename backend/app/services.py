"""The price list: the services the business sells, each with its own rate per square foot.

The owner changes rates whenever prices change. Staff can see the list (they quote customers).
Technicians cannot see prices at all. A rate change only affects quotes made from now on, because a
quote will COPY the rate when it is made (see job_items), so old quotes and bills never change.
No delete: a service that is no longer sold is switched off, which keeps old jobs readable.
"""
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, field_validator, model_validator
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
from app.money import Rate
from app.validation import SafeText

router = APIRouter(prefix="/services", tags=["price list"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")
office = require_role("owner", "staff")

ServiceId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Service id")]
PestType = Literal["cockroach", "termite", "rodent", "other"]

OWNER_ONLY = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the business owner can change prices."}}
OFFICE_ONLY = {**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Prices are visible to the owner and office staff only."}}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such service in your business."}}
DUPLICATE = {409: {"model": ErrorOut, "description": "You already have a service with that name."}}


class ServiceIn(BaseModel):
    name: SafeText = Field(min_length=1, max_length=100, examples=["Cockroach - drilling treatment"])
    pest_type: PestType
    rate_per_sqft: Rate = Field(examples=["2.50"], description="Price per square foot, in rupees. Up to 2 decimal places.")
    warranty_months: int = Field(default=0, ge=0, le=120, examples=[24])

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank.")
        return value


class ServiceUpdate(BaseModel):
    """Send only what changes. A new rate applies to quotes made from now on."""

    name: SafeText | None = Field(default=None, min_length=1, max_length=100)
    pest_type: PestType | None = None
    rate_per_sqft: Rate | None = None
    warranty_months: int | None = Field(default=None, ge=0, le=120)
    is_active: bool | None = Field(default=None, description="false = no longer sold; it disappears from the list and from quotes.")

    @model_validator(mode="after")
    def valid_change(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to update.")
        for field in self.model_fields_set:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be cleared.")
        if self.name is not None and not self.name.strip():
            raise ValueError("Name cannot be blank.")
        return self


class ServiceOut(BaseModel):
    id: int
    name: str
    pest_type: PestType
    rate_per_sqft: Decimal
    warranty_months: int
    is_active: bool


@router.post(
    "",
    status_code=201,
    response_model=ServiceOut,
    summary="Add a service to the price list",
    description="Owner only. For example: name 'Cockroach - drilling treatment', rate 2.50 per sq ft, warranty 24 months.",
    responses={**OWNER_ONLY, **DUPLICATE},
)
def add_service(body: ServiceIn, request: Request, me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    try:
        row = conn.execute(
            text("INSERT INTO services (business_id, name, pest_type, rate_per_sqft, warranty_months) "
                 "VALUES (:b, :name, :pest, :rate, :warranty) "
                 "RETURNING id, name, pest_type, rate_per_sqft, warranty_months, is_active"),
            {"b": me.business_id, "name": body.name, "pest": body.pest_type,
             "rate": body.rate_per_sqft, "warranty": body.warranty_months},
        ).mappings().one()
    except IntegrityError:
        raise HTTPException(status_code=409, detail="You already have a service with that name.")
    audit(conn, me.business_id, me.id, "service_created", client_ip(request), "service", row["id"],
          {"rate": str(row["rate_per_sqft"])})
    return row


@router.get(
    "",
    response_model=list[ServiceOut],
    summary="Show the price list",
    description="Owner or staff. Services that are switched off are hidden unless you ask for them.",
    responses={**OFFICE_ONLY},
)
def list_services(
    include_inactive: Annotated[bool, Query(description="Also show services that are switched off")] = False,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    return conn.execute(
        text("SELECT id, name, pest_type, rate_per_sqft, warranty_months, is_active FROM services "
             "WHERE business_id = :b AND (is_active OR :all) ORDER BY name, id"),
        {"b": me.business_id, "all": include_inactive},
    ).mappings().all()


@router.patch(
    "/{service_id}",
    response_model=ServiceOut,
    summary="Change a service or its price",
    description=(
        "Owner only. Send only the fields to change. A new rate applies to quotes made from now on; "
        "quotes and jobs that already exist keep the rate they were made with. Every rate change is recorded."
    ),
    responses={**OWNER_ONLY, **NOT_FOUND, **DUPLICATE},
)
def change_service(
    service_id: ServiceId,
    body: ServiceUpdate,
    request: Request,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    old = conn.execute(
        text("SELECT rate_per_sqft FROM services WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": service_id, "b": me.business_id},
    ).mappings().first()
    if old is None:
        raise HTTPException(status_code=404, detail="Service not found.")

    sent = body.model_fields_set
    values = body.model_dump()
    try:
        row = conn.execute(
            # One fixed statement: each CASE keeps the old value unless that field was sent.
            text("UPDATE services SET "
                 "name = CASE WHEN :set_name THEN :name ELSE name END, "
                 "pest_type = CASE WHEN :set_pest_type THEN :pest_type ELSE pest_type END, "
                 "rate_per_sqft = CASE WHEN :set_rate THEN :rate_per_sqft ELSE rate_per_sqft END, "
                 "warranty_months = CASE WHEN :set_warranty THEN :warranty_months ELSE warranty_months END, "
                 "is_active = CASE WHEN :set_active THEN :is_active ELSE is_active END "
                 "WHERE id = :id AND business_id = :b "
                 "RETURNING id, name, pest_type, rate_per_sqft, warranty_months, is_active"),
            {"id": service_id, "b": me.business_id, **values,
             "set_name": "name" in sent, "set_pest_type": "pest_type" in sent, "set_rate": "rate_per_sqft" in sent,
             "set_warranty": "warranty_months" in sent, "set_active": "is_active" in sent},
        ).mappings().one()
    except IntegrityError:
        raise HTTPException(status_code=409, detail="You already have a service with that name.")

    if row["rate_per_sqft"] != old["rate_per_sqft"]:
        audit(conn, me.business_id, me.id, "service_rate_changed", client_ip(request), "service", service_id,
              {"from": str(old["rate_per_sqft"]), "to": str(row["rate_per_sqft"])})
    else:
        audit(conn, me.business_id, me.id, "service_updated", client_ip(request), "service", service_id)
    return row
