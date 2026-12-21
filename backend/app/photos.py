"""Photos on a job: before and after pictures taken on site.

Who may do what:
  * a technician adds photos to THEIR OWN job (while it is scheduled or after it is completed) and sees only those;
  * the office (owner and staff) can add, see, and delete photos on any job in their business;
  * a photo is only ever served after a login and an access check, never from a public link.
See app/images.py for how an upload is made safe, and app/storage.py for where the files live.
"""
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Request, Response, UploadFile
from fastapi.responses import Response as RawResponse
from pydantic import BaseModel
from sqlalchemy import Connection, text

from app import storage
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
from app.config import settings
from app.images import BadImage, process
from app.jobs import JobId

router = APIRouter(tags=["job photos"], dependencies=[Depends(require_same_origin)])

office = require_role("owner", "staff")
technician_only = require_role("technician")
anyone = require_role("owner", "staff", "technician")

PhotoId = Annotated[int, Path(ge=1, le=2**63 - 1, description="Photo id")]

UPLOAD_ERRORS = {
    **NOT_LOGGED_IN,
    403: {"model": ErrorOut, "description": "Not allowed for your role."},
    404: {"model": ErrorOut, "description": "No such job (or not yours)."},
    409: {"model": ErrorOut, "description": "The job cannot take photos now, or it already has the maximum."},
    413: {"model": ErrorOut, "description": "The photo is too large."},
    422: {"model": ErrorOut, "description": "The file is not a valid JPEG, PNG, or WebP photo."},
}


class PhotoOut(BaseModel):
    id: int
    job_id: int
    created_at: datetime
    uploaded_by_name: str | None
    width: int | None
    height: int | None
    size_bytes: int
    url: str


def _out(row) -> dict:
    return {"id": row["id"], "job_id": row["job_id"], "created_at": row["created_at"], "uploaded_by_name": row["uploaded_by_name"],
            "width": row["width"], "height": row["height"], "size_bytes": row["size_bytes"], "url": f"/photos/{row['id']}"}


def _add(conn: Connection, me: CurrentUser, request: Request, job_id: int, upload: UploadFile, only_technician: int | None) -> dict:
    job = conn.execute(
        # Locking the job makes simultaneous uploads take turns, so the per-job maximum cannot be beaten by racing.
        text("SELECT status FROM jobs WHERE id = :id AND business_id = :b "
             "AND (CAST(:tech AS bigint) IS NULL OR technician_id = :tech) FOR UPDATE"),
        {"id": job_id, "b": me.business_id, "tech": only_technician},
    ).mappings().first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] not in ("scheduled", "completed"):
        raise HTTPException(status_code=409, detail="Photos can only be added to a scheduled or completed job.")
    count = conn.execute(text("SELECT count(*) FROM job_photos WHERE job_id = :id AND business_id = :b"),
                         {"id": job_id, "b": me.business_id}).scalar_one()
    if count >= settings.max_photos_per_job:
        raise HTTPException(status_code=409, detail=f"A job can have at most {settings.max_photos_per_job} photos.")

    data = upload.file.read(settings.max_photo_bytes + 1)  # never read more than the limit
    if len(data) > settings.max_photo_bytes:
        raise HTTPException(status_code=413, detail="The photo is too large.")
    try:
        jpeg, width, height = process(data)
    except BadImage as problem:
        raise HTTPException(status_code=422, detail=str(problem))

    key = storage.new_key(me.business_id)
    photo_id = conn.execute(
        text("INSERT INTO job_photos (business_id, job_id, storage_key, uploaded_by, size_bytes, width, height) "
             "VALUES (:b, :job, :key, :me, :size, :w, :h) RETURNING id"),
        {"b": me.business_id, "job": job_id, "key": key, "me": me.id, "size": len(jpeg), "w": width, "h": height},
    ).scalar_one()
    storage.write(key, jpeg)  # if this fails the whole request is rolled back, so no row points at a missing file
    audit(conn, me.business_id, me.id, "photo_added", client_ip(request), "photo", photo_id, {"job": job_id})
    return _fetch(conn, me.business_id, photo_id)


def _fetch(conn: Connection, business_id: int, photo_id: int) -> dict:
    row = conn.execute(
        text("SELECT p.id, p.job_id, p.created_at, p.width, p.height, p.size_bytes, u.name AS uploaded_by_name "
             "FROM job_photos p LEFT JOIN users u ON u.id = p.uploaded_by AND u.business_id = p.business_id "
             "WHERE p.id = :id AND p.business_id = :b"),
        {"id": photo_id, "b": business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return _out(row)


def _list(conn: Connection, me: CurrentUser, job_id: int, only_technician: int | None) -> list[dict]:
    job = conn.execute(
        text("SELECT 1 FROM jobs WHERE id = :id AND business_id = :b AND (CAST(:tech AS bigint) IS NULL OR technician_id = :tech)"),
        {"id": job_id, "b": me.business_id, "tech": only_technician},
    ).first()
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    rows = conn.execute(
        text("SELECT p.id, p.job_id, p.created_at, p.width, p.height, p.size_bytes, u.name AS uploaded_by_name "
             "FROM job_photos p LEFT JOIN users u ON u.id = p.uploaded_by AND u.business_id = p.business_id "
             "WHERE p.job_id = :id AND p.business_id = :b ORDER BY p.id"),
        {"id": job_id, "b": me.business_id},
    ).mappings().all()
    return [_out(r) for r in rows]


def delete_photos_for_jobs(conn: Connection, business_id: int, job_ids: list[int]) -> int:
    """Remove every photo (row and file) on these jobs. Used when a customer is erased."""
    rows = conn.execute(
        text("DELETE FROM job_photos WHERE business_id = :b AND job_id = ANY(:ids) RETURNING storage_key"),
        {"b": business_id, "ids": job_ids},
    ).all()
    for (key,) in rows:
        storage.delete(key)
    return len(rows)


@router.post("/jobs/{job_id}/photos", status_code=201, response_model=PhotoOut, tags=["job photos"],
             summary="Add a photo to a job (office)",
             description="Owner or staff. Send the photo as a multipart form field named `file` (JPEG, PNG, or WebP). It is checked, "
                         "re-saved as a clean JPEG (location and other hidden data removed), and stored privately.",
             responses=UPLOAD_ERRORS)
def add_photo_office(job_id: JobId, request: Request, file: UploadFile = File(...), me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _add(conn, me, request, job_id, file, only_technician=None)


@router.post("/my/jobs/{job_id}/photos", status_code=201, response_model=PhotoOut, tags=["my jobs (technician)"],
             summary="Add a photo to my job",
             description="Technician only, for a job assigned to you that is scheduled or completed. Send the photo as a multipart "
                         "form field named `file` (JPEG, PNG, or WebP).",
             responses=UPLOAD_ERRORS)
def add_photo_mine(job_id: JobId, request: Request, file: UploadFile = File(...), me: CurrentUser = Depends(technician_only), conn: Connection = TenantDb):
    return _add(conn, me, request, job_id, file, only_technician=me.id)


@router.get("/jobs/{job_id}/photos", response_model=list[PhotoOut], summary="Photos on a job (office)",
            description="Owner or staff.", responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Not allowed."}, 404: {"model": ErrorOut, "description": "No such job."}})
def photos_office(job_id: JobId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    return _list(conn, me, job_id, only_technician=None)


@router.get("/my/jobs/{job_id}/photos", response_model=list[PhotoOut], tags=["my jobs (technician)"], summary="Photos on my job",
            description="Technician only, for a job assigned to you.", responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Not allowed."}, 404: {"model": ErrorOut, "description": "No such job (or not yours)."}})
def photos_mine(job_id: JobId, me: CurrentUser = Depends(technician_only), conn: Connection = TenantDb):
    return _list(conn, me, job_id, only_technician=me.id)


@router.get("/photos/{photo_id}", summary="Download a photo",
            description="Owner or staff for any photo in the business; a technician only for photos on their own jobs. "
                        "Returns the JPEG. There is no public link: a login is always required.",
            responses={200: {"content": {"image/jpeg": {}}, "description": "The photo."}, **{k: v for k, v in UPLOAD_ERRORS.items() if k in (401, 403, 404)}})
def download(photo_id: PhotoId, me: CurrentUser = Depends(anyone), conn: Connection = TenantDb):
    row = conn.execute(
        text("SELECT p.storage_key, j.technician_id FROM job_photos p JOIN jobs j ON j.id = p.job_id AND j.business_id = p.business_id "
             "WHERE p.id = :id AND p.business_id = :b"),
        {"id": photo_id, "b": me.business_id},
    ).mappings().first()
    # A technician asking for someone else's photo gets the same answer as for a photo that doesn't exist.
    if row is None or (me.role == "technician" and row["technician_id"] != me.id):
        raise HTTPException(status_code=404, detail="Photo not found.")
    try:
        data = storage.read(row["storage_key"])
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="The photo file is missing.")
    return RawResponse(data, media_type="image/jpeg", headers={
        "Content-Disposition": f'inline; filename="photo-{photo_id}.jpg"',
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.delete("/photos/{photo_id}", status_code=204, summary="Delete a photo",
               description="Owner or staff. Removes the photo and its file for good.",
               responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Not allowed."}, 404: {"model": ErrorOut, "description": "No such photo."}})
def delete_photo(photo_id: PhotoId, request: Request, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    row = conn.execute(
        text("DELETE FROM job_photos WHERE id = :id AND business_id = :b RETURNING storage_key, job_id"),
        {"id": photo_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Photo not found.")
    storage.delete(row["storage_key"])
    audit(conn, me.business_id, me.id, "photo_deleted", client_ip(request), "photo", photo_id, {"job": row["job_id"]})
    return Response(status_code=204)
