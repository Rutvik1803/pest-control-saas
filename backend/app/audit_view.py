"""The audit log, for the owner: who did what, and when. Read only: nothing here can change or delete a record."""
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin
from app.config import settings
from app.quotes import BigId
from app.validation import SafeText

router = APIRouter(prefix="/audit", tags=["audit log"], dependencies=[Depends(require_same_origin)])
owner_only = require_role("owner")


class WhoOut(BaseModel):
    id: int
    name: str


class AuditOut(BaseModel):
    id: int
    created_at: datetime
    action: str
    entity: str | None
    entity_id: int | None
    detail: dict
    ip: str | None
    user: WhoOut | None


@router.get(
    "",
    response_model=list[AuditOut],
    summary="Who did what",
    description=(
        "Owner only. Newest first. Filter by action (for example `login_failed`, `invoice_paid`, `technician_paid`, "
        "`account_locked`), by what it was about, by person, or by date. Passwords and secrets are never recorded."
    ),
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner can read the audit log."}},
)
def read_audit(
    action: Annotated[SafeText | None, Query(max_length=60)] = None,
    entity: Annotated[SafeText | None, Query(max_length=40)] = None,
    entity_id: Annotated[BigId | None, Query()] = None,
    user_id: Annotated[BigId | None, Query()] = None,
    date_from: Annotated[date | None, Query(description="From this day (inclusive), in the business time zone")] = None,
    date_to: Annotated[date | None, Query(description="Up to this day (inclusive)")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    rows = conn.execute(
        text("SELECT a.id, a.created_at, a.action, a.entity, a.entity_id, a.detail, host(a.ip) AS ip, "
             "u.id AS user_id, u.name AS user_name FROM audit_log a "
             "LEFT JOIN users u ON u.id = a.user_id AND u.business_id = a.business_id "
             "WHERE a.business_id = :b "
             "AND (CAST(:action AS text) IS NULL OR a.action = :action) "
             "AND (CAST(:entity AS text) IS NULL OR a.entity = :entity) "
             "AND (CAST(:entity_id AS bigint) IS NULL OR a.entity_id = :entity_id) "
             "AND (CAST(:user_id AS bigint) IS NULL OR a.user_id = :user_id) "
             "AND (CAST(:date_from AS date) IS NULL OR CAST(a.created_at AT TIME ZONE :tz AS date) >= :date_from) "
             "AND (CAST(:date_to AS date) IS NULL OR CAST(a.created_at AT TIME ZONE :tz AS date) <= :date_to) "
             "ORDER BY a.id DESC LIMIT :limit OFFSET :offset"),
        {"b": me.business_id, "action": action, "entity": entity, "entity_id": entity_id, "user_id": user_id,
         "date_from": date_from, "date_to": date_to, "tz": settings.business_timezone, "limit": limit, "offset": offset},
    ).mappings().all()
    return [{"id": r["id"], "created_at": r["created_at"], "action": r["action"], "entity": r["entity"], "entity_id": r["entity_id"],
             "detail": r["detail"] or {}, "ip": r["ip"],
             "user": {"id": r["user_id"], "name": r["user_name"]} if r["user_id"] is not None else None} for r in rows]
