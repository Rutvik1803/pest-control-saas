"""Write a sample bill to a file you can open in a browser. FAKE DATA ONLY: no database and no login needed.

    python scripts/sample_bill.py            # writes backend/sample-output/bill-paid.html and bill-unpaid.html
    open sample-output/bill-paid.html        # macOS: opens it in your browser; then try Print, Save as PDF

It uses the very same template and code as the real bill (GET /invoices/{id}/bill).
"""
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.invoices import render_bill  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "sample-output"

now = datetime.now(timezone.utc)
today = date.today()


def fake_invoice(paid: bool) -> dict:
    return {
        "id": 42, "invoice_number": "INV-00042", "status": "paid" if paid else "unpaid", "amount": Decimal("1234567.50"),
        "payment_method": "upi" if paid else None, "issued_at": now, "paid_at": now if paid else None, "job_id": 7,
        "service_completed_at": now - timedelta(days=1),
        "customer": {"id": 3, "name": "રમેશ શાહ (Ramesh Shah)", "phone": "9000000001",
                     "address": "12, Demo Society, Satellite Road, Ahmedabad 380015", "area": "Satellite"},
        "items": [
            {"service_id": 1, "service_name": "Cockroach - drilling treatment", "area_sqft": Decimal("1200"), "rate_per_sqft": Decimal("2.50"),
             "amount": Decimal("3000.00"), "warranty_months": 24, "warranty_ends_on": date(today.year + 2, today.month, min(today.day, 28))},
            {"service_id": 2, "service_name": "Cockroach - gel (pantry)", "area_sqft": Decimal("300"), "rate_per_sqft": Decimal("0.80"),
             "amount": Decimal("240.00"), "warranty_months": 0, "warranty_ends_on": None},
            {"service_id": 3, "service_name": "Termite - pre-construction", "area_sqft": Decimal("48000"), "rate_per_sqft": Decimal("25.00"),
             "amount": Decimal("1200000.00"), "warranty_months": 60, "warranty_ends_on": date(today.year + 5, today.month, min(today.day, 28))},
        ],
        "business": {"name": "Demo Pest Control", "phone": "9000000000", "address": "Demo Complex, Navrangpura, Ahmedabad",
                     "upi_id": "demopest@okaxis",
                     "warranty_terms": "The warranty covers reappearance of the treated pest.\nNot valid after renovation or structural changes."},
    }


OUT.mkdir(exist_ok=True)
for paid in (True, False):
    path = OUT / f"bill-{'paid' if paid else 'unpaid'}.html"
    path.write_text(render_bill(fake_invoice(paid)), encoding="utf-8")
    print(f"wrote {path}")
print("\nOpen one in your browser, for example:  open sample-output/bill-paid.html")
