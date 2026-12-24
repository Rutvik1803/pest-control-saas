"""The Vercel entry: '/api/...' reaches the same backend, and nothing else about it changes."""
import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.serverless import StripApiPrefix, application
from tests.helpers import random_phone

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def api():
    return TestClient(application)


def test_a_path_under_api_reaches_the_backend_without_the_prefix(api):
    assert api.get("/api/health").json() == {"status": "ok"}
    assert api.get("/health").json() == {"status": "ok"}  # unchanged paths still work (local use, health checks)


def test_only_a_whole_leading_api_segment_is_removed(api):
    for path in ("/apix/health", "/api2/health", "/x/api/health", "/api/api/health", "/API/health"):
        assert api.get(path).status_code == 404, path


def test_the_prefix_is_removed_on_the_raw_path_too():
    seen = {}

    async def inner(scope, receive, send):
        seen.update(path=scope["path"], raw=scope.get("raw_path"), query=scope.get("query_string"))

    import asyncio
    asyncio.run(StripApiPrefix(inner)({"type": "http", "path": "/api/customers", "raw_path": b"/api/customers", "query_string": b"q=a"}, None, None))
    assert seen == {"path": "/customers", "raw": b"/customers", "query": b"q=a"}
    asyncio.run(StripApiPrefix(inner)({"type": "http", "path": "/api", "raw_path": b"/api", "query_string": b""}, None, None))
    assert seen["path"] == "/" and seen["raw"] == b"/"
    for untouched in (b"/apix/health", b"/api2", b"/customers", b"/x/api/y"):  # only a whole leading "/api" segment is removed
        asyncio.run(StripApiPrefix(inner)({"type": "http", "path": untouched.decode(), "raw_path": untouched, "query_string": b""}, None, None))
        assert seen["path"] == untouched.decode() and seen["raw"] == untouched
    passed = []

    async def record(scope, receive, send):
        passed.append(scope)

    lifespan = {"type": "lifespan"}
    asyncio.run(StripApiPrefix(record)(lifespan, None, None))  # not a request: handed over exactly as it is
    assert passed == [lifespan] and passed[0] is lifespan


def test_every_backend_rule_still_applies_through_the_prefix(api):
    assert api.get("/api/customers").status_code == 401  # a visitor is still refused
    bad_site = api.post("/api/auth/login", json={"phone": random_phone(), "password": "x" * 12}, headers={"Origin": "https://evil.example"})
    assert bad_site.status_code == 403  # the foreign-site check still applies
    ok_origin = api.post("/api/auth/login", json={"phone": random_phone(), "password": "x" * 12}, headers={"Origin": settings.cors_origins[0]})
    assert ok_origin.status_code in (401, 429)  # reaches the login rules, which refuse an unknown account
    for path in ("/api/docs", "/api/openapi.json"):
        if settings.environment == "production":
            assert api.get(path).status_code == 404
    assert api.get("/api/health").headers["cache-control"] == "no-store"  # the backend's own headers pass straight through


def test_the_file_vercel_starts_hands_over_this_wrapped_backend():
    spec = importlib.util.spec_from_file_location("vercel_api_index", ROOT / "api" / "index.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.app is application and isinstance(module.app, StripApiPrefix)
