"""Refreshes the Content-Security-Policy in landing/vercel.json after the landing page's inline style or script was edited.

    cd backend && .venv/bin/python scripts/update_landing_policy.py

The policy allows the home page's one inline style and one inline script by their hash, and stylesheet files from the same site (the Privacy and Terms pages use one), so any edit to them needs this. It changes nothing else.
tests/test_landing_config.py fails until it has been run.
"""
import base64
import hashlib
import json
import re
from pathlib import Path

LANDING = Path(__file__).resolve().parents[2] / "landing"


def digest(text: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode() + "'"


html = (LANDING / "index.html").read_text()
styles = re.findall(r"<style>(.*?)</style>", html, re.S)
scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
if len(styles) != 1 or len(scripts) != 1:
    raise SystemExit("The page must have exactly one inline <style> and one inline <script>.")
policy = "; ".join([
    "default-src 'none'", "img-src 'self' data:", f"style-src 'self' {digest(styles[0])}", "style-src-attr 'unsafe-inline'",
    f"script-src {digest(scripts[0])}", "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
])
config = json.loads((LANDING / "vercel.json").read_text())
for rule in config["headers"]:
    for header in rule["headers"]:
        if header["key"] == "Content-Security-Policy":
            header["value"] = policy
(LANDING / "vercel.json").write_text(json.dumps(config, indent=2) + "\n")
print("landing/vercel.json now allows exactly the page's current style and script.")
