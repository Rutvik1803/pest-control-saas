"""Team management: the owner adds staff and technicians, and switches their access on or off.

`users` has no row-level security (login must find a user before it knows the business), so EVERY
query here filters by the logged-in owner's business_id in the SQL itself. tests/test_users.py
proves that one business's owner cannot see or change another business's team.
"""
from datetime import datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

from app.auth import (
    NOT_LOGGED_IN,
    CurrentUser,
    ErrorOut,
    audit,
    client_ip,
    require_role,
    require_same_origin,
    revoke_all_sessions,
    TenantDb,
)
from app.money import JobCut
from app.security import MIN_PASSWORD_LENGTH, hash_password, password_problem
from app.validation import Phone, SafeText

router = APIRouter(prefix="/users", tags=["team"], dependencies=[Depends(require_same_origin)])

# Defined once, so FastAPI runs the login lookup a single time per request.
owner_only = require_role("owner")

OWNER_ONLY_RESPONSES = {
    **NOT_LOGGED_IN,
    403: {"model": ErrorOut, "description": "Only the business owner can manage the team."},
}
NOT_FOUND = {404: {"model": ErrorOut, "description": "No such team member in your business."}}


class NewMemberIn(BaseModel):
    name: SafeText = Field(min_length=1, max_length=100, examples=["Ramesh Patel"])
    phone: Phone = Field(examples=["9876543210"], description="Digits only, optional leading +. This is their login id.")
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=200,
                          description=f"At least {MIN_PASSWORD_LENGTH} characters. Tell it to the person privately.")
    role: Literal["staff", "technician"]  # owners are never created through the API
    job_cut: JobCut = Field(default=Decimal("0"), examples=["500.00"],
                            description="Technicians only: this person's fixed pay per job. Each technician can have a different amount.")

    @model_validator(mode="after")
    def only_technicians_have_a_cut(self):
        if self.role != "technician" and self.job_cut != 0:
            raise ValueError("Only technicians have a per-job pay.")
        return self

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank.")
        return value


class TeamMemberOut(BaseModel):
    id: int
    name: str
    phone: str
    role: Literal["owner", "staff", "technician"]
    is_active: bool
    job_cut: Decimal
    created_at: datetime


class PayUpdate(BaseModel):
    job_cut: JobCut = Field(examples=["600.00"], description="The technician's new fixed pay per job.")


@router.post(
    "",
    status_code=201,
    response_model=TeamMemberOut,
    summary="Add a team member",
    description=(
        "Owner only. Creates a staff or technician login in your business. You choose their first "
        "password and tell it to them. Their phone number is their login id and must not already be "
        "in use anywhere in the system."
    ),
    responses={
        **OWNER_ONLY_RESPONSES,
        409: {"model": ErrorOut, "description": "That phone number already has an account."},
    },
)
def add_member(
    body: NewMemberIn,
    request: Request,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    issue = password_problem(body.password, phone=body.phone)
    if issue:
        raise HTTPException(status_code=422, detail=issue)
    try:
        row = conn.execute(
            text("INSERT INTO users (business_id, name, phone, password_hash, role, job_cut) "
                 "VALUES (:b, :n, :p, :h, :r, :cut) RETURNING id, name, phone, role, is_active, job_cut, created_at"),
            {"b": me.business_id, "n": body.name, "p": body.phone,
             "h": hash_password(body.password), "r": body.role, "cut": body.job_cut},
        ).mappings().one()
    except IntegrityError:  # phone is unique across the whole system
        raise HTTPException(status_code=409, detail="A user with this phone number already exists.")
    audit(conn, me.business_id, me.id, "user_created", client_ip(request), "user", row["id"])
    return row


@router.get(
    "",
    response_model=list[TeamMemberOut],
    summary="List my team",
    description="Owner only. Everyone in your business, including people whose access is switched off.",
    responses=OWNER_ONLY_RESPONSES,
)
def list_members(me: CurrentUser = Depends(owner_only), conn: Connection = TenantDb):
    rows = conn.execute(
        text("SELECT id, name, phone, role, is_active, job_cut, created_at FROM users WHERE business_id = :b ORDER BY name, id"),
        {"b": me.business_id},
    ).mappings().all()
    return rows


def _find_member(conn: Connection, me: CurrentUser, user_id: int):
    """Look a person up inside the owner's own business only. Another business's user looks identical
    to a user that doesn't exist, so ids cannot be probed."""
    row = conn.execute(
        text("SELECT id, role FROM users WHERE id = :id AND business_id = :b"),
        {"id": user_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Team member not found.")
    return row


@router.post(
    "/{user_id}/deactivate",
    response_model=TeamMemberOut,
    summary="Switch a team member's access off",
    description=(
        "Owner only. The person is logged out of every device at once and cannot log in again until "
        "reactivated. Use this when someone leaves. You cannot deactivate yourself or an owner."
    ),
    responses={**OWNER_ONLY_RESPONSES, **NOT_FOUND,
               400: {"model": ErrorOut, "description": "Cannot deactivate yourself or an owner."}},
)
def deactivate_member(
    user_id: int,
    request: Request,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    target = _find_member(conn, me, user_id)
    if target["id"] == me.id or target["role"] == "owner":
        raise HTTPException(status_code=400, detail="You cannot deactivate yourself or an owner.")
    row = conn.execute(
        text("UPDATE users SET is_active = false WHERE id = :id AND business_id = :b RETURNING id, name, phone, role, is_active, job_cut, created_at"),
        {"id": user_id, "b": me.business_id},
    ).mappings().one()
    revoke_all_sessions(conn, user_id)
    audit(conn, me.business_id, me.id, "user_deactivated", client_ip(request), "user", user_id)
    return row


@router.post(
    "/{user_id}/reactivate",
    response_model=TeamMemberOut,
    summary="Switch a team member's access back on",
    description=(
        "Owner only. Lets the person log in again. This also clears a lockout from too many wrong "
        "passwords, so it doubles as the way to unlock a team member."
    ),
    responses={**OWNER_ONLY_RESPONSES, **NOT_FOUND},
)
def reactivate_member(
    user_id: int,
    request: Request,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    _find_member(conn, me, user_id)
    row = conn.execute(
        text("UPDATE users SET is_active = true, failed_login_count = 0, locked_until = NULL "
             "WHERE id = :id AND business_id = :b RETURNING id, name, phone, role, is_active, job_cut, created_at"),
        {"id": user_id, "b": me.business_id},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "user_reactivated", client_ip(request), "user", user_id)
    return row


@router.patch(
    "/{user_id}/pay",
    response_model=TeamMemberOut,
    summary="Set a technician's pay per job",
    description=(
        "Owner only. Each technician has their own fixed pay per job. The new amount is used for jobs "
        "assigned from now on. Jobs already created keep the amount they were given."
    ),
    responses={**OWNER_ONLY_RESPONSES, **NOT_FOUND,
               400: {"model": ErrorOut, "description": "Only technicians have a per-job pay."}},
)
def set_pay(
    user_id: int,
    body: PayUpdate,
    request: Request,
    me: CurrentUser = Depends(owner_only),
    conn: Connection = TenantDb,
):
    target = conn.execute(
        text("SELECT id, role, job_cut FROM users WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": user_id, "b": me.business_id},
    ).mappings().first()
    if target is None:
        raise HTTPException(status_code=404, detail="Team member not found.")
    if target["role"] != "technician":
        raise HTTPException(status_code=400, detail="Only technicians have a per-job pay.")
    row = conn.execute(
        text("UPDATE users SET job_cut = :cut WHERE id = :id AND business_id = :b "
             "RETURNING id, name, phone, role, is_active, job_cut, created_at"),
        {"cut": body.job_cut, "id": user_id, "b": me.business_id},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "technician_pay_changed", client_ip(request), "user", user_id,
          {"from": str(target["job_cut"]), "to": str(body.job_cut)})
    return row
