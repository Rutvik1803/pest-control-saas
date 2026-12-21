"""Changing your own password, and the owner resetting a team member's.

There is no email or SMS here, so a forgotten owner password is reset by the person running the server with
`python -m app.reset_password` (see docs/deployment.md). A team member's forgotten password is reset by the owner.
Every change ends other logins: a changed password must never leave an old session working.
"""
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, Field
from sqlalchemy import Connection, text

from app.auth import (
    NOT_LOGGED_IN,
    CurrentUser,
    ErrorOut,
    MessageOut,
    TenantDb,
    audit,
    client_ip,
    current_user,
    record_failed_login,
    require_role,
    require_same_origin,
    revoke_all_sessions,
    session_cookie,
)
from app.db import get_engine
from app.security import MIN_PASSWORD_LENGTH, burn_time, hash_password, hash_token, password_problem, verify_password

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(require_same_origin)])
team_router = APIRouter(prefix="/users", tags=["team"], dependencies=[Depends(require_same_origin)])

owner_only = require_role("owner")


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=200,
                              description=f"At least {MIN_PASSWORD_LENGTH} characters, and not an obvious one.")


class ResetPasswordIn(BaseModel):
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=200,
                              description="Tell it to the person privately. They can then change it themselves.")


@router.post(
    "/change-password",
    response_model=MessageOut,
    summary="Change my password",
    description=(
        "Any logged-in user. You must give your current password. All your other logins (other phones and computers) "
        "are ended, and this one stays. A wrong current password counts toward the same lockout as a wrong login."
    ),
    responses={
        **NOT_LOGGED_IN,
        400: {"model": ErrorOut, "description": "The current password is wrong (or the account is locked)."},
        422: {"model": ErrorOut, "description": "The new password is too short, too common, or the same as the old one."},
    },
)
def change_password(body: ChangePasswordIn, request: Request, me: CurrentUser = Depends(current_user),
                    token: str | None = Depends(session_cookie)):
    now = datetime.now(timezone.utc)
    ip = client_ip(request)
    problem = None
    # Like login: the failure counter is saved BEFORE the error is raised, or a thief with a stolen session could
    # guess the current password without limit.
    with get_engine().begin() as conn:
        user = conn.execute(
            text("SELECT password_hash, phone, locked_until FROM users WHERE id = :id AND is_active"), {"id": me.id}
        ).mappings().first()
        if user is None or (user["locked_until"] and user["locked_until"] > now):
            burn_time(body.current_password)
            problem = ("wrong", None)
        elif not verify_password(user["password_hash"], body.current_password):
            record_failed_login(conn, me.id, me.business_id, now, ip, "password_change_failed")
            problem = ("wrong", None)
        else:
            issue = password_problem(body.new_password, phone=user["phone"], current_password=body.current_password)
            if issue:
                problem = ("policy", issue)
            else:
                conn.execute(
                    text("UPDATE users SET password_hash = :h, password_changed_at = now(), failed_login_count = 0, "
                         "locked_until = NULL WHERE id = :id"),
                    {"h": hash_password(body.new_password), "id": me.id},
                )
                conn.execute(  # end every OTHER login; this one carries on
                    text("DELETE FROM sessions WHERE user_id = :u AND token_hash <> :h"),
                    {"u": me.id, "h": hash_token(token) if token else ""},
                )
                audit(conn, me.business_id, me.id, "password_changed", ip, "user", me.id)
    if problem and problem[0] == "wrong":
        raise HTTPException(status_code=400, detail="The current password is incorrect.")
    if problem:
        raise HTTPException(status_code=422, detail=problem[1])
    return {"status": "password changed"}


@team_router.post(
    "/{user_id}/reset-password",
    response_model=MessageOut,
    summary="Set a new password for a team member",
    description=(
        "Owner only, for a staff member or technician who forgot theirs. They are logged out everywhere and any lockout "
        "is cleared. Owners cannot be reset here: an owner changes their own password, and a locked-out owner asks "
        "whoever runs the server."
    ),
    responses={
        **NOT_LOGGED_IN,
        400: {"model": ErrorOut, "description": "That person is an owner."},
        403: {"model": ErrorOut, "description": "Only the owner can reset a team member's password."},
        404: {"model": ErrorOut, "description": "No such team member in your business."},
        422: {"model": ErrorOut, "description": "The password is too short, too common, or contains their phone number."},
    },
)
def reset_password(user_id: Annotated[int, Path(ge=1, le=2**63 - 1, description="Team member id")], body: ResetPasswordIn, request: Request, me: CurrentUser = Depends(owner_only),
                   conn: Connection = TenantDb):
    target = conn.execute(
        text("SELECT id, role, phone FROM users WHERE id = :id AND business_id = :b FOR UPDATE"),
        {"id": user_id, "b": me.business_id},
    ).mappings().first()
    if target is None:
        raise HTTPException(status_code=404, detail="Team member not found.")
    if target["role"] == "owner":
        raise HTTPException(status_code=400, detail="An owner changes their own password.")
    issue = password_problem(body.new_password, phone=target["phone"])
    if issue:
        raise HTTPException(status_code=422, detail=issue)
    conn.execute(
        text("UPDATE users SET password_hash = :h, password_changed_at = now(), failed_login_count = 0, locked_until = NULL "
             "WHERE id = :id AND business_id = :b"),
        {"h": hash_password(body.new_password), "id": user_id, "b": me.business_id},
    )
    revoke_all_sessions(conn, user_id)
    audit(conn, me.business_id, me.id, "password_reset", client_ip(request), "user", user_id)
    return {"status": "password reset"}
