"""Warranty lookup: "did we treat this house, and is it still covered?" Replaces recalling it from the diary.

One row per service on a completed job that carries a warranty. Search by name, phone, area or address; filter by
covered / expiring / expired. Owner and office staff only.
"""
import re
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin
from app.config import settings
from app.customers import like_pattern
from app.quotes import BigId
from app.timeutil import today_local
from app.validation import SafeText

router = APIRouter(prefix="/warranties", tags=["warranties"], dependencies=[Depends(require_same_origin)])
office = require_role("owner", "staff")



class WarrantyCustomer(BaseModel):
    id: int
    name: str
    phone: str
    address: str | None
    area: str | None


class WarrantyOut(BaseModel):
    customer: WarrantyCustomer
    job_id: int
    completed_at: date | None
    service_name: str
    area_sqft: Decimal
    warranty_months: int
    warranty_ends_on: date
    days_left: int
    status: Literal["active", "expiring", "expired"]


@router.get(
    "",
    response_model=list[WarrantyOut],
    summary="Is this house under warranty?",
    description=(
        "Owner or staff. Type part of a name, phone number (the last 4 digits work), area or address, and see every "
        "warranty that customer has, with how many days are left. `status=covered` shows warranties still running, "
        "`expiring` those ending within `expiring_within_days`, `expired` those that have ended. A negative `days_left` "
        "means it ended that many days ago."
    ),
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff can look up warranties."}},
)
def lookup(
    q: Annotated[SafeText | None, Query(max_length=100, description="Name, phone, area, or address")] = None,
    customer_id: Annotated[BigId | None, Query()] = None,
    status: Annotated[Literal["all", "covered", "expiring", "expired"], Query()] = "all",
    expiring_within_days: Annotated[int, Query(ge=1, le=365)] = 30,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(office),
    conn: Connection = TenantDb,
):
    term = (q or "").strip()
    rows = conn.execute(
        text("SELECT c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.address AS c_address, c.area AS c_area, "
             "j.id AS job_id, CAST(j.completed_at AT TIME ZONE :tz AS date) AS completed_on, s.name AS service_name, "
             "i.area_sqft, i.warranty_months, i.warranty_ends_on, "
             "(i.warranty_ends_on - CAST(:today AS date)) AS days_left, "
             "CASE WHEN i.warranty_ends_on < CAST(:today AS date) THEN 'expired' "
             "WHEN i.warranty_ends_on <= CAST(:today AS date) + CAST(:days AS integer) THEN 'expiring' ELSE 'active' END AS status "
             "FROM job_items i "
             "JOIN jobs j ON j.id = i.job_id AND j.business_id = i.business_id "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "JOIN services s ON s.id = i.service_id AND s.business_id = i.business_id "
             "WHERE i.business_id = :b AND i.warranty_ends_on IS NOT NULL "
             "AND (c.name ILIKE :pat ESCAPE '\\' OR c.area ILIKE :pat ESCAPE '\\' OR c.address ILIKE :pat ESCAPE '\\' "
             "     OR c.phone ILIKE :phone_pat ESCAPE '\\') "
             "AND (CAST(:cust AS bigint) IS NULL OR c.id = :cust) "
             "AND (:status = 'all' "
             "     OR (:status = 'covered' AND i.warranty_ends_on >= CAST(:today AS date)) "
             "     OR (:status = 'expiring' AND i.warranty_ends_on >= CAST(:today AS date) "
             "         AND i.warranty_ends_on <= CAST(:today AS date) + CAST(:days AS integer)) "
             "     OR (:status = 'expired' AND i.warranty_ends_on < CAST(:today AS date))) "
             "ORDER BY CASE WHEN :status = 'expiring' THEN i.warranty_ends_on END ASC, i.warranty_ends_on DESC, i.id "
             "LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "tz": settings.business_timezone,
         "today": today_local(), "days": expiring_within_days, "pat": like_pattern(term),
         "phone_pat": like_pattern(re.sub(r"[ \-]", "", term)), "cust": customer_id, "status": status,
         "limit": limit, "offset": offset},
    ).mappings().all()
    return [{"customer": {"id": r["c_id"], "name": r["c_name"], "phone": r["c_phone"], "address": r["c_address"], "area": r["c_area"]},
             "job_id": r["job_id"], "completed_at": r["completed_on"], "service_name": r["service_name"], "area_sqft": r["area_sqft"],
             "warranty_months": r["warranty_months"], "warranty_ends_on": r["warranty_ends_on"], "days_left": r["days_left"],
             "status": r["status"]} for r in rows]
