"""What happens when the database is slow or gone: quick, clean failures, never a hang or a raw error."""
import asyncio
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.db import get_engine, make_engine
from app.main import database_unavailable

needs_db = pytest.mark.skipif(not settings.database_url, reason="database is not configured")

UNREACHABLE = "postgresql+psycopg://app_user:nope@127.0.0.1:1/pestcontrol"   # nothing listens on port 1


def test_a_database_outage_becomes_a_503_with_no_details_leaked():
    response = asyncio.run(database_unavailable(None, OperationalError("SELECT secret FROM users", {}, Exception("host=10.0.0.5 password=hunter2"))))
    assert response.status_code == 503 and response.headers["retry-after"] == "5"
    assert b"temporarily unavailable" in response.body
    for leaked in (b"secret", b"10.0.0.5", b"hunter2", b"SELECT"):
        assert leaked not in response.body


def test_an_unreachable_database_fails_fast_not_forever():
    engine = make_engine(UNREACHABLE, connect_timeout=2, statement_timeout_ms=1000)
    started = time.monotonic()
    with pytest.raises(OperationalError):
        engine.connect()
    assert time.monotonic() - started < 4


def test_an_unreachable_database_reaches_the_user_as_a_clean_503():
    probe = FastAPI()
    probe.add_exception_handler(OperationalError, database_unavailable)

    @probe.get("/needs-the-database")
    def needs_the_database():
        with make_engine(UNREACHABLE, connect_timeout=2, statement_timeout_ms=1000).connect() as conn:
            return conn.execute(text("SELECT 1")).scalar_one()

    response = TestClient(probe, raise_server_exceptions=False).get("/needs-the-database")
    assert response.status_code == 503 and response.json() == {"detail": "The service is temporarily unavailable. Please try again in a moment."}


@needs_db
def test_a_runaway_query_is_cancelled_instead_of_running_forever():
    engine = make_engine(settings.database_url, connect_timeout=5, statement_timeout_ms=300)
    started = time.monotonic()
    with pytest.raises(OperationalError):
        with engine.connect() as conn:
            conn.execute(text("SELECT pg_sleep(5)"))
    assert time.monotonic() - started < 3          # cancelled after about 0.3 s, not after 5


@needs_db
def test_the_real_app_connection_carries_the_time_limits():
    with get_engine().connect() as conn:
        limit = conn.execute(text("SHOW statement_timeout")).scalar_one()
    assert limit == f"{settings.db_statement_timeout_ms // 1000}s"


# --- an overall time limit on every request ---------------------------------------------------------------------

def _probe_with_timeout(seconds):
    from app.timeouts import RequestTimeoutMiddleware

    probe = FastAPI()
    probe.add_middleware(RequestTimeoutMiddleware, seconds=seconds)

    @probe.get("/fast")
    def fast():
        return {"ok": True}

    @probe.get("/stuck")
    def stuck():
        time.sleep(2)   # a worker thread waiting on something that never answers
        return {"ok": "too late"}

    @probe.get("/broken")
    def broken():
        raise RuntimeError("boom")

    return probe


def test_a_stuck_request_gets_a_clean_504_instead_of_hanging():
    client = TestClient(_probe_with_timeout(0.4), raise_server_exceptions=False)
    started = time.monotonic()
    response = client.get("/stuck")
    assert response.status_code == 504 and response.headers["retry-after"] == "5"
    assert response.json() == {"detail": "The request took too long. Please try again."}
    assert time.monotonic() - started < 1.8      # answered at about 0.4 s, not after the 2 s the work needed
    assert "too late" not in response.text       # whatever the stuck work eventually produced was discarded


def test_fast_requests_and_normal_errors_are_unaffected_by_the_time_limit():
    client = TestClient(_probe_with_timeout(5), raise_server_exceptions=False)
    assert client.get("/fast").json() == {"ok": True}
    assert client.get("/broken").status_code == 500            # the app's own errors still surface as before
    assert client.get("/missing").status_code == 404


def test_the_real_app_has_the_time_limit_installed_innermost():
    from app.main import app
    from app.timeouts import RequestTimeoutMiddleware

    stack = [m.cls for m in app.user_middleware]
    assert RequestTimeoutMiddleware in stack
    assert stack[-1] is RequestTimeoutMiddleware     # last in the list = closest to the endpoints


# --- readiness ----------------------------------------------------------------------------------------------------------

@needs_db
def test_ready_checks_the_database_and_health_does_not():
    from app.main import app

    client = TestClient(app, raise_server_exceptions=False)
    assert client.get("/ready").json() == {"status": "ready"} and client.get("/health").json() == {"status": "ok"}


def test_ready_says_503_when_the_database_is_down_but_health_still_answers(monkeypatch):
    import app.main as main

    monkeypatch.setattr(main, "get_engine", lambda: make_engine(UNREACHABLE, connect_timeout=2, statement_timeout_ms=1000))
    client = TestClient(main.app, raise_server_exceptions=False)
    down = client.get("/ready")
    assert down.status_code == 503 and "temporarily unavailable" in down.json()["detail"] and "127.0.0.1" not in down.text
    assert client.get("/health").status_code == 200                              # alive, just not ready
