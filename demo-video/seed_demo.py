"""Fresh demo data (all made up) for the demo video, made through the app's own API like real use.

    backend/.venv/bin/python demo-video/seed_demo.py        (the backend must be running on 127.0.0.1:8000)

Makes the business "Shah Pest Control (demo)" with an owner, an office staff member and two technicians, then fills it so every screen
has something to show. It leaves a few things UNDONE on purpose, so the video can do them live: Imran has a visit to finish (with a
photo), one finished job has no bill yet, one bill is unpaid, one technician is owed pay, and tomorrow's visits are not confirmed.
Refuses anything but a local, non-production database. All logins use one made-up password.
"""
import io, json, os, sys
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
os.chdir(ROOT / "backend")
import httpx, psycopg  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

from app.config import settings  # noqa: E402
from app.security import hash_password  # noqa: E402
from tests.helpers import dsn  # noqa: E402

PASSWORD = "Demo-Pest-2026"
API = "http://127.0.0.1:8000"
OWNER, STAFF, T1, T2 = "9000011001", "9000011002", "9000011003", "9000011004"
url = settings.migration_database_url
if settings.environment == "production" or urlparse(dsn(url)).hostname not in ("127.0.0.1", "localhost"):
    sys.exit("Refusing: a local, non-production database only.")

with psycopg.connect(dsn(url), autocommit=True) as conn:
    if conn.execute("SELECT 1 FROM users WHERE phone = ANY(%s)", ([OWNER, STAFF, T1, T2],)).fetchone():
        sys.exit("The demo business already exists. Nothing changed.")
    biz = conn.execute("INSERT INTO businesses (name) VALUES ('Shah Pest Control (demo)') RETURNING id").fetchone()[0]
    conn.execute("INSERT INTO users (business_id, name, phone, password_hash, role) VALUES (%s,'Asha Shah (owner)',%s,%s,'owner')", (biz, OWNER, hash_password(PASSWORD)))


def session(phone):
    c = httpx.Client(base_url=API, timeout=60)
    c.post("/auth/login", json={"phone": phone, "password": PASSWORD}).raise_for_status()
    return c


def ok(r):
    if r.status_code >= 400:
        sys.exit(f"{r.request.method} {r.request.url} -> {r.status_code} {r.text[:300]}")
    return r.json() if r.content else None


owner = session(OWNER)
today = date.fromisoformat(ok(owner.get("/overview"))["today"])
d = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731

ok(owner.patch("/business", json={"phone": "9000011000", "address": "12 Shyamal Society, Satellite, Ahmedabad", "upi_id": "shahpest@okaxis",
    "warranty_terms": "The warranty covers the treated area only. Please keep this bill. A free repeat visit is given if pests return within the warranty."}))
ok(owner.post("/users", json={"name": "Ravi Mehta (office staff)", "phone": STAFF, "password": PASSWORD, "role": "staff", "job_cut": "0.00"}))
t1 = ok(owner.post("/users", json={"name": "Imran Khan (technician)", "phone": T1, "password": PASSWORD, "role": "technician", "job_cut": "500.00"}))
t2 = ok(owner.post("/users", json={"name": "Zubin Mistry (technician)", "phone": T2, "password": PASSWORD, "role": "technician", "job_cut": "450.00"}))

svc = {}
for name, pest, rate, months in [("Cockroach - gel treatment", "cockroach", "2.50", 12), ("Cockroach - drilling", "cockroach", "4.00", 24),
                                 ("Termite - drilling", "termite", "12.00", 60), ("Rodent - baiting", "rodent", "1.50", 6)]:
    svc[name] = ok(owner.post("/services", json={"name": name, "pest_type": pest, "rate_per_sqft": rate, "warranty_months": months}))["id"]

people = [("Mehul Patel", "9000022001", "Satellite", "12, Shyamal Society"), ("Nita Desai", "9000022002", "Bopal", "4, Bopal Heights"),
          ("Kiran Joshi", "9000022003", "Naranpura", "21, Naranpura Flats"), ("Hetal Trivedi", "9000022004", "Vastrapur", "7, Lake View Apartments"),
          ("Sanjay Bhatt", "9000022005", "Maninagar", "33, Maninagar Society"), ("Priya Nair", "9000022006", "Thaltej", "9, Skyline Tower"),
          ("Dhruv Parmar", "9000022007", "Prahlad Nagar", "15, Corporate Road"), ("Anjali Vyas", "9000022008", "Navrangpura", "2, Law Garden Lane")]
cust = [ok(owner.post("/customers", json={"name": n, "phone": p, "area": a, "address": ad, "notes": "Prefers morning visits" if i == 0 else None}))["id"]
        for i, (n, p, a, ad) in enumerate(people)]


def job(customer, lines, tech=None, when=None, notes=None):
    body = {"customer_id": customer, "lines": [{"service_id": svc[s], "area_sqft": a} for s, a in lines]}
    if tech:
        body["technician_id"] = tech["id"]
    if when:
        body["scheduled_date"] = when
    if notes:
        body["notes"] = notes
    return ok(owner.post("/jobs", json=body))


j_paid = job(cust[0], [("Cockroach - drilling", "1200")], t1, d(0), "Kitchen and bathroom drains")
j_unpaid = job(cust[1], [("Termite - drilling", "900"), ("Cockroach - gel treatment", "400")], t1, d(0))
j_nobill = job(cust[2], [("Rodent - baiting", "1500")], t2, d(0))
j_live = job(cust[3], [("Cockroach - gel treatment", "800")], t1, d(0), "Call before arriving. Gate code is at the security desk.")  # Imran finishes this one in the video
for c, s, a, t in [(cust[4], "Cockroach - drilling", "1000", t1), (cust[5], "Termite - drilling", "1400", t2), (cust[6], "Rodent - baiting", "600", t1)]:
    job(c, [(s, a)], t, d(1))
job(cust[7], [("Cockroach - gel treatment", "700")], t2, d(5))
job(cust[0], [("Termite - drilling", "1100")])  # a quote: no technician or date yet

tech1, tech2 = session(T1), session(T2)
img = Image.new("RGB", (1200, 900), (214, 232, 214))
dr = ImageDraw.Draw(img)
dr.rectangle((80, 80, 1120, 820), outline=(8, 103, 51), width=14)
dr.text((120, 120), "Demo photo: treated area (made up)", fill=(8, 103, 51))
buf = io.BytesIO()
img.save(buf, "JPEG")
buf.seek(0)
ok(tech1.post(f"/my/jobs/{j_paid['id']}/photos", files={"file": ("treated-area.jpg", buf, "image/jpeg")}))
ok(tech1.post(f"/my/jobs/{j_paid['id']}/complete", json={"notes": "Treated kitchen, bathroom and drains. Customer shown the gel points."}))
ok(tech1.post(f"/my/jobs/{j_unpaid['id']}/complete", json={"notes": "Termite drilling done along the front wall."}))
ok(tech2.post(f"/my/jobs/{j_nobill['id']}/complete", json={}))

inv1 = ok(owner.post(f"/jobs/{j_paid['id']}/invoice"))
ok(owner.post(f"/invoices/{inv1['id']}/pay", json={"payment_method": "upi"}))
ok(owner.post(f"/jobs/{j_unpaid['id']}/invoice"))

ok(owner.patch(f"/customers/{cust[6]}", json={"whatsapp_opt_out": True}))
with psycopg.connect(dsn(url), autocommit=True) as conn:  # one warranty close to ending, to show that screen (made-up date)
    conn.execute("UPDATE job_items SET warranty_ends_on = %s WHERE business_id = %s AND job_id = %s", (d(18), biz, j_nobill["id"]))
print(json.dumps({"business_id": biz, "owner": OWNER, "staff": STAFF, "technicians": [T1, T2], "password": PASSWORD, "live_visit_job": j_live["id"], "unbilled_job": j_nobill["id"]}))
