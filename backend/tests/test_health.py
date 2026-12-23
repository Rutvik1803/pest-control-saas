from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_security_headers_are_set():
    response = client.get("/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"


# --- headers on every answer ----------------------------------------------------------------------------------------------

def test_json_answers_are_never_cached_and_may_not_run_or_load_anything():
    response = client.get("/health")
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert response.headers["referrer-policy"] == "no-referrer"


def test_an_endpoint_that_sets_its_own_policy_keeps_it():
    from fastapi import FastAPI  # a stand-in, to show the rule: setdefault never overwrites
    from fastapi.responses import HTMLResponse

    from app.main import security_headers

    probe = FastAPI()
    probe.middleware("http")(security_headers)

    @probe.get("/page")
    def page():
        return HTMLResponse("<p>x</p>", headers={"Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'self'"})

    @probe.get("/html")
    def html():
        return HTMLResponse("<p>docs</p>")

    own = TestClient(probe).get("/page")
    assert own.headers["cache-control"] == "private, no-store"
    assert own.headers["content-security-policy"] == "default-src 'self'"
    plain_html = TestClient(probe).get("/html")
    assert "content-security-policy" not in plain_html.headers  # not JSON: the development /docs page must keep working
    assert plain_html.headers["cache-control"] == "no-store"  # but it is still never cached


def test_hsts_is_only_sent_in_production():
    assert "strict-transport-security" not in client.get("/health").headers  # tests run in development


def test_hsts_is_sent_in_production(monkeypatch):
    import app.main as main

    monkeypatch.setattr(main, "is_production", True)
    assert client.get("/health").headers["strict-transport-security"] == "max-age=31536000"


def test_the_server_does_not_announce_what_it_runs():
    from pathlib import Path

    dockerfile = (Path(__file__).resolve().parents[1] / "Dockerfile").read_text()
    # The start command itself (not a comment, and not the health check, which also has a CMD).
    starts = [line for line in dockerfile.splitlines() if line.startswith("CMD [") and "uvicorn" in line]
    assert len(starts) == 1
    assert '"--no-server-header"' in starts[0]


def test_an_unexpected_crash_shows_nothing_internal():
    """A bug must never show a stack trace, a file path or SQL to the caller."""
    from fastapi import FastAPI

    from app.main import security_headers

    probe = FastAPI()
    probe.middleware("http")(security_headers)

    @probe.get("/boom")
    def boom():
        raise RuntimeError("SELECT password_hash FROM users WHERE phone = '9876543210' /app/secret_module.py line 42")

    response = TestClient(probe, raise_server_exceptions=False).get("/boom")
    assert response.status_code == 500
    for leak in ("SELECT", "password_hash", "9876543210", "secret_module", "Traceback", "RuntimeError", ".py"):
        assert leak not in response.text, leak
