"""Request size and rate limits, and the audit record when an account locks."""
import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app import limits
from app.config import settings
from app.limits import RateLimiter, RateLimitMiddleware, RequestSizeLimitMiddleware
from app.main import app
from tests.helpers import login

needs_db = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


@pytest.fixture(autouse=True)
def fresh_limiter():
    limits.limiter.hits.clear()
    yield
    limits.limiter.hits.clear()


def probe():
    """A tiny app wearing the same two guards as the real one."""
    p = FastAPI()
    p.add_middleware(RateLimitMiddleware)
    p.add_middleware(RequestSizeLimitMiddleware)

    @p.get("/thing")
    def thing():
        return {"ok": True}

    @p.get("/health")
    def health():
        return {"status": "ok"}

    @p.post("/auth/login")
    def fake_login():
        return {"ok": True}

    @p.post("/echo")
    async def echo(request: Request):
        return {"bytes": len(await request.body())}

    @p.post("/jobs/{job_id}/photos")
    async def photos(job_id: int, request: Request):
        return {"bytes": len(await request.body())}

    return TestClient(p, raise_server_exceptions=False)


# --- the sliding-window counter itself ---------------------------------------------------------------------------------

def test_the_limiter_allows_up_to_the_limit_then_says_how_long_to_wait():
    now = [100.0]
    limiter = RateLimiter(clock=lambda: now[0])
    assert [limiter.check("a", 3) for _ in range(3)] == [0, 0, 0]
    wait = limiter.check("a", 3)
    assert 1 <= wait <= 60
    now[0] += 30
    assert limiter.check("a", 3) > 0                       # the first hit is still inside the window
    now[0] += 31
    assert limiter.check("a", 3) == 0                      # the window slid past the old hits


def test_each_visitor_has_their_own_count_and_zero_turns_the_limit_off():
    limiter = RateLimiter(clock=lambda: 0.0)
    assert limiter.check("a", 1) == 0 and limiter.check("a", 1) > 0 and limiter.check("b", 1) == 0
    assert all(limiter.check("c", 0) == 0 for _ in range(1000))


def test_the_limiter_never_grows_without_bound():
    now = [0.0]
    limiter = RateLimiter(clock=lambda: now[0], max_keys=100)
    for i in range(150):
        limiter.check(f"ip{i}", 5)
    now[0] += 61
    limiter.check("fresh", 5)
    assert len(limiter.hits) <= 2                          # the expired visitors were dropped


# --- the rate limit as seen by a visitor ---------------------------------------------------------------------------------

def test_too_many_requests_get_429_with_retry_after(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 3)
    client = probe()
    assert [client.get("/thing").status_code for _ in range(3)] == [200, 200, 200]
    blocked = client.get("/thing")
    assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) >= 1
    assert blocked.json() == {"detail": "Too many requests. Please slow down and try again shortly."}


def test_monitoring_endpoints_are_never_limited(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1)
    client = probe()
    assert all(client.get("/health").status_code == 200 for _ in range(20))


def test_login_has_its_own_much_lower_limit(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_login_per_minute", 2)
    client = probe()
    assert [client.post("/auth/login").status_code for _ in range(3)] == [200, 200, 429]
    assert client.get("/thing").status_code == 200         # ordinary requests are unaffected by the login limit


def test_a_visitor_cannot_dodge_the_limit_by_faking_a_forwarded_address(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 2)
    monkeypatch.setattr(settings, "trust_proxy_headers", False)
    client = probe()
    codes = [client.get("/thing", headers={"X-Forwarded-For": f"10.0.0.{i}"}).status_code for i in range(4)]
    assert codes == [200, 200, 429, 429]                   # the header is ignored unless we are behind our own proxy


def test_behind_a_trusted_proxy_each_real_visitor_is_counted_separately(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1)
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    client = probe()
    assert client.get("/thing", headers={"X-Forwarded-For": "1.1.1.1, 10.0.0.1"}).status_code == 200
    assert client.get("/thing", headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 200
    assert client.get("/thing", headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 429


def test_the_real_app_limits_login_before_touching_the_database_and_keeps_its_security_headers(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_login_per_minute", 2)
    client = TestClient(app)
    codes = [client.post("/auth/login", json={"phone": "0000011111", "password": "whatever-123"}).status_code for _ in range(4)]
    assert codes == [401, 401, 429, 429]
    blocked = client.post("/auth/login", json={"phone": "0000011111", "password": "whatever-123"})
    assert blocked.headers["x-content-type-options"] == "nosniff" and blocked.headers["x-frame-options"] == "DENY"


# --- the size limit ------------------------------------------------------------------------------------------------------

def test_a_request_that_declares_too_much_is_refused_before_it_is_read(monkeypatch):
    monkeypatch.setattr(settings, "max_request_bytes", 100)
    client = probe()
    assert client.post("/echo", content=b"x" * 100).json() == {"bytes": 100}
    refused = client.post("/echo", content=b"x" * 101)
    assert refused.status_code == 413 and refused.json() == {"detail": "The request is too large."}


def test_a_request_sent_in_chunks_with_no_declared_length_is_refused_too(monkeypatch):
    monkeypatch.setattr(settings, "max_request_bytes", 100)
    client = probe()
    assert client.post("/echo", content=iter([b"x" * 60])).status_code == 200
    assert client.post("/echo", content=iter([b"x" * 60, b"x" * 60])).status_code == 413


def test_chunked_oversize_on_a_json_route_is_413_not_a_parse_error(monkeypatch):
    """FastAPI turns an exception inside body reading into 400; the guard must still answer 413."""
    from pydantic import BaseModel
    monkeypatch.setattr(settings, "max_request_bytes", 100)
    p = FastAPI()
    p.add_middleware(RequestSizeLimitMiddleware)

    class Body(BaseModel):
        text: str

    @p.post("/json")
    def json_route(body: Body):
        return {"len": len(body.text)}

    client = TestClient(p)
    big = b'{"text":"' + b"x" * 300 + b'"}'
    response = client.post("/json", content=iter([big[:150], big[150:]]), headers={"content-type": "application/json"})
    assert response.status_code == 413 and response.json() == {"detail": "The request is too large."}
    assert client.post("/json", json={"text": "ok"}).status_code == 200


def test_a_lying_content_length_does_not_get_past_the_limit(monkeypatch):
    monkeypatch.setattr(settings, "max_request_bytes", 100)
    client = probe()
    response = client.post("/echo", content=b"x" * 500, headers={"Content-Length": "5"})
    assert response.status_code in (400, 413)              # refused by us or by the server, but never accepted


def test_a_garbage_content_length_is_refused(monkeypatch):
    client = probe()
    assert client.post("/echo", content=b"hi", headers={"Content-Length": "banana"}).status_code in (400, 413)


def test_photo_uploads_get_a_bigger_allowance_than_ordinary_requests(monkeypatch):
    monkeypatch.setattr(settings, "max_request_bytes", 100)
    monkeypatch.setattr(settings, "max_photo_bytes", 5000)
    monkeypatch.setattr(limits, "MULTIPART_OVERHEAD", 0)
    client = probe()
    assert client.post("/jobs/1/photos", content=b"x" * 5000).status_code == 200
    assert client.post("/jobs/1/photos", content=b"x" * 5001).status_code == 413
    assert client.post("/echo", content=b"x" * 101).status_code == 413                  # everything else stays small


def test_the_real_app_refuses_a_huge_body_quickly_with_security_headers():
    big = TestClient(app).post("/auth/login", content=b"x" * (settings.max_request_bytes + 1),
                               headers={"Content-Type": "application/json"})
    assert big.status_code == 413 and big.headers["x-content-type-options"] == "nosniff"


# --- the record when an account locks -----------------------------------------------------------------------------------------

@needs_db
def test_locking_an_account_is_recorded_once_for_the_owner_to_see(world, owner):
    business = world.business()
    user = world.user(business)
    client = TestClient(app)
    for _ in range(settings.max_failed_logins):
        login(client, user, password="wrong wrong wrong")
    login(client, user)                                      # refused: locked
    actions = [r[0] for r in owner.execute("SELECT action FROM audit_log WHERE business_id = %s ORDER BY id", (business,)).fetchall()]
    assert actions.count("login_failed") == settings.max_failed_logins and actions.count("account_locked") == 1
