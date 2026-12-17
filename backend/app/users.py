"""Team management: the owner adds staff and technicians, and switches their access on or off.

`users` has no row-level security (login must find a user before it knows the business), so EVERY
query here filters by the logged-in owner's business_id in the SQL itself. tests/test_users.py
proves that one business's owner cannot see or change another business's team.
"""
import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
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
    tenant_db,
)
from app.security import MIN_PASSWORD_LENGTH, hash_password
from app.validation import SafeText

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
    phone: str = Field(examples=["9876543210"], description="Digits only, optional leading +. This is their login id.")
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=200,
                          description=f"At least {MIN_PASSWORD_LENGTH} characters. Tell it to the person privately.")
    role: Literal["staff", "technician"]  # owners are never created through the API

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank.")
        return value

    @field_validator("phone", mode="before")
    @classmethod
    def clean_phone(cls, value):
        if not isinstance(value, str):
            raise ValueError("Phone must be text.")
        value = re.sub(r"[ \-]", "", value.strip())
        if not re.fullmatch(r"\+?[0-9]{5,15}", value):
            raise ValueError("Phone must be 5 to 15 digits, with an optional leading +.")
        return value


class TeamMemberOut(BaseModel):
    id: int
    name: str
    phone: str
    role: Literal["owner", "staff", "technician"]
    is_active: bool
    created_at: datetime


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
    conn: Connection = Depends(tenant_db),
):
    try:
        row = conn.execute(
            text("INSERT INTO users (business_id, name, phone, password_hash, role) "
                 "VALUES (:b, :n, :p, :h, :r) RETURNING id, name, phone, role, is_active, created_at"),
            {"b": me.business_id, "n": body.name, "p": body.phone,
             "h": hash_password(body.password), "r": body.role},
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
def list_members(me: CurrentUser = Depends(owner_only), conn: Connection = Depends(tenant_db)):
    rows = conn.execute(
        text("SELECT id, name, phone, role, is_active, created_at FROM users WHERE business_id = :b ORDER BY name, id"),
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
    conn: Connection = Depends(tenant_db),
):
    target = _find_member(conn, me, user_id)
    if target["id"] == me.id or target["role"] == "owner":
        raise HTTPException(status_code=400, detail="You cannot deactivate yourself or an owner.")
    row = conn.execute(
        text("UPDATE users SET is_active = false WHERE id = :id AND business_id = :b RETURNING id, name, phone, role, is_active, created_at"),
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
    conn: Connection = Depends(tenant_db),
):
    _find_member(conn, me, user_id)
    row = conn.execute(
        text("UPDATE users SET is_active = true, failed_login_count = 0, locked_until = NULL "
             "WHERE id = :id AND business_id = :b RETURNING id, name, phone, role, is_active, created_at"),
        {"id": user_id, "b": me.business_id},
    ).mappings().one()
    audit(conn, me.business_id, me.id, "user_reactivated", client_ip(request), "user", user_id)
    return row
