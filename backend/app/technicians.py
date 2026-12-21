"""Who a job can be given to: the names of the business's active technicians, for the office.

The full team list (`GET /users`) is the owner's: it carries phone numbers and what each technician is paid. The office
(owner and staff) schedules jobs, so it needs to pick a technician, but must never see their pay. This is that
smaller list: an id and a name, nothing else.
"""
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin

router = APIRouter(prefix="/technicians", tags=["team"], dependencies=[Depends(require_same_origin)])
office = require_role("owner", "staff")


class TechnicianOut(BaseModel):
    id: int
    name: str


@router.get(
    "",
    response_model=list[TechnicianOut],
    summary="Technicians a job can be given to",
    description=(
        "Owner or staff. The active technicians of your business, A to Z, as an id and a name only: no phone number "
        "and no pay (the owner's team list has those). Use it to choose who does a job."
    ),
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff schedule jobs."}},
)
def list_technicians(me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    # `users` has no row-level security (login must find a user before a business is known), so this filter is the
    # only thing keeping other businesses' technicians out. A test removes it to prove that.
    return conn.execute(
        text("SELECT id, name FROM users WHERE business_id = :b AND role = 'technician' AND is_active ORDER BY name, id"),
        {"b": me.business_id},
    ).mappings().all()
