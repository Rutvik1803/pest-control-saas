"""vercel.json is the production rulebook for the web side. These checks stop a careless edit from loosening it."""
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CONFIG = json.loads((ROOT / "vercel.json").read_text())
RULES = {rule["source"]: {h["key"]: h["value"] for h in rule["headers"]} for rule in CONFIG["headers"]}


def proven_csp() -> str:
    """The policy the real-browser test (frontend/e2e-pwa/csp.spec.ts) proves the built app works under."""
    text = (ROOT / "frontend" / "e2e-pwa" / "csp.spec.ts").read_text()
    body = text.split("export const POLICY = [", 1)[1].split("].join('; ')", 1)[0]
    return "; ".join(re.findall(r'^\s*"([^"]+)"', body, flags=re.M))


def test_the_policy_sent_is_exactly_the_one_proven_in_a_real_browser():
    assert RULES["/((?!api/).*)"]["Content-Security-Policy"] == proven_csp()


def test_the_page_headers_are_all_there_and_never_sent_on_the_api():
    pages = RULES["/((?!api/).*)"]
    assert pages["X-Content-Type-Options"] == "nosniff" and pages["Referrer-Policy"] == "no-referrer"
    assert pages["X-Frame-Options"] == "DENY" and "frame-ancestors 'none'" in pages["Content-Security-Policy"]
    assert int(re.search(r"max-age=(\d+)", pages["Strict-Transport-Security"]).group(1)) >= 31_536_000
    # The "everything except /api" pattern: the API sends its own, stricter headers and must not get these.
    pattern = re.compile("^" + "/((?!api/).*)".replace("/((?!api/).*)", r"/(?!api/).*") + "$")
    assert pattern.match("/customers/12") and pattern.match("/") and pattern.match("/assets/x.js")
    assert not pattern.match("/api/customers") and not pattern.match("/api/health")


def test_the_policy_is_not_loosened():
    csp = RULES["/((?!api/).*)"]["Content-Security-Policy"]
    directives = {d.split(" ", 1)[0]: d.split(" ", 1)[1] for d in csp.split("; ")}
    for name in ("default-src", "script-src", "style-src", "connect-src", "worker-src", "manifest-src", "font-src", "form-action"):
        assert directives[name] == "'self'", name  # scripts, styles and requests only from our own address
    assert directives["object-src"] == "'none'" and directives["base-uri"] == "'none'" and directives["frame-ancestors"] == "'none'"
    assert "unsafe-eval" not in csp and not re.search(r"(^|[\s;])\*", csp) and not re.search(r"\bhttps?:", csp)
    inline = [name for name, value in directives.items() if "'unsafe-inline'" in value]
    assert inline == ["style-src-attr"]  # the one documented exception: style="" attributes React sets


def test_files_that_must_never_be_cached_stale_and_those_that_may_be_cached_forever():
    for path in ("/", "/index.html", "/sw.js", "/manifest.webmanifest"):
        assert RULES[path]["Cache-Control"] == "no-cache", path  # a kept service worker would never update
    assert RULES["/assets/(.*)"]["Cache-Control"] == "public, max-age=31536000, immutable"


def test_api_requests_go_to_the_function_first_and_every_other_address_to_the_app():
    first, second = CONFIG["rewrites"]
    assert first == {"source": "/api/:path*", "destination": "/api/index"}
    assert second == {"source": "/(.*)", "destination": "/index.html"}  # the app decides what each address shows


def test_the_build_installs_exactly_what_the_lockfile_says_and_serves_the_built_files():
    assert CONFIG["installCommand"] == "cd frontend && npm ci"  # npm ci fails if the lockfile and package.json disagree
    assert CONFIG["buildCommand"] == "cd frontend && npm run build" and CONFIG["outputDirectory"] == "frontend/dist"
    assert (ROOT / "frontend" / "package-lock.json").exists()


def _generator():
    import importlib.util

    spec = importlib.util.spec_from_file_location("vercel_requirements", ROOT / "backend" / "scripts" / "vercel_requirements.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_function_file_exists():
    assert (ROOT / "api" / "index.py").exists() and "api/index.py" in CONFIG["functions"]


def test_the_requirements_vercel_installs_are_plain_exact_and_in_step_with_the_backend():
    """Vercel's reader failed on `-r` and `-c` lines (first deploy), so the file is a plain list of `name==version`."""
    text = (ROOT / "requirements.txt").read_text()
    for line in text.splitlines():
        assert re.fullmatch(r"[A-Za-z0-9._-]+==[A-Za-z0-9._+!]+", line), f"not a plain pinned line: {line!r}"  # no -r, -c, extras, comments
    generator = _generator()
    assert text == generator.render(), "requirements.txt is out of step: run  cd backend && .venv/bin/python scripts/vercel_requirements.py"
    # every version is the one the tests ran against (constraints.txt), and no test tool ships
    pins = {generator.canonicalize_name(n): v for n, v in (line.split("==") for line in (ROOT / "backend" / "constraints.txt").read_text().splitlines()
                                                         if "==" in line and not line.startswith("#"))}
    for line in text.splitlines():
        name, version = line.split("==")
        assert pins[generator.canonicalize_name(name)] == version, name
    names = {line.split("==")[0] for line in text.splitlines()}
    assert not names & {"pytest", "bandit", "pip-audit", "httpx", "pluggy", "iniconfig"}
    for direct in generator.direct_requirements():  # everything the backend names directly is there
        assert generator.canonicalize_name(direct.name) in names, direct.name


def test_the_functions_run_next_to_the_database():
    assert CONFIG["regions"] == ["sin1"]  # Singapore, beside Neon (ap-southeast-1): the API and its database should be close


def test_the_function_does_not_carry_the_tests_the_frontend_or_the_docs():
    excluded = CONFIG["functions"]["api/index.py"]["excludeFiles"]
    for part in ("frontend", "docs", "backend/tests", "backend/backups", "backend/uploads", "backend/.venv", ".github"):
        assert part in excluded, part


def test_no_secret_can_be_written_into_this_file():
    assert "env" not in CONFIG and "build" not in CONFIG  # settings live in Vercel's settings page, never here
    text = json.dumps(CONFIG).lower()
    for word in ("password", "secret", "token", "postgresql://", "api_key", "access_key"):
        assert word not in text, word
