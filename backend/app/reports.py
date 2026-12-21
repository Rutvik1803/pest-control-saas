"""The service report: what the customer keeps after a visit. What was treated, when, and until when it is covered.

No prices, no technician name, and no pay: this is for the customer. The technician's completion note is shown,
so technicians should write it for the customer to read. Owner and office staff only.
"""
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlalchemy import Connection, text

from app.auth import NOT_LOGGED_IN, CurrentUser, ErrorOut, TenantDb, require_role, require_same_origin
from app.business import load_business
from app.invoices import _local_date, _pretty
from app.jobs import JobId, items_for

router = APIRouter(tags=["service report"], dependencies=[Depends(require_same_origin)])
office = require_role("owner", "staff")

_templates = Environment(loader=FileSystemLoader(Path(__file__).parent / "templates"), autoescape=select_autoescape(["html"]))


def render_report(report: dict) -> str:
    """The printable report as HTML. Pure: no database."""
    return _templates.get_template("service_report.html").render(
        report=report, business=report["business"], customer=report["customer"],
        service_date=_pretty(_local_date(report["completed_at"])),
        items=[{"service_name": i["service_name"], "area_sqft": f"{i['area_sqft']:,.2f}", "valid_until": _pretty(i["warranty_ends_on"])} for i in report["items"]],
    )


@router.get(
    "/jobs/{job_id}/report",
    response_class=HTMLResponse,
    summary="The printable service report",
    description=(
        "Owner or staff, for a completed job. A page to print or save as PDF and give the customer: what was treated, the "
        "area, when the warranty ends, and the technician's note. It never shows prices, the technician, or their pay."
    ),
    responses={**NOT_LOGGED_IN, 403: {"model": ErrorOut, "description": "Only the owner and office staff."},
               404: {"model": ErrorOut, "description": "No such job."}, 409: {"model": ErrorOut, "description": "The job is not completed yet."},
               200: {"content": {"text/html": {}}, "description": "The report as a web page."}},
)
def service_report(job_id: JobId, me: CurrentUser = Depends(office), conn: Connection = TenantDb):
    row = conn.execute(
        text("SELECT j.id, j.status, j.completed_at, j.completion_notes, c.name AS c_name, c.phone AS c_phone, "
             "c.address AS c_address, c.area AS c_area FROM jobs j "
             "JOIN customers c ON c.id = j.customer_id AND c.business_id = j.business_id "
             "WHERE j.id = :id AND j.business_id = :b"),
        {"id": job_id, "b": me.business_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if row["status"] != "completed":
        raise HTTPException(status_code=409, detail="A service report is only available for a completed job.")
    report = {"job_id": row["id"], "completed_at": row["completed_at"], "completion_notes": row["completion_notes"],
              "customer": {"name": row["c_name"], "phone": row["c_phone"], "address": row["c_address"], "area": row["c_area"]},
              "items": items_for(conn, me.business_id, job_id), "business": load_business(conn, me.business_id)}
    return HTMLResponse(render_report(report), headers={
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "Cache-Control": "no-store",
    })
