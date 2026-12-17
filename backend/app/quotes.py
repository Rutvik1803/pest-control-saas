"""The quote calculator: type the square feet, see the final price. Nothing is saved.

This replaces the calculator on the owner's phone. It uses the CURRENT price list. Money is exact
decimals, rounded to whole paise half-up per line, and the total is the sum of the rounded lines, so
it always adds up on the bill.
"""
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin
from app.money import MAX_TOTAL, Area, money

router = APIRouter(prefix="/quotes", tags=["quotes"], dependencies=[Depends(require_same_origin)])

office = require_role("owner", "staff")

BigId = Annotated[int, Field(ge=1, le=2**63 - 1)]


class QuoteLineIn(BaseModel):
    service_id: BigId = Field(examples=[1])
    area_sqft: Area = Field(examples=["1200"], description="Square feet. Up to 2 decimal places, at most 50,000.")


class QuoteIn(BaseModel):
    lines: list[QuoteLineIn] = Field(min_length=1, max_length=20, description="One line per service, for example drilling plus gel.")
    technician_id: BigId | None = Field(
        default=None,
        description="Owner only. Add a technician to also see their pay and what the business keeps.",
    )


class QuoteLineOut(BaseModel):
    service_id: int
    service_name: str
    area_sqft: Decimal
    rate_per_sqft: Decimal
    amount: Decimal
    warranty_months: int


class QuoteOut(BaseModel):
    lines: list[QuoteLineOut]
    total: Decimal = Field(description="What to tell the customer.")
    technician_cut: Decimal | None = Field(default=None, description="Owner only, and only if technician_id was sent.")
    owner_keeps: Decimal | None = Field(default=None, description="Owner only: total minus the technician's pay.")


def price_lines(conn: Connection, business_id: int, quote_lines: list[QuoteLineIn]) -> tuple[list[dict], Decimal]:
    """Price each line from the CURRENT price list. The single source of price maths: the calculator
    uses it, and so does creating a job, so a job can never disagree with the quote the owner saw."""
    wanted = sorted({line.service_id for line in quote_lines})
    found = {
        row["id"]: row
        for row in conn.execute(
            text("SELECT id, name, rate_per_sqft, warranty_months FROM services "
                 "WHERE business_id = :b AND is_active AND id = ANY(:ids)"),
            {"b": business_id, "ids": wanted},
        ).mappings()
    }

    lines, total = [], Decimal("0")
    for number, line in enumerate(quote_lines, start=1):
        service = found.get(line.service_id)
        if service is None:
            raise HTTPException(status_code=404, detail=f"Service not found (line {number}).")
        amount = money(line.area_sqft * service["rate_per_sqft"])
        total += amount
        lines.append({"service_id": service["id"], "service_name": service["name"],
                      "area_sqft": money(line.area_sqft), "rate_per_sqft": service["rate_per_sqft"],
                      "amount": amount, "warranty_months": service["warranty_months"]})

    if total > MAX_TOTAL:
        raise HTTPException(status_code=422, detail="The total is too large.")
    return lines, total


@router.post(
    "/calculate",
    response_model=QuoteOut,
    summary="Calculate the price",
    description=(
        "Owner or staff. Send the services and the square feet for each, and get the price per line and the "
        "total, using today's price list. Nothing is saved. Amounts are returned as text such as `\"3000.00\"` "
        "so no rounding error can creep in.\n\n"
        "The owner can also pass a `technician_id` to see that technician's pay and what the business keeps."
    ),
    responses={
        **NOT_LOGGED_IN,
        403: {"model": ErrorOut, "description": "Only the owner can include a technician's pay."},
        404: {"model": ErrorOut, "description": "A service or technician was not found in your business, or is switched off."},
        422: {"model": ErrorOut, "description": "A number is out of range, or the total is too large."},
    },
)
def calculate(body: QuoteIn, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    if body.technician_id is not None and me.role != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can see technician pay.")

    lines, total = price_lines(conn, me.business_id, body.lines)

    result = {"lines": lines, "total": total, "technician_cut": None, "owner_keeps": None}
    if body.technician_id is not None:
        tech = conn.execute(
            text("SELECT job_cut FROM users WHERE id = :id AND business_id = :b AND role = 'technician' AND is_active"),
            {"id": body.technician_id, "b": me.business_id},
        ).mappings().first()
        if tech is None:
            raise HTTPException(status_code=404, detail="Technician not found.")
        result["technician_cut"] = tech["job_cut"]
        result["owner_keeps"] = total - tech["job_cut"]
    return result
