"""The saved API docs must match the code, and every endpoint must be documented."""
from app.export_openapi import METHODS, SPEC_FILE, TABLE_FILE, build
from app.main import app

REGENERATE = "Run:  cd backend && python -m app.export_openapi   and commit the result."


def test_saved_openapi_spec_is_up_to_date():
    spec_text, _ = build()
    assert SPEC_FILE.read_text() == spec_text, f"docs/openapi.json is out of date. {REGENERATE}"


def test_saved_endpoint_table_is_up_to_date():
    _, table_text = build()
    assert TABLE_FILE.read_text() == table_text, f"docs/api-endpoints.md is out of date. {REGENERATE}"


def test_every_endpoint_has_a_summary_and_an_area():
    """New endpoints must be documented as they are written, not later."""
    undocumented = []
    for path, item in app.openapi()["paths"].items():
        for method in METHODS:
            op = item.get(method)
            if op and not (op.get("summary") and op.get("tags")):
                undocumented.append(f"{method.upper()} {path}")
    assert undocumented == [], f"Add summary= and tags= to: {undocumented}"


def test_endpoints_that_need_a_login_are_marked_as_such():
    paths = app.openapi()["paths"]
    assert paths["/auth/me"]["get"].get("security"), "/auth/me must show as needing a login"
    assert not paths["/auth/login"]["post"].get("security"), "login itself must not need a login"
    assert not paths["/health"]["get"].get("security")
