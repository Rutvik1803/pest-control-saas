"""The landing page is its own Vercel project (Root Directory: landing). It has its own small policy, built from the page's own inline
style and script by hash, so the page works and nothing else can run. These checks stop an edit to the page from leaving the policy behind."""
import base64
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LANDING = ROOT / "landing"
HTML = (LANDING / "index.html").read_text()
CONFIG = json.loads((LANDING / "vercel.json").read_text())
RULES = {rule["source"]: {h["key"]: h["value"] for h in rule["headers"]} for rule in CONFIG["headers"]}


def digest(text: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode() + "'"


def directives() -> dict[str, str]:
    return {d.split(" ", 1)[0]: d.split(" ", 1)[1] for d in RULES["/(.*)"]["Content-Security-Policy"].split("; ")}


def test_the_page_has_exactly_one_inline_style_and_one_inline_script():
    assert len(re.findall(r"<style[ >]", HTML)) == 1 and len(re.findall(r"<script[ >]", HTML)) == 1
    assert not re.findall(r"<script[^>]*\ssrc=", HTML)  # no script from anywhere else


def test_the_policy_allows_exactly_those_two_blocks_by_their_hash_so_an_edit_must_update_it():
    style = re.findall(r"<style>(.*?)</style>", HTML, re.S)[0]
    script = re.findall(r"<script>(.*?)</script>", HTML, re.S)[0]
    d = directives()
    assert d["style-src"] == "'self' " + digest(style), "the page's style changed: run the update in landing/README.md to refresh vercel.json"
    assert d["script-src"] == digest(script), "the page's script changed: run the update in landing/README.md to refresh vercel.json"


def test_the_policy_allows_nothing_else():
    d = directives()
    assert d["default-src"] == "'none'" and d["connect-src"] == "'none'" and d["base-uri"] == "'none'" and d["form-action"] == "'none'"
    assert d["frame-ancestors"] == "'none'" and d["img-src"] == "'self' data:"
    csp = RULES["/(.*)"]["Content-Security-Policy"]
    assert "unsafe-eval" not in csp and not re.search(r"(^|[\s;])\*", csp) and not re.search(r"\bhttps?:", csp)
    assert [name for name, value in d.items() if "'unsafe-inline'" in value] == ["style-src-attr"]  # the page has a few style="" attributes


def test_the_other_headers_are_set_and_images_are_not_cached_forever():
    top = RULES["/(.*)"]
    assert top["X-Content-Type-Options"] == "nosniff" and top["Referrer-Policy"] == "no-referrer" and top["X-Frame-Options"] == "DENY"
    assert int(re.search(r"max-age=(\d+)", top["Strict-Transport-Security"]).group(1)) >= 31_536_000
    assert RULES["/"]["Cache-Control"] == "no-cache" and RULES["/index.html"]["Cache-Control"] == "no-cache"
    assert "immutable" not in RULES["/images/(.*)"]["Cache-Control"]  # the picture files are not fingerprinted, so they may change


def test_nothing_in_the_page_loads_from_another_site_or_runs_as_an_attribute():
    for value in re.findall(r'\s(?:src|href)="([^"]*)"', HTML):
        assert value.startswith(("#", "images/", "privacy.html", "terms.html", "data:image/svg+xml")), value  # this page, its pictures and its two legal pages; links to WhatsApp are set by the script
    assert not re.search(r"\son[a-z]+\s*=", HTML), "an inline event handler would be blocked by the policy"
    assert "javascript:" not in HTML.lower()


LEGAL = ["privacy.html", "terms.html"]


def test_the_privacy_and_terms_pages_exist_and_are_linked_from_the_footer_and_from_each_other():
    footer = HTML[HTML.index("<footer>"):HTML.index("</footer>")]
    for name in LEGAL:
        assert (LANDING / name).exists() and f'href="{name}"' in footer, name
    assert 'href="terms.html"' in (LANDING / "privacy.html").read_text() and 'href="privacy.html"' in (LANDING / "terms.html").read_text()
    for name in LEGAL:
        page = (LANDING / name).read_text()
        assert '<a class="back" href="index.html">&larr; Back to the home page</a>' in page  # a visible way back, in an installed or a plain browser
        assert 'rel="stylesheet" href="legal.css"' in page and (LANDING / "legal.css").exists()


def test_the_legal_pages_have_no_script_no_inline_style_and_load_nothing_from_another_site():
    """They sit under the same policy, which allows no script on them and only their own stylesheet file."""
    for name in LEGAL:
        page = (LANDING / name).read_text()
        assert "<script" not in page.lower() and "<style" not in page.lower() and ' style="' not in page and not re.search(r"\son[a-z]+\s*=", page), name
        for value in re.findall(r'\s(?:src|href)="([^"]*)"', page):
            assert value.startswith(("#", "index.html", "privacy.html", "terms.html", "legal.css", "data:image/svg+xml")), (name, value)
        assert "<title>" in page and 'lang="en"' in page and 'name="viewport"' in page


def test_what_the_privacy_page_promises_is_what_the_home_page_really_does():
    """A privacy page that says 'no cookies, no outside requests' must stay true: these checks fail if the page starts to do otherwise."""
    privacy = (LANDING / "privacy.html").read_text()
    for promise in ("no accounts", "no cookies", "no analytics", "nothing from other websites", "WhatsApp"):
        assert promise.lower() in privacy.lower().replace("&ldquo;", '"').replace("&rdquo;", '"') or promise.lower() in privacy.lower(), promise
    assert not re.search(r"(document\.cookie|localStorage|sessionStorage|indexedDB|XMLHttpRequest|\bfetch\s*\(|sendBeacon|navigator\.geolocation)", HTML)  # no storage, no calls out
    assert "<form" not in HTML.lower() and "<input" not in HTML.lower()  # no forms: nothing is collected on the page
    assert not re.search(r"(google-analytics|googletagmanager|gtag\(|plausible|segment\.|hotjar|facebook\.net|fbq\()", HTML.lower())


def test_the_demo_buttons_open_a_real_looking_whatsapp_number_not_the_placeholder():
    number = re.search(r'whatsapp:\s*"(\d+)"', HTML).group(1)
    assert number != "910000000000", "the placeholder number is still there: the demo buttons would open a chat with nobody"
    assert re.fullmatch(r"91[6-9]\d{9}", number), number  # 91, then an Indian mobile number of ten digits starting 6 to 9


def test_every_picture_the_page_names_exists():
    for name in set(re.findall(r'src="images/([^"]+)"', HTML)):
        assert (LANDING / "images" / name).exists(), name


def test_the_landing_project_installs_and_builds_nothing_whatever_the_dashboard_says():
    """The first deploy failed because a setting meant for the app (`cd frontend && npm ci`) ran in this folder, where there is no
    frontend. The page is plain files, so the config states that, and it can never mention the app's folders or tools."""
    assert CONFIG["installCommand"].startswith("echo ") and CONFIG["buildCommand"].startswith("echo ")
    assert CONFIG["outputDirectory"] == "."
    text = json.dumps(CONFIG)
    for app_thing in ("frontend", "npm", "pip", "backend", "python"):
        assert app_thing not in text.lower(), app_thing


def test_no_secret_can_be_written_into_the_landing_config():
    text = json.dumps(CONFIG).lower()
    assert "env" not in CONFIG
    for word in ("password", "secret", "token", "api_key", "access_key"):
        assert word not in text, word


def test_the_repos_ignore_file_does_not_hide_the_landing_folder_from_its_own_project():
    lines = [line.strip() for line in (ROOT / ".vercelignore").read_text().splitlines()]
    assert "landing" not in lines and "landing/" not in lines  # a second project from this repo has Root Directory = landing
