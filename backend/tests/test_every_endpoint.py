"""Rules that hold for EVERY endpoint, found by walking the API's own description (docs/openapi.json is generated from the code).

The per-area tests check each endpoint's own behaviour. These check that nothing was forgotten: an endpoint added tomorrow is
covered the moment it exists, so it cannot ship open to visitors, open to another site's forms, or leaking a password hash.
"""
import re

import pytest
from fastapi.testclient import TestClient

from app.main import app

WRITES = {"POST", "PUT", "PATCH", "DELETE"}
# The ONLY endpoints a visitor may call. Everything else needs a signed-in person. Adding to this list is a decision to review.
PUBLIC = {("GET", "/health"), ("GET", "/ready"), ("POST", "/auth/login"), ("POST", "/auth/logout")}
SPEC = app.openapi()


def operations():
    for path, item in SPEC["paths"].items():
        for method in item:
            if method.upper() in WRITES | {"GET"}:
                yield method.upper(), path


def concrete(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "1", path)


def call(client, method, path, **kwargs):
    return client.request(method, concrete(path), json={} if method in WRITES else None, **kwargs)


def test_the_list_of_endpoints_is_found():
    found = list(operations())
    assert len(found) >= 60  # so the rules below cannot pass by checking nothing
    assert PUBLIC <= set(found)


@pytest.mark.parametrize("method,path", [op for op in operations() if op not in PUBLIC], ids=lambda v: str(v))
def test_a_visitor_with_no_login_is_refused_everywhere_else(method, path):
    assert call(TestClient(app), method, path).status_code == 401, f"{method} {path} answered a visitor"


@pytest.mark.parametrize("method,path", sorted(op for op in operations() if op[0] in WRITES), ids=lambda v: str(v))
def test_every_change_refuses_a_form_on_another_site(shop, method, path):
    """Even for a signed-in owner (the cookie would be sent by their browser): a foreign Origin is a 403 and nothing happens."""
    response = call(shop.boss, method, path, headers={"Origin": "https://evil.example"})
    assert response.status_code == 403, f"{method} {path} accepted a request from another site"


def test_the_public_endpoints_are_exactly_the_ones_listed():
    anonymous = TestClient(app)
    assert anonymous.get("/health").status_code == 200
    assert call(anonymous, "POST", "/auth/login").status_code == 422  # reachable (bad body), unlike every endpoint above
    assert call(anonymous, "POST", "/auth/logout").status_code in (200, 204)


# --- nothing secret in any answer -----------------------------------------------------------------------------------------

SECRET_WORDS = re.compile(r"password|hash|token|secret|salt", re.I)


def properties_of(schema, seen=None):
    """Every property name reachable from a schema, following references."""
    seen = set() if seen is None else seen
    if "$ref" in schema:
        name = schema["$ref"].rsplit("/", 1)[-1]
        if name in seen:
            return set()
        seen.add(name)
        return properties_of(SPEC["components"]["schemas"][name], seen)
    names = set(schema.get("properties", {}))
    for key in ("items", "additionalProperties"):
        if isinstance(schema.get(key), dict):
            names |= properties_of(schema[key], seen)
    for key in ("anyOf", "oneOf", "allOf"):
        for part in schema.get(key, []):
            names |= properties_of(part, seen)
    for child in schema.get("properties", {}).values():
        names |= properties_of(child, seen)
    return names


def test_no_answer_can_carry_a_password_a_hash_a_token_or_a_secret():
    checked = 0
    for path, item in SPEC["paths"].items():
        for method, operation in item.items():
            for status, response in operation.get("responses", {}).items():
                schema = response.get("content", {}).get("application/json", {}).get("schema")
                if not schema:
                    continue
                checked += 1
                leaked = {n for n in properties_of(schema) if SECRET_WORDS.search(n)}
                assert not leaked, f"{method.upper()} {path} {status} can return {sorted(leaked)}"
    assert checked >= 60
