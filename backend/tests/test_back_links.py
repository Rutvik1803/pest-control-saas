"""The printable pages (bill, payout receipt, service report) are made by the server, outside the app's own screens. In an installed
app (a phone's home screen) there is no browser back button, so each page carries a plain link back to the screen it came from.
It is a link, not a script, because these pages are served under a policy that allows no script at all."""
import re
from pathlib import Path

import pytest

from app.config import settings
from tests.shop import TODAY

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")

TEMPLATES = Path(__file__).resolve().parents[1] / "app" / "templates"
POLICY = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"


def the_back_link(html: str):
    found = re.findall(r'<nav class="back"[^>]*><a href="([^"]*)">([^<]*)</a></nav>', html)
    assert len(found) == 1, "exactly one back link"
    return found[0]


def check_page(response, href: str, label_words: str):
    assert response.status_code == 200, response.text
    page = response.text
    link, label = the_back_link(page)
    assert link == href and label_words in label and "&larr;" in label
    assert page.index('class="back"') < page.index('class="page"'), "the way back comes first, before the document"
    assert re.search(r"@media print \{ \.back \{ display: none; \} \}", page), "it is not printed on the paper copy"
    assert "<script" not in page.lower() and "javascript:" not in page.lower() and " onclick" not in page.lower()  # the policy allows none
    assert response.headers["content-security-policy"] == POLICY  # unchanged: still no script, no frames, no forms


def make_invoice(shop):
    job = shop.completed_job()
    response = shop.boss.post(f"/jobs/{job['id']}/invoice")
    assert response.status_code in (200, 201), response.text
    return job, response.json()


def test_the_bill_links_back_to_the_bill_screen(shop):
    _, invoice = make_invoice(shop)
    check_page(shop.boss.get(f"/invoices/{invoice['id']}/bill"), f"/money/bills/{invoice['id']}", "Back to the bill")


def test_the_service_report_links_back_to_the_job_screen(shop):
    job = shop.completed_job()
    check_page(shop.boss.get(f"/jobs/{job['id']}/report"), f"/jobs/{job['id']}", "Back to the job")


def test_the_payout_receipt_links_back_to_the_receipt_screen(shop):
    tech = shop.technician()
    job = shop.completed_job(tech=tech)
    paid = shop.boss.post("/payouts/pay", json={"technician_id": tech["id"], "job_ids": [job["id"]]})
    assert paid.status_code in (200, 201), paid.text
    payout_id = paid.json()["payout_id"]
    check_page(shop.boss.get(f"/payouts/{payout_id}/receipt"), f"/money/payouts/{payout_id}", "Back to the receipt")


def test_each_link_points_at_a_screen_that_exists_in_the_app():
    """The three targets are routes of the React app (frontend/src/App.tsx), so a renamed route would be noticed here."""
    routes = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "App.tsx").read_text()
    for route in ('path="money/bills/:id"', 'path="jobs/:id"', 'path="money/payouts/:id"'):
        assert route in routes, route


def test_the_id_in_each_link_can_only_be_a_number():
    """`|int` is what stops an odd value from leaving the address, so a template edit that drops it is caught."""
    for name, expression in (("bill.html", "invoice.id"), ("payout_receipt.html", "payout.payout_id"), ("service_report.html", "report.job_id")):
        source = (TEMPLATES / name).read_text()
        assert "{{ %s|int }}" % expression in source, name
        assert source.count('<nav class="back"') == 1 and "<script" not in source.lower()
