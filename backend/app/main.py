import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import DataError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.auth import router as auth_router
from app.business import router as business_router
from app.config import settings
from app.customers import router as customers_router
from app.db import get_engine
from app.invoices import job_invoice_router
from app.invoices import router as invoices_router
from app.jobs import my_router as my_jobs_router
from app.jobs import router as jobs_router
from app.audit_view import router as audit_router
from app.overview import router as overview_router
from app.passwords import router as password_router
from app.passwords import team_router as password_team_router
from app.payouts import router as payouts_router
from app.photos import router as photos_router
from app.push import router as push_router
from app.privacy import router as privacy_router
from app.quotes import router as quotes_router
from app.reminders import router as reminders_router
from app.reports import router as reports_router
from app.services import router as services_router
from app.technicians import router as technicians_router
from app.limits import RateLimitMiddleware, RequestSizeLimitMiddleware
from app.timeouts import RequestTimeoutMiddleware
from app.users import router as users_router
from app.warranties import router as warranties_router

logger = logging.getLogger("app")
is_production = settings.environment == "production"

API_DESCRIPTION = """
Backend for the pest control management app: customers, quotes, jobs, bills, and reminders.

### How to try it here
1. Open **POST /auth/login**, press **Try it out**, enter a phone and password, and **Execute**.
2. Your browser keeps the session cookie automatically. You do **not** need the *Authorize* button.
3. Now try any other endpoint, for example **GET /auth/me**.
4. **POST /auth/logout** ends the session.

### Good to know
- Every endpoint that touches business data only ever sees the logged-in user's own business.
- Errors use the shape `{"detail": "..."}`. A `422` means the request body was invalid.
- This page exists in development only. It is switched off in production.
- A copy of this spec is saved in `docs/openapi.json`, and a readable list in `docs/api-endpoints.md`.
"""

app = FastAPI(
    title="Pest Control API",
    version="0.1.0",
    description=API_DESCRIPTION,
    openapi_tags=[
        {"name": "auth", "description": "Log in, log out, and find out who is logged in."},
        {"name": "team", "description": "The owner adds staff and technicians and switches their access on or off."},
        {"name": "customers", "description": "Customer records: add, search by name, phone or area, view, and edit."},
        {"name": "price list", "description": "The owner sets the rate per square foot for each service. Staff can see it."},
        {"name": "quotes", "description": "Type the square feet, see the final price. Nothing is saved."},
        {"name": "jobs", "description": "Turn a quote into a job, schedule it for a technician, and track it."},
        {"name": "my jobs (technician)", "description": "A technician's own jobs for the day, with no prices and no pay."},
        {"name": "invoices", "description": "The bill for a completed job: numbering, payment, and a printable page with the warranty."},
        {"name": "business", "description": "Your business's name, phone, address, UPI id, and terms, printed on every bill."},
        {"name": "technician payouts", "description": "Owner only: what each technician is owed, paying them for completed jobs, and undoing a mistake."},
        {"name": "whatsapp reminders", "description": "Today's WhatsApp reminders: open each with the message typed, then mark it sent. Nothing is sent by the app."},
        {"name": "job photos", "description": "Photos taken on site. Checked, re-saved as clean JPEGs, stored privately, and only served to people allowed to see them."},
        {"name": "service report", "description": "A printable report for the customer: what was treated, when, and until when it is covered."},
        {"name": "privacy", "description": "Owner only: export everything held about a customer, or erase their personal data."},
        {"name": "warranties", "description": "Is this house under warranty? Search by name or phone."},
        {"name": "overview", "description": "Today at a glance for the office."},
        {"name": "audit log", "description": "Owner only: who did what, and when."},
        {"name": "system", "description": "Health checks for monitoring."},
    ],
    # The interactive API docs help in development but should not be public in production.
    docs_url=None if is_production else "/docs",
    redoc_url=None,
    openapi_url=None if is_production else "/openapi.json",
    # Open every endpoint ready to try, and show how long each request took.
    swagger_ui_parameters={"tryItOutEnabled": True, "displayRequestDuration": True},
)

# Added FIRST, so it sits innermost: a 504 it produces still passes through the CORS and security-header
# layers below on its way out.
app.add_middleware(RequestTimeoutMiddleware, seconds=settings.request_timeout_seconds)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(RequestSizeLimitMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(OperationalError)
@app.exception_handler(InterfaceError)
@app.exception_handler(PoolTimeoutError)
async def database_unavailable(request: Request, exc: Exception):
    """The database is down, too slow, or out of connections. Answer 503 with a plain "try again" and a
    Retry-After hint. The reason goes to the server log only: never to the user (it can contain hosts or
    queries)."""
    logger.warning("database unavailable: %s", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "The service is temporarily unavailable. Please try again in a moment."},
                        headers={"Retry-After": "5"})


@app.exception_handler(DataError)
async def database_rejected_the_value(request: Request, exc: DataError):
    """Safety net: if some value still gets past validation and the database refuses it (bad
    characters, a number out of range), answer 422 instead of a 500. Never echo the database's message."""
    return JSONResponse(status_code=422, content={"detail": "One of the values is not acceptable."})


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    headers = response.headers
    headers["X-Content-Type-Options"] = "nosniff"
    headers["X-Frame-Options"] = "DENY"
    headers["Referrer-Policy"] = "no-referrer"
    # Answers hold personal data: no browser or shared cache may keep them unless an endpoint says otherwise (bills and photos do).
    headers.setdefault("Cache-Control", "no-store")
    # A JSON answer has nothing to run, load or frame. (Pages the server makes, such as a bill, set their own policy; the development-only
    # /docs page is HTML and is left alone.)
    if headers.get("content-type", "").startswith("application/json"):
        headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if is_production:  # only meaningful over HTTPS, which production always is
        headers["Strict-Transport-Security"] = "max-age=31536000"
    return response


app.include_router(auth_router)
app.include_router(users_router)
app.include_router(technicians_router)
app.include_router(customers_router)
app.include_router(services_router)
app.include_router(quotes_router)
app.include_router(jobs_router)
app.include_router(my_jobs_router)
app.include_router(job_invoice_router)
app.include_router(invoices_router)
app.include_router(business_router)
app.include_router(payouts_router)
app.include_router(reminders_router)
app.include_router(password_router)
app.include_router(password_team_router)
app.include_router(photos_router)
app.include_router(reports_router)
app.include_router(privacy_router)
app.include_router(warranties_router)
app.include_router(overview_router)
app.include_router(audit_router)
app.include_router(push_router)


@app.get("/health", tags=["system"], summary="Is the server alive?")
def health():
    return {"status": "ok"}


@app.get("/ready", tags=["system"], summary="Is the server ready? (checks the database)")
def ready():
    """For the hosting platform: only send visitors here once the database answers. A database that is down
    becomes a clean 503 through the same handler as everything else."""
    with get_engine().connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ready"}
