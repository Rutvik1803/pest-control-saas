"""Throwaway end-to-end + security probe. Starts its OWN dev and production servers, uses temporary
businesses, and always cleans up. Run from backend/ with the venv active:  python scripts/e2e_check.py   (needs the Docker database up)"""
import concurrent.futures as cf
import shutil
import tempfile
import json
import os
import secrets
import statistics
import subprocess
import sys
import time

sys.path.insert(0, os.getcwd())
UPLOADS = tempfile.mkdtemp(prefix="e2e-uploads-")             # photos made by this check live here and are deleted at the end
os.environ["UPLOAD_DIR"] = UPLOADS
os.environ["RATE_LIMIT_LOGIN_PER_MINUTE"] = "1000000"         # this script makes hundreds of logins from one address;
os.environ["RATE_LIMIT_PER_MINUTE"] = "1000000"               # the limits themselves are tested on a second server below
import httpx  # noqa: E402
import psycopg  # noqa: E402

from app.config import settings  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.timeutil import today_local  # noqa: E402

DEV, PROD = "http://127.0.0.1:8765", "http://127.0.0.1:8766"
FRONTEND = "http://localhost:5173"
EVIL = "https://evil.example"
results, findings = [], []
dsn = settings.migration_database_url.replace("postgresql+psycopg", "postgresql", 1)


def check(name, ok, detail=""):
    ok = bool(ok)  # a check may compute a value (such as a timestamp); only its truthiness matters
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"   [{detail}]" if (detail and not ok) else ""))


def note(text):
    findings.append(text)
    print("NOTE  " + text)


def section(title):
    print(f"\n=== {title} ===")


def client(base=DEV, **kw):
    return httpx.Client(base_url=base, timeout=20, **kw)


def j(r):
    try:
        return r.json()
    except Exception:
        return None


def start_server(port, extra_env=None):
    env = {**os.environ, **(extra_env or {})}
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port), "--no-server-header"],  # as in the Dockerfile
                         env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        try:
            if httpx.get(f"http://127.0.0.1:{port}/health", timeout=1).status_code == 200:
                return p
        except Exception:
            time.sleep(0.25)
    p.terminate()
    raise RuntimeError("server did not start")


def make_business(db):
    pw = secrets.token_hex(10)
    b = db.execute("INSERT INTO businesses (name) VALUES ('e2e-temp') RETURNING id").fetchone()[0]
    phone = "8" + "".join(str(secrets.randbelow(10)) for _ in range(9))
    u = db.execute("INSERT INTO users (business_id,name,phone,password_hash,role) VALUES (%s,'Boss',%s,%s,'owner') RETURNING id",
                   (b, phone, hash_password(pw))).fetchone()[0]
    return {"b": b, "u": u, "phone": phone, "pw": pw}


def login(c, phone, pw, **kw):
    return c.post("/auth/login", json={"phone": phone, "password": pw}, **kw)


def rand_phone():
    return "6" + "".join(str(secrets.randbelow(10)) for _ in range(9))


def main():
    db = psycopg.connect(dsn, autocommit=True)
    A = make_business(db)
    B = make_business(db)
    dev = prod = None
    try:
        dev = start_server(8765)

        section("1. Health, docs, headers")
        c = client()
        r = c.get("/health")
        check("GET /health -> 200 ok", r.status_code == 200 and j(r) == {"status": "ok"})
        check("security headers present", r.headers.get("x-content-type-options") == "nosniff"
              and r.headers.get("x-frame-options") == "DENY" and r.headers.get("referrer-policy") == "no-referrer")
        check("dev: /docs reachable", c.get("/docs").status_code == 200)
        paths = set(j(c.get("/openapi.json"))["paths"])
        check("openapi lists all 61 paths", paths == {"/health", "/auth/login", "/auth/logout", "/auth/me", "/users",
                                                    "/users/{user_id}/deactivate", "/users/{user_id}/reactivate",
                                                    "/customers", "/customers/{customer_id}", "/services", "/services/{service_id}",
                                                    "/quotes/calculate", "/users/{user_id}/pay", "/jobs", "/jobs/{job_id}",
                                                    "/jobs/{job_id}/cancel", "/jobs/{job_id}/complete", "/my/jobs",
                                                    "/my/jobs/{job_id}", "/my/jobs/{job_id}/complete", "/business", "/invoices",
                                                    "/invoices/{invoice_id}", "/invoices/{invoice_id}/bill",
                                                    "/invoices/{invoice_id}/pay", "/invoices/{invoice_id}/undo-payment",
                                                    "/jobs/{job_id}/invoice", "/payouts/summary", "/payouts/jobs",
                                                    "/payouts/jobs/{job_id}", "/payouts/pay", "/payouts/history",
                                                    "/payouts/{payout_id}", "/payouts/{payout_id}/receipt",
                                                    "/payouts/{payout_id}/void", "/reminders", "/reminders/settings",
                                                    "/reminders/{reminder_id}", "/reminders/{reminder_id}/sent",
                                                    "/reminders/{reminder_id}/skip", "/reminders/{reminder_id}/reopen",
                                                    "/reminders/{reminder_id}/opt-out", "/jobs/{job_id}/confirm",
                                                    "/jobs/{job_id}/unconfirm", "/auth/change-password", "/users/{user_id}/reset-password",
                                                    "/warranties", "/overview", "/audit", "/jobs/{job_id}/photos", "/my/jobs/{job_id}/photos",
                                                    "/photos/{photo_id}", "/jobs/{job_id}/report", "/customers/{customer_id}/export",
                                                    "/customers/{customer_id}/erase", "/ready", "/technicians",
                                                    "/push/config", "/push/subscriptions", "/push/unsubscribe", "/push/test"}, str(paths))
        check("no 'Server' header: the software is not announced", "server" not in r.headers, r.headers.get("server", ""))
        for header, expected in (("cache-control", "no-store"), ("content-security-policy", "default-src 'none'; frame-ancestors 'none'")):
            check(f"JSON answers carry {header}: {expected}", r.headers.get(header) == expected, r.headers.get(header, ""))

        section("2. Login, sessions, logout (A's owner)")
        owner = client()
        r = login(owner, A["phone"], "wrong-wrong-wrong")
        r2 = login(client(), "0000011111", "whatever-12345")
        check("wrong password -> 401", r.status_code == 401)
        check("unknown phone -> same 401 and same body", r2.status_code == 401 and j(r) == j(r2), f"{j(r)} vs {j(r2)}")
        r = login(owner, A["phone"], A["pw"])
        sc = r.headers.get("set-cookie", "").lower()
        check("login -> 200 with user, no hash/password in body", r.status_code == 200 and "pass" not in r.text.lower()
              and "hash" not in r.text.lower() and j(r)["role"] == "owner")
        check("cookie is HttpOnly + SameSite=lax", "httponly" in sc and "samesite=lax" in sc)
        check("GET /me with cookie -> 200", owner.get("/auth/me").status_code == 200)
        check("GET /me without cookie -> 401", client().get("/auth/me").status_code == 401)
        bad = client(); bad.cookies.set("session", "x" * 43)
        check("GET /me with garbage cookie -> 401", bad.get("/auth/me").status_code == 401)
        tok1 = owner.cookies.get("session")
        second = client(); login(second, A["phone"], A["pw"])
        check("every login issues a NEW token (no session fixation)", tok1 != second.cookies.get("session"))
        stolen = client(); stolen.cookies.set("session", tok1)
        check("copied cookie works while logged in", stolen.get("/auth/me").status_code == 200)
        check("POST /logout -> 200", owner.post("/auth/logout").status_code == 200)
        check("copied cookie is DEAD after logout", stolen.get("/auth/me").status_code == 401)
        check("other device still logged in", second.get("/auth/me").status_code == 200)
        check("logout with no session is harmless", client().post("/auth/logout").status_code == 200)

        section("3. Team management (A's owner)")
        boss = client(); login(boss, A["phone"], A["pw"])
        techs = {}
        for key in ("main", "lock", "brute", "timing"):
            ph, pw = rand_phone(), secrets.token_hex(8)
            r = boss.post("/users", json={"name": f"Tech {key}", "phone": ph, "password": pw, "role": "technician"})
            check(f"POST /users creates technician '{key}' -> 201", r.status_code == 201 and "password" not in r.text.lower())
            techs[key] = {"id": j(r)["id"], "phone": ph, "pw": pw}
        r = boss.get("/users")
        check("GET /users lists owner + 4 technicians", r.status_code == 200 and len(j(r)) == 5, r.text[:200])
        check("duplicate phone -> 409", boss.post("/users", json={"name": "Dup", "phone": techs["main"]["phone"],
              "password": "a-long-password", "role": "staff"}).status_code == 409)
        r = boss.post("/users", json={"name": "Staff", "phone": rand_phone(), "password": "a-long-password", "role": "staff"})
        staff_id = j(r)["id"]
        staff_phone = db.execute("SELECT phone FROM users WHERE id=%s", (staff_id,)).fetchone()[0]

        tech = client(); check("technician logs in", login(tech, techs["main"]["phone"], techs["main"]["pw"]).status_code == 200)
        check("technician cannot list team (403)", tech.get("/users").status_code == 403)
        check("technician cannot add users (403)", tech.post("/users", json={"name": "x", "phone": rand_phone(),
              "password": "a-long-password", "role": "staff"}).status_code == 403)
        check("technician cannot deactivate anyone (403)", tech.post(f"/users/{staff_id}/deactivate").status_code == 403)
        stf = client(); login(stf, staff_phone, "a-long-password")
        check("staff cannot manage team (403)", stf.get("/users").status_code == 403)

        check("owner can't deactivate themself (400)", boss.post(f"/users/{A['u']}/deactivate").status_code == 400)
        check("deactivate technician -> 200", boss.post(f"/users/{techs['main']['id']}/deactivate").status_code == 200)
        check("their live session dies at once (401)", tech.get("/auth/me").status_code == 401)
        check("they can no longer log in (401)", login(client(), techs["main"]["phone"], techs["main"]["pw"]).status_code == 401)
        check("reactivate -> 200", boss.post(f"/users/{techs['main']['id']}/reactivate").status_code == 200)
        check("they can log in again", login(client(), techs["main"]["phone"], techs["main"]["pw"]).status_code == 200)

        section("4. Lockout and brute force")
        lc = client()
        codes = [login(lc, techs["lock"]["phone"], "wrong-wrong-wrong").status_code for _ in range(5)]
        check("5 wrong passwords -> all 401", codes == [401] * 5, str(codes))
        r = login(lc, techs["lock"]["phone"], techs["lock"]["pw"])
        check("locked: CORRECT password refused, same message", r.status_code == 401 and j(r)["detail"] == "Invalid phone or password.")
        boss.post(f"/users/{techs['lock']['id']}/reactivate")
        check("owner unlocks via reactivate -> login works", login(client(), techs["lock"]["phone"], techs["lock"]["pw"]).status_code == 200)

        def guess(_):
            with client() as cc:
                return login(cc, techs["brute"]["phone"], "guess-" + secrets.token_hex(4)).status_code
        with cf.ThreadPoolExecutor(30) as ex:
            codes = list(ex.map(guess, range(30)))
        check("30 PARALLEL wrong guesses: all 401, none 500", set(codes) == {401}, str(sorted(set(codes))))
        check("...and the account is locked afterwards",
              login(client(), techs["brute"]["phone"], techs["brute"]["pw"]).status_code == 401)

        section("5. Timing (account enumeration)")
        def timed(ph):
            t = time.perf_counter(); login(client(), ph, "wrong-wrong-wrong"); return time.perf_counter() - t
        unknown = statistics.median(timed("0000022222") for _ in range(4))
        known = statistics.median(timed(techs["timing"]["phone"]) for _ in range(4))
        ratio = max(unknown, known) / min(unknown, known)
        check(f"unknown vs known phone take similar time (ratio {ratio:.2f})", ratio < 2.5, f"{unknown:.3f}s vs {known:.3f}s")

        section("6. Hostile input (must never cause a 500)")
        def post(path, body=None, **kw):
            return boss.post(path, json=body, **kw) if body is not None else boss.post(path, **kw)
        probes = {
            "SQL injection in login phone": lambda: client().post("/auth/login", json={"phone": "' OR '1'='1' --", "password": "x"}),
            "SQL injection in login password": lambda: client().post("/auth/login", json={"phone": "9999999999", "password": "'; DROP TABLE users;--"}),
            "NUL byte in login phone": lambda: client().post("/auth/login", json={"phone": "12345\u000067890", "password": "x"}),
            "NUL byte in team member name": lambda: post("/users", {"name": "a\u0000b", "phone": rand_phone(), "password": "a-long-password", "role": "staff"}),
            "NUL byte in team member password": lambda: post("/users", {"name": "ok", "phone": rand_phone(), "password": "a-long\u0000-password", "role": "staff"}),
            "emoji / unicode name": lambda: post("/users", {"name": "रमेश 🐜 O'Brien", "phone": rand_phone(), "password": "a-long-password", "role": "staff"}),
            "huge int in URL": lambda: boss.post("/users/99999999999999999999/deactivate"),
            "negative int in URL": lambda: boss.post("/users/-5/deactivate"),
            "non-numeric id in URL": lambda: boss.post("/users/abc/deactivate"),
            "invalid JSON body": lambda: client().post("/auth/login", content=b"{not json", headers={"content-type": "application/json"}),
            "wrong content type": lambda: client().post("/auth/login", content=b"phone=1&password=2", headers={"content-type": "text/plain"}),
            "JSON array instead of object": lambda: client().post("/auth/login", json=[1, 2, 3]),
            "numbers instead of strings": lambda: client().post("/auth/login", json={"phone": 12345678, "password": 5}),
            "null values": lambda: client().post("/auth/login", json={"phone": None, "password": None}),
            "200+ char password": lambda: client().post("/auth/login", json={"phone": "9999999999", "password": "p" * 5000}),
            "2 MB request body": lambda: client().post("/auth/login", json={"phone": "9999999999", "password": "p" * 2_000_000}),
        }
        for name, fn in probes.items():
            try:
                r = fn()
                check(f"{name} -> {r.status_code} (not 5xx)", r.status_code < 500, r.text[:120])
                if name == "2 MB request body" and r.status_code not in (413, 422):
                    note(f"2 MB body answered {r.status_code}: there is no request size limit yet")
                if r.status_code >= 500 and "Traceback" in r.text:
                    note("a 500 leaked a stack trace")
            except Exception as e:
                check(f"{name} -> request failed", False, repr(e)[:120])

        r = post("/users", {"name": "<script>alert(1)</script>", "phone": rand_phone(), "password": "a-long-password", "role": "staff"})
        check("script tag in name is stored as plain data, served as JSON",
              r.status_code == 201 and r.headers["content-type"].startswith("application/json")
              and r.headers.get("x-content-type-options") == "nosniff")
        mass = {"name": "Mass", "phone": rand_phone(), "password": "a-long-password", "role": "technician",
                "business_id": B["b"], "is_active": False, "id": 1, "password_hash": "x", "failed_login_count": 99}
        r = post("/users", mass)
        row = db.execute("SELECT business_id, is_active, failed_login_count, password_hash FROM users WHERE id=%s", (j(r).get("id", -1),)).fetchone() or (None, None, None, "")
        check("mass assignment ignored (own business, active, clean counters, real hash)",
              r.status_code == 201 and row[0] == A["b"] and row[1] is True and row[2] == 0 and row[3].startswith("$argon2"), f"HTTP {r.status_code} {r.text[:150]} row={row[:3]}")
        check("role 'owner' via API -> 422", post("/users", {**mass, "phone": rand_phone(), "role": "owner"}).status_code == 422)
        check("DELETE /users -> 405", boss.delete("/users").status_code == 405)
        check("GET /auth/login -> 405", client().get("/auth/login").status_code == 405)
        check("unknown path -> 404", client().get("/nope").status_code == 404)

        section("7. Another business (B) must not touch A")
        bboss = client(); login(bboss, B["phone"], B["pw"])
        ids_b = {m["id"] for m in j(bboss.get("/users"))}
        check("B's team list contains none of A's people", not (ids_b & {A["u"], staff_id, *[t["id"] for t in techs.values()]}))
        ids_a = {m["id"] for m in j(boss.get("/users"))}
        check("A's team list contains none of B's people", B["u"] not in ids_a)
        victim = techs["timing"]["id"]
        r_real = bboss.post(f"/users/{victim}/deactivate")
        r_none = bboss.post("/users/999999999/deactivate")
        check("B deactivating A's person -> 404, same as a missing id", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("A's person is untouched", db.execute("SELECT is_active FROM users WHERE id=%s", (victim,)).fetchone()[0] is True)
        check("B cannot reactivate A's person -> 404", bboss.post(f"/users/{techs['lock']['id']}/reactivate").status_code == 404)
        check("B cannot take A's phone number (409)", bboss.post("/users", json={"name": "t", "phone": techs["main"]["phone"],
              "password": "a-long-password", "role": "staff"}).status_code == 409)
        check("A's cookie never reveals B (/me shows A)", j(boss.get("/auth/me"))["business_id"] == A["b"])

        section("7b. Customers")
        tech2 = client(); login(tech2, techs["main"]["phone"], techs["main"]["pw"])
        r = boss.post("/customers", json={"name": "Mehul Shah", "phone": "98765 43210", "area": "Satellite", "address": "12 Shyamal", "notes": "dog"})
        cust = j(r)
        check("owner adds a customer -> 201, phone cleaned", r.status_code == 201 and cust["phone"] == "9876543210")
        stf2 = client(); login(stf2, staff_phone, "a-long-password")
        check("staff can add a customer -> 201", stf2.post("/customers", json={"name": "Asha Patel", "phone": "9123456780"}).status_code == 201)
        check("technician cannot use customers (403)", tech2.get("/customers").status_code == 403 and tech2.post("/customers", json={"name": "x", "phone": "9000000000"}).status_code == 403)
        check("anonymous cannot use customers (401)", client().get("/customers").status_code == 401)
        check("search by name part, any case", [c["name"] for c in j(boss.get("/customers", params={"q": "MEHU"}))] == ["Mehul Shah"])
        check("search by last 4 digits of phone", [c["name"] for c in j(boss.get("/customers", params={"q": "3210"}))] == ["Mehul Shah"])
        check("search by area", [c["name"] for c in j(boss.get("/customers", params={"q": "satell"}))] == ["Mehul Shah"])
        check("a lone % is not a wildcard (matches nobody)", j(boss.get("/customers", params={"q": "%"})) == [])
        r = boss.get("/customers", params={"q": "'; DROP TABLE customers;--"})
        check("SQL injection in search -> 200, empty, table intact", r.status_code == 200 and j(r) == [] and boss.get("/customers").status_code == 200)
        check("NUL in search -> 422", boss.get("/customers", params={"q": "a\u0000b"}).status_code == 422)
        check("NUL in customer name -> 422", boss.post("/customers", json={"name": "a\u0000b", "phone": "9000000000"}).status_code == 422)
        check("limit=101 -> 422", boss.get("/customers", params={"limit": 101}).status_code == 422)
        check("huge customer id -> 422", boss.get("/customers/99999999999999999999").status_code == 422)
        check("oversized notes -> 422", boss.post("/customers", json={"name": "x", "phone": "9000000000", "notes": "n" * 2001}).status_code == 422)
        r = boss.patch(f"/customers/{cust['id']}", json={"notes": None, "business_id": B["b"]})
        check("partial edit clears notes, keeps the rest, ignores business_id",
              r.status_code == 200 and j(r)["notes"] is None and j(r)["name"] == "Mehul Shah"
              and db.execute("SELECT business_id FROM customers WHERE id=%s", (cust["id"],)).fetchone()[0] == A["b"])
        check("empty edit -> 422", boss.patch(f"/customers/{cust['id']}", json={}).status_code == 422)
        r_real = bboss.get(f"/customers/{cust['id']}")
        r_none = bboss.get("/customers/999999999")
        check("B reading A's customer -> 404, same as a missing id", r_real.status_code == 404 and j(r_real) == j(r_none))
        r = bboss.patch(f"/customers/{cust['id']}", json={"name": "Hacked"})
        check("B editing A's customer -> 404, and it is unchanged",
              r.status_code == 404 and db.execute("SELECT name FROM customers WHERE id=%s", (cust["id"],)).fetchone()[0] == "Mehul Shah")
        check("B's search cannot find A's customers", j(bboss.get("/customers", params={"q": "mehul"})) == [] and j(bboss.get("/customers")) == [])
        r = boss.post("/customers", json={"name": "Evil", "phone": "9000000000"}, headers={"Origin": EVIL})
        check("customer change from an evil origin -> 403", r.status_code == 403)

        section("7c. Price list, quote calculator, technician pay")
        r = boss.post("/services", json={"name": "Drilling", "pest_type": "cockroach", "rate_per_sqft": "2.50", "warranty_months": 24})
        svc = j(r)["id"] if r.status_code == 201 else -1
        check("owner adds a service -> 201, rate comes back as exact text", r.status_code == 201 and j(r)["rate_per_sqft"] == "2.50", r.text[:120])
        stf3 = client(); login(stf3, staff_phone, "a-long-password")
        tech3 = client(); login(tech3, techs["main"]["phone"], techs["main"]["pw"])
        check("staff can see the price list", stf3.get("/services").status_code == 200)
        check("staff cannot add or change prices (403)", stf3.post("/services", json={"name": "X", "pest_type": "other", "rate_per_sqft": "1"}).status_code == 403
              and stf3.patch(f"/services/{svc}", json={"rate_per_sqft": "0"}).status_code == 403)
        check("technician cannot see prices or calculate (403)", tech3.get("/services").status_code == 403
              and tech3.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "100"}]}).status_code == 403)
        check("anonymous cannot see prices (401)", client().get("/services").status_code == 401)

        def calc(c, area, **extra):
            return c.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": area}], **extra})
        check("1200 sq ft x 2.50 = 3000.00", j(calc(boss, "1200"))["total"] == "3000.00")
        check("staff can calculate too", j(calc(stf3, "400"))["total"] == "1000.00")
        r = boss.patch(f"/services/{svc}", json={"rate_per_sqft": "0.25"})
        check("owner changes the rate -> 200", r.status_code == 200 and j(r)["rate_per_sqft"] == "0.25")
        check("rounding is half-up: 10.10 x 0.25 = 2.53", j(calc(boss, "10.10"))["total"] == "2.53")

        missed = []
        for i in range(15):
            rate = f"{i + 1}.00"
            pr = boss.patch(f"/services/{svc}", json={"rate_per_sqft": rate})
            stored = db.execute("SELECT rate_per_sqft FROM services WHERE id=%s", (svc,)).fetchone()[0]
            if pr.status_code != 200 or str(stored) != rate:
                missed.append(i)
        check("a price change is already saved when the response arrives (15 times)", missed == [], str(missed))
        boss.patch(f"/services/{svc}", json={"rate_per_sqft": "2.50"})

        hostile = {"NaN": "NaN", "Infinity": "Infinity", "1e999": "1e999", "1e308 number": 1e308, "negative": "-5", "zero": 0,
                   "3 decimals": "1.234", "text": "abc", "null": None, "huge string": "9" * 5000, "NUL": "1\u00002", "array": [1], "object": {"a": 1}}
        bad = {k: calc(boss, v).status_code for k, v in hostile.items()}
        check("hostile areas never cause a 5xx, all refused (422)", all(code == 422 for code in bad.values()), str(bad))
        badrate = {k: boss.patch(f"/services/{svc}", json={"rate_per_sqft": v}).status_code for k, v in hostile.items() if k != "zero"}
        check("hostile rates never cause a 5xx, all refused (422)", all(code == 422 for code in badrate.values()), str(badrate))
        check("NUL in service name -> 422", boss.post("/services", json={"name": "a\u0000b", "pest_type": "other", "rate_per_sqft": "1"}).status_code == 422)
        check("SQL in service name is just text", boss.post("/services", json={"name": "'; DROP TABLE services;--", "pest_type": "other", "rate_per_sqft": "1"}).status_code == 201
              and boss.get("/services").status_code == 200)
        big = boss.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "50000"}] * 20})
        check("20 lines of 50,000 sq ft -> clean answer, not a crash", big.status_code in (200, 422), str(big.status_code))
        check("too many lines -> 422", boss.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "1"}] * 21}).status_code == 422)

        t_id = techs["main"]["id"]
        r = boss.patch(f"/users/{t_id}/pay", json={"job_cut": "650.50"})
        check("owner sets a technician's pay", r.status_code == 200 and j(r)["job_cut"] == "650.50")
        q = j(calc(boss, "1200", technician_id=t_id))
        check("owner sees total, technician pay, and what the business keeps",
              (q["total"], q["technician_cut"], q["owner_keeps"]) == ("3000.00", "650.50", "2349.50"), str(q))
        check("staff asking for technician pay -> 403, nothing leaked", (lambda rr: rr.status_code == 403 and "650" not in rr.text)(calc(stf3, "100", technician_id=t_id)))
        check("staff cannot change pay (403)", stf3.patch(f"/users/{t_id}/pay", json={"job_cut": "1"}).status_code == 403)
        check("pay for a staff member -> 400", boss.patch(f"/users/{staff_id}/pay", json={"job_cut": "100"}).status_code == 400)
        check("technician cannot see the team list or pay (403)", tech3.get("/users").status_code == 403)
        check("technician pay is never in /auth/me", "cut" not in tech3.get("/auth/me").text.lower())

        r_real = bboss.patch(f"/services/{svc}", json={"rate_per_sqft": "0.01"})
        r_none = bboss.patch("/services/999999999", json={"rate_per_sqft": "0.01"})
        check("B changing A's price -> 404, same as a missing id", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("A's price is untouched", str(db.execute("SELECT rate_per_sqft FROM services WHERE id=%s", (svc,)).fetchone()[0]) == "2.50")
        check("B's price list does not contain A's services", j(bboss.get("/services", params={"include_inactive": True})) == [])
        rq = bboss.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "100"}]})
        check("B quoting with A's service -> 404, rate not leaked", rq.status_code == 404 and "2.5" not in rq.text)
        rt = bboss.patch(f"/users/{t_id}/pay", json={"job_cut": "1"})
        check("B changing A's technician pay -> 404, unchanged",
              rt.status_code == 404 and str(db.execute("SELECT job_cut FROM users WHERE id=%s", (t_id,)).fetchone()[0]) == "650.50")
        rb = bboss.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "100"}], "technician_id": t_id})
        check("B using A's technician in a quote -> 404", rb.status_code == 404)
        check("price change from an evil origin -> 403", boss.patch(f"/services/{svc}", json={"rate_per_sqft": "0"}, headers={"Origin": EVIL}).status_code == 403)
        check("quote from an evil origin -> 403", boss.post("/quotes/calculate", json={"lines": [{"service_id": svc, "area_sqft": "1"}]}, headers={"Origin": EVIL}).status_code == 403)
        check("rate change is audited with old and new rate",
              db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND action='service_rate_changed' AND detail ? 'from' AND detail ? 'to'", (A["b"],)).fetchone()[0] >= 1)

        section("7d. Jobs, the technician's view, and completing")
        import datetime as _dt
        today = today_local().isoformat()
        tomorrow = (today_local() + _dt.timedelta(days=1)).isoformat()
        tmain, tother = techs["main"], techs["timing"]
        main_c = client(); login(main_c, tmain["phone"], tmain["pw"])
        other_c = client(); login(other_c, tother["phone"], tother["pw"])
        line = [{"service_id": svc, "area_sqft": "1200"}]

        def new_job(c, **extra):
            return c.post("/jobs", json={"customer_id": cust["id"], "lines": line, **extra})
        r = new_job(boss)
        check("a quote becomes a job (quoted), price copied", r.status_code == 201 and j(r)["status"] == "quoted" and j(r)["total_amount"] == "3000.00", r.text[:150])
        r = new_job(boss, technician_id=tmain["id"], scheduled_date=tomorrow)
        later_job = j(r)["id"]
        check("technician + date -> scheduled, technician's pay copied", r.status_code == 201 and j(r)["status"] == "scheduled" and j(r)["technician_cut"] == "650.50")
        r = new_job(stf3, technician_id=tmain["id"], scheduled_date=today)
        todays = j(r)
        check("staff can schedule, but sees no technician pay", r.status_code == 201 and todays["technician_cut"] is None and "650.50" not in r.text)
        check("technician cannot use office job endpoints (403)", tech3.get("/jobs").status_code == 403 and main_c.post("/jobs", json={}).status_code == 403)
        check("anonymous cannot use job endpoints (401)", client().get("/jobs").status_code == 401 and client().get("/my/jobs").status_code == 401)

        mine = j(main_c.get("/my/jobs"))
        check("technician sees today's own job", [m["id"] for m in mine] == [todays["id"]], str([m["id"] for m in mine]))
        fields_ok = bool(mine) and set(mine[0]) == {"id", "status", "scheduled_date", "customer", "items", "notes", "completion_notes", "completed_at"} \
            and set(mine[0]["customer"]) == {"name", "phone", "address", "area"} and all(set(i) == {"service_name", "area_sqft", "warranty_months"} for i in mine[0]["items"])
        check("technician view has exactly the safe fields: no prices, no pay", fields_ok)
        check("technician does not see another technician's jobs", j(other_c.get("/my/jobs")) == [])
        r_real, r_none = other_c.get(f"/my/jobs/{todays['id']}"), other_c.get("/my/jobs/999999999")
        check("another technician opening this job -> 404, same as missing", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("another technician cannot complete it (404)", other_c.post(f"/my/jobs/{todays['id']}/complete", json={}).status_code == 404)
        check("office staff cannot use /my/jobs (403)", stf3.get("/my/jobs").status_code == 403 and boss.get("/my/jobs").status_code == 403)
        check("cannot complete a job before its day (409)", main_c.post(f"/my/jobs/{later_job}/complete", json={}).status_code == 409)

        # the race: 12 phones press "complete" at the same moment, with 12 separate logins
        def press(n):
            with client() as pc:
                login(pc, tmain["phone"], tmain["pw"])
                return pc.post(f"/my/jobs/{todays['id']}/complete", json={"notes": f"note-{n}"}).status_code
        with cf.ThreadPoolExecutor(12) as ex:
            codes = list(ex.map(press, range(12)))
        check("12 simultaneous completes: exactly one wins (200), the rest get 409", sorted(codes) == [200] + [409] * 11, str(sorted(codes)))
        done = j(boss.get(f"/jobs/{todays['id']}"))
        winner_note = db.execute("SELECT completion_notes FROM jobs WHERE id=%s", (todays["id"],)).fetchone()[0]
        check("the job is completed once, with the winner's note", done["status"] == "completed" and winner_note and winner_note.startswith("note-"))
        def add_months(day, months):
            idx = day.month - 1 + months
            year, month = day.year + idx // 12, idx % 12 + 1
            for last in (31, 30, 29, 28):
                try:
                    return _dt.date(year, month, min(day.day, last))
                except ValueError:
                    continue
        wend = done["items"][0]["warranty_ends_on"]
        check("warranty clock started: exactly 24 months from today", wend == add_months(today_local(), 24).isoformat(), str(wend))
        check("completing again -> 409", main_c.post(f"/my/jobs/{todays['id']}/complete", json={}).status_code == 409)
        check("a finished job cannot be cancelled or changed (409)", boss.post(f"/jobs/{todays['id']}/cancel").status_code == 409
              and boss.patch(f"/jobs/{todays['id']}", json={"notes": "x"}).status_code == 409)

        lost = []
        for i in range(15):
            rr = new_job(boss)
            n = db.execute("SELECT (SELECT count(*) FROM jobs WHERE id=%s), (SELECT count(*) FROM job_items WHERE job_id=%s)", (j(rr)["id"], j(rr)["id"])).fetchone()
            if rr.status_code != 201 or n != (1, 1):
                lost.append(i)
        check("a created job (and its lines) is already saved when the response arrives (15 times)", lost == [], str(lost))
        rs = new_job(boss, technician_id=tmain["id"], scheduled_date=today)
        rc = main_c.post(f"/my/jobs/{j(rs)['id']}/complete", json={})
        check("a completion is already saved when the response arrives",
              rc.status_code == 200 and db.execute("SELECT status FROM jobs WHERE id=%s", (j(rs)["id"],)).fetchone()[0] == "completed")

        check("office lists jobs with filters", len(j(boss.get("/jobs", params={"status": "scheduled"}))) >= 1 and j(boss.get("/jobs", params={"technician_id": 999999999})) == [])
        check("cancel works on a scheduled job", boss.post(f"/jobs/{later_job}/cancel").status_code == 200)

        hostile_bodies = {
            "date in the past": {"customer_id": cust["id"], "lines": line, "scheduled_date": "2020-01-01"},
            "date far away": {"customer_id": cust["id"], "lines": line, "scheduled_date": "2099-01-01"},
            "not a date": {"customer_id": cust["id"], "lines": line, "scheduled_date": "2026-13-45"},
            "NUL in notes": {"customer_id": cust["id"], "lines": line, "notes": "a\u0000b"},
            "huge notes": {"customer_id": cust["id"], "lines": line, "notes": "n" * 100000},
            "huge customer id": {"customer_id": 10 ** 30, "lines": line},
            "zero customer id": {"customer_id": 0, "lines": line},
            "NaN area": {"customer_id": cust["id"], "lines": [{"service_id": svc, "area_sqft": "NaN"}]},
            "no lines": {"customer_id": cust["id"], "lines": []},
            "SQL in notes": {"customer_id": cust["id"], "lines": line, "notes": "'; DROP TABLE jobs;--"},
        }
        codes = {k: boss.post("/jobs", json=v).status_code for k, v in hostile_bodies.items()}
        check("hostile job input never causes a 5xx", all(c < 500 for c in codes.values()), str(codes))
        check("...and is refused (422) except harmless text", all(codes[k] == 422 for k in codes if k != "SQL in notes") and codes["SQL in notes"] == 201, str(codes))
        check("jobs table survived the SQL text", boss.get("/jobs").status_code == 200)
        bad_get = [boss.get(f"/jobs/{x}").status_code for x in ("abc", "0", "-1", "99999999999999999999")]
        check("bad job ids -> 422, not a crash", all(c == 422 for c in bad_get), str(bad_get))
        check("completion note too long / with NUL -> 422", main_c.post(f"/my/jobs/{later_job}/complete", json={"notes": "n" * 2001}).status_code == 422
              and main_c.post(f"/my/jobs/{later_job}/complete", json={"notes": "a\u0000b"}).status_code == 422)

        bcust = j(bboss.post("/customers", json={"name": "B's customer", "phone": "9000000099"}))["id"]
        check("B listing jobs sees none of A's", j(bboss.get("/jobs")) == [])
        r_real, r_none = bboss.get(f"/jobs/{todays['id']}"), bboss.get("/jobs/999999999")
        check("B opening A's job -> 404, same as missing", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("B cancelling / changing / completing A's job -> 404", bboss.post(f"/jobs/{todays['id']}/cancel").status_code == 404
              and bboss.patch(f"/jobs/{todays['id']}", json={"notes": "x"}).status_code == 404 and bboss.post(f"/jobs/{todays['id']}/complete", json={}).status_code == 404)
        check("B cannot make a job for A's customer, service, or technician (404)",
              bboss.post("/jobs", json={"customer_id": cust["id"], "lines": line}).status_code == 404
              and bboss.post("/jobs", json={"customer_id": bcust, "lines": line}).status_code == 404
              and bboss.post("/jobs", json={"customer_id": bcust, "lines": [{"service_id": 1, "area_sqft": "1"}], "technician_id": tmain["id"]}).status_code == 404)

        evil_codes = [boss.post("/jobs", json={"customer_id": cust["id"], "lines": line}, headers={"Origin": EVIL}).status_code,
                      boss.post(f"/jobs/{later_job}/cancel", headers={"Origin": EVIL}).status_code,
                      main_c.post(f"/my/jobs/{later_job}/complete", json={}, headers={"Origin": EVIL}).status_code]
        check("job changes from an evil origin -> 403", evil_codes == [403, 403, 403], str(evil_codes))
        check("job actions are audited", db.execute("SELECT count(DISTINCT action) FROM audit_log WHERE business_id=%s AND action IN ('job_created','job_completed','job_cancelled')", (A["b"],)).fetchone()[0] == 3)

        section("7e. Business details, invoices, payment, and the printable bill")
        import re as _re
        r = boss.patch("/business", json={"name": "<b>Shah</b> & Sons", "phone": "98765 43210", "address": "Satellite, Ahmedabad",
                                          "upi_id": "shahpest@okaxis", "warranty_terms": "<script>alert('terms')</script>"})
        check("owner sets the business details (phone cleaned)", r.status_code == 200 and j(r)["phone"] == "9876543210")
        check("staff can read, but not change, the details", stf3.get("/business").status_code == 200 and stf3.patch("/business", json={"name": "x"}).status_code == 403)
        check("technician cannot see business details (403)", tech3.get("/business").status_code == 403)
        check("bad UPI id / NUL / empty body -> 422", boss.patch("/business", json={"upi_id": "nope"}).status_code == 422
              and boss.patch("/business", json={"name": "a\u0000b"}).status_code == 422 and boss.patch("/business", json={}).status_code == 422)
        check("B's business details are untouched", j(bboss.get("/business"))["name"] == "e2e-temp" and j(bboss.patch("/business", json={"phone": "9000000055"}))["name"] == "e2e-temp")

        def completed_today():
            jr = boss.post("/jobs", json={"customer_id": cust["id"], "lines": line, "technician_id": tmain["id"], "scheduled_date": today})
            jid = j(jr)["id"]
            assert main_c.post(f"/my/jobs/{jid}/complete", json={}).status_code == 200
            return jid
        jobs10 = [completed_today() for _ in range(10)]

        def make_invoice(jid):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                rr = oc.post(f"/jobs/{jid}/invoice")
                return rr.status_code, (j(rr) or {}).get("invoice_number")
        with cf.ThreadPoolExecutor(10) as ex:
            made = list(ex.map(make_invoice, jobs10))
        numbers = sorted(n for code, n in made if code == 201)
        check("10 invoices created at the same instant: all 201", all(code == 201 for code, _ in made), str(made))
        check("...numbered 1 to 10 with no repeat and no gap", numbers == [f"INV-{i:05d}" for i in range(1, 11)], str(numbers))

        one_job = completed_today()
        def race_create(_):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post(f"/jobs/{one_job}/invoice").status_code
        with cf.ThreadPoolExecutor(8) as ex:
            codes = list(ex.map(race_create, range(8)))
        check("8 simultaneous invoices for the SAME job: exactly one wins (201), the rest 409", sorted(codes) == [201] + [409] * 7, str(sorted(codes)))
        nxt = boss.post(f"/jobs/{completed_today()}/invoice")
        check("...and the next number is 12: the failed attempts used no numbers", j(nxt)["invoice_number"] == "INV-00012", str(j(nxt)))
        check("a job that is not completed cannot be invoiced (409)", boss.post(f"/jobs/{later_job}/invoice").status_code == 409)

        inv = j(nxt)
        check("invoice has the amount, customer, services, warranty, and business", inv["amount"] == "3000.00" and inv["customer"]["name"] == "Mehul Shah"
              and inv["items"][0]["warranty_ends_on"] is not None and inv["business"]["upi_id"] == "shahpest@okaxis")
        check("technician pay and name are nowhere on the invoice", "650" not in nxt.text and "technician" not in nxt.text.lower())

        def pay(n):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post(f"/invoices/{inv['id']}/pay", json={"payment_method": ["cash", "upi", "other"][n % 3]}).status_code
        with cf.ThreadPoolExecutor(12) as ex:
            codes = list(ex.map(pay, range(12)))
        check("12 simultaneous payments: exactly one is recorded (200), the rest 409", sorted(codes) == [200] + [409] * 11, str(sorted(codes)))
        paid = j(boss.get(f"/invoices/{inv['id']}"))
        check("the invoice is paid once, with a method and a time", paid["status"] == "paid" and paid["payment_method"] in ("cash", "upi", "other") and paid["paid_at"])
        check("staff cannot undo a payment (403)", stf3.post(f"/invoices/{inv['id']}/undo-payment").status_code == 403)
        check("owner can undo it, then it is unpaid again", j(boss.post(f"/invoices/{inv['id']}/undo-payment"))["status"] == "unpaid")
        one = j(boss.get("/invoices", params={"job_id": inv["job_id"]}))
        check("a job's own bill is found by its job id (exactly that one)", [i["id"] for i in one] == [inv["id"]], str(one))
        check("a job id with no bill gives an empty list, not an error", j(boss.get("/invoices", params={"job_id": 999999999})) == [])
        todo = j(boss.get("/jobs", params={"status": "completed", "invoiced": "false", "limit": 100}))
        check("finished jobs still to be billed: none of them has a bill, and the count matches Home",
              all(x["status"] == "completed" for x in todo) and not any(x["id"] == inv["job_id"] for x in todo)
              and len(todo) == j(boss.get("/overview"))["completed_not_invoiced"], str(len(todo)))

        missed = []
        for jid_ in jobs10[:6]:
            lst = j(boss.get("/invoices", params={"q": "INV"}))
            target = next(i for i in lst if i["job_id"] == jid_)
            rp = boss.post(f"/invoices/{target['id']}/pay", json={"payment_method": "cash"})
            stored = db.execute("SELECT status FROM invoices WHERE id=%s", (target["id"],)).fetchone()[0]
            if rp.status_code != 200 or stored != "paid":
                missed.append(target["id"])
        check("a payment is already saved when the response arrives (6 times)", missed == [], str(missed))

        bill = boss.get(f"/invoices/{inv['id']}/bill")
        page = bill.text
        check("bill page: HTML, no-store, and a policy that forbids scripts", bill.status_code == 200 and bill.headers["content-type"].startswith("text/html")
              and "default-src 'none'" in bill.headers.get("content-security-policy", "") and bill.headers.get("cache-control") == "no-store")
        check("bill escapes hostile business text (no raw <script> or <b>)", "<script>" not in page and "<b>Shah" not in page and "&lt;b&gt;Shah&lt;/b&gt; &amp; Sons" in page)
        check("bill has number, customer, rupees in Indian format, UPI id, and UNPAID", all(x in page for x in ("INV-00012", "Mehul Shah", "₹3,000.00", "shahpest@okaxis", "UNPAID")))
        check("bill never mentions the technician or pay", "echnician" not in page and "650.50" not in page)
        check("staff can open the bill; technician cannot (403)", stf3.get(f"/invoices/{inv['id']}/bill").status_code == 200 and tech3.get(f"/invoices/{inv['id']}/bill").status_code == 403)

        check("filters: unpaid list, search by number", all(i["status"] == "unpaid" for i in j(boss.get("/invoices", params={"status": "unpaid"})))
              and [i["invoice_number"] for i in j(boss.get("/invoices", params={"q": "INV-00012"}))] == ["INV-00012"])
        hostile_inv = {"bad id": boss.get("/invoices/abc"), "zero id": boss.get("/invoices/0"), "huge id": boss.get("/invoices/99999999999999999999"),
                       "NUL search": boss.get("/invoices", params={"q": "a\u0000b"}), "bad method": boss.post(f"/invoices/{inv['id']}/pay", json={"payment_method": "card"}),
                       "bad status": boss.get("/invoices", params={"status": "owing"}), "limit": boss.get("/invoices", params={"limit": 101})}
        check("hostile invoice input -> 422, never a 5xx", all(rr.status_code == 422 for rr in hostile_inv.values()), str({k: v.status_code for k, v in hostile_inv.items()}))

        r_real, r_none = bboss.get(f"/invoices/{inv['id']}"), bboss.get("/invoices/999999999")
        check("B opening A's invoice -> 404, same as missing", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("B cannot see the bill, pay, undo, or invoice A's job (404)", all(c == 404 for c in (
            bboss.get(f"/invoices/{inv['id']}/bill").status_code, bboss.post(f"/invoices/{inv['id']}/pay", json={"payment_method": "cash"}).status_code,
            bboss.post(f"/invoices/{inv['id']}/undo-payment").status_code, bboss.post(f"/jobs/{jobs10[0]}/invoice").status_code)))
        check("B's invoice list does not contain A's", j(bboss.get("/invoices")) == [])
        check("technician cannot use invoices (403)", all(c == 403 for c in (tech3.get("/invoices").status_code, tech3.post(f"/jobs/{jobs10[0]}/invoice").status_code)))
        check("anonymous cannot use invoices (401)", client().get("/invoices").status_code == 401)
        ev = [boss.post(f"/jobs/{completed_today()}/invoice", headers={"Origin": EVIL}).status_code,
              boss.post(f"/invoices/{inv['id']}/pay", json={"payment_method": "cash"}, headers={"Origin": EVIL}).status_code,
              boss.post(f"/invoices/{inv['id']}/undo-payment", headers={"Origin": EVIL}).status_code,
              boss.patch("/business", json={"name": "Evil"}, headers={"Origin": EVIL}).status_code]
        check("invoice and business changes from an evil origin -> 403", ev == [403] * 4, str(ev))
        check("invoice actions are audited", db.execute("SELECT count(DISTINCT action) FROM audit_log WHERE business_id=%s AND action IN ('invoice_created','invoice_paid','invoice_payment_undone','business_updated')", (A["b"],)).fetchone()[0] == 4)

        section("7f. Technician payouts")
        owed = db.execute("SELECT count(*), COALESCE(sum(technician_cut),0) FROM jobs WHERE technician_id=%s AND status='completed' AND technician_paid_at IS NULL", (tmain["id"],)).fetchone()
        summ = {r["technician_id"]: r for r in j(boss.get("/payouts/summary"))}
        check("summary matches the database for the technician's unpaid jobs and total",
              summ[tmain["id"]]["unpaid_jobs"] == owed[0] and summ[tmain["id"]]["unpaid_total"] == f"{owed[1]:.2f}", f"{summ[tmain['id']]} vs {owed}")
        real_techs = {r[0] for r in db.execute("SELECT id FROM users WHERE business_id=%s AND role='technician'", (A["b"],)).fetchall()}
        check("summary lists exactly the business's technicians (no owner or staff)", set(summ) == real_techs and len(real_techs) >= 4, f"{set(summ)} vs {real_techs}")
        ids_unpaid = [x["job_id"] for x in j(boss.get("/payouts/jobs", params={"technician_id": tmain["id"], "limit": 200}))]
        check("unpaid job list is the same size as the summary says", len(ids_unpaid) == owed[0] and len(ids_unpaid) >= 8, str(len(ids_unpaid)))
        check("staff and technician cannot see payouts (403)", stf3.get("/payouts/summary").status_code == 403 and tech3.get("/payouts/summary").status_code == 403
              and stf3.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": ids_unpaid[:1]}).status_code == 403)
        check("anonymous cannot see payouts (401)", client().get("/payouts/summary").status_code == 401)

        batch = ids_unpaid[:5]
        stale = boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": batch, "expected_total": "1.00"})
        check("a stale expected_total is refused (409) and nothing changes", stale.status_code == 409
              and db.execute("SELECT count(*) FROM jobs WHERE id = ANY(%s) AND technician_paid_at IS NOT NULL", (batch,)).fetchone()[0] == 0)
        check("one bad job in the batch refuses the whole batch (409)", boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": batch + [999999999]}).status_code == 409
              and db.execute("SELECT count(*) FROM jobs WHERE id = ANY(%s) AND technician_paid_at IS NOT NULL", (batch,)).fetchone()[0] == 0)

        def race_pay(_):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": batch}).status_code
        with cf.ThreadPoolExecutor(8) as ex:
            codes = list(ex.map(race_pay, range(8)))
        check("8 simultaneous payouts of the same jobs: exactly one wins (201), the rest 409", sorted(codes) == [201] + [409] * 7, str(sorted(codes)))
        paid_rows = db.execute("SELECT count(*), COALESCE(sum(technician_cut),0) FROM jobs WHERE id = ANY(%s) AND technician_paid_at IS NOT NULL", (batch,)).fetchone()
        check("the 5 jobs are paid once (3252.50) and the audit log has one payout entry",
              paid_rows[0] == 5 and f"{paid_rows[1]:.2f}" == "3252.50"
              and db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND action='technician_paid'", (A["b"],)).fetchone()[0] == 1, str(paid_rows))

        missed = []
        for jid_ in ids_unpaid[5:8]:
            rp = boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": [jid_]})
            stored = db.execute("SELECT technician_paid_at IS NOT NULL FROM jobs WHERE id=%s", (jid_,)).fetchone()[0]
            if rp.status_code != 201 or not stored:
                missed.append(jid_)
        check("a payout is already saved when the response arrives (3 times)", missed == [], str(missed))

        hist = j(boss.get("/payouts/history", params={"technician_id": tmain["id"]}))
        batch_receipt = next(h for h in hist if h["jobs"] == 5)
        rid = batch_receipt["payout_id"]
        check("the race winner has a numbered receipt (PAY-00001) and the history lists it", batch_receipt["receipt_number"] == "PAY-00001" and batch_receipt["total"] == "3252.50")
        detail = j(boss.get(f"/payouts/{rid}"))
        check("the receipt has all 5 jobs with their frozen amounts and the business details",
              len(detail["items"]) == 5 and sum(float(i["amount"]) for i in detail["items"]) == 3252.5 and detail["business"]["name"])
        page = boss.get(f"/payouts/{rid}/receipt")
        check("printable receipt: HTML, no-store, a policy that forbids scripts, escapes hostile text",
              page.status_code == 200 and page.headers["content-type"].startswith("text/html") and "default-src 'none'" in page.headers.get("content-security-policy", "")
              and page.headers.get("cache-control") == "no-store" and "<b>Shah" not in page.text and "<script>" not in page.text and "PAY-00001" in page.text)
        check("staff and technician cannot see history, a receipt, or its page (403)", all(c.get(u).status_code == 403 for c in (stf3, tech3)
              for u in ("/payouts/history", f"/payouts/{rid}", f"/payouts/{rid}/receipt")))

        # 12 simultaneous payouts of 12 different jobs (two technicians): 12 distinct receipt numbers, no gap
        def completed_for(c_client, tech_row):
            jid = j(boss.post("/jobs", json={"customer_id": cust["id"], "lines": line, "technician_id": tech_row["id"], "scheduled_date": today}))["id"]
            assert c_client.post(f"/my/jobs/{jid}/complete", json={}).status_code == 200
            return jid
        targets = [(tmain, completed_for(main_c, tmain)) for _ in range(6)] + [(tother, completed_for(other_c, tother)) for _ in range(6)]
        def race_receipt(t):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                rr = oc.post("/payouts/pay", json={"technician_id": t[0]["id"], "job_ids": [t[1]]})
                return rr.status_code, (j(rr) or {}).get("receipt_number")
        # privacy: a customer with a unique phone and address, so a match could only come from the receipt
        sent_c = j(boss.post("/customers", json={"name": "Sentinel Customer", "phone": "9000054321", "address": "Sentinel Street 77"}))["id"]
        sent_j = j(boss.post("/jobs", json={"customer_id": sent_c, "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        assert main_c.post(f"/my/jobs/{sent_j}/complete", json={}).status_code == 200
        sent_r = j(boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": [sent_j]}))
        sent_page = boss.get(f"/payouts/{sent_r['payout_id']}/receipt").text
        check("receipt shows the customer's NAME but never their phone or address",
              "Sentinel Customer" in sent_page and "9000054321" not in sent_page and "Sentinel Street" not in sent_page)
        before_numbers = db.execute("SELECT count(*) FROM payouts WHERE business_id=%s", (A["b"],)).fetchone()[0]
        with cf.ThreadPoolExecutor(12) as ex:
            made = list(ex.map(race_receipt, targets))
        all_numbers = [r[0] for r in db.execute("SELECT receipt_number FROM payouts WHERE business_id=%s ORDER BY id", (A["b"],)).fetchall()]
        check("12 simultaneous payouts: all succeed (201)", all(code == 201 for code, _ in made), str(made))
        check("...and every receipt number is unique and the run has no gap",
              len(set(all_numbers)) == len(all_numbers) == before_numbers + 12 and sorted(all_numbers) == [f"PAY-{i:05d}" for i in range(1, len(all_numbers) + 1)], str(all_numbers))

        check("staff cannot void a payout (403)", stf3.post(f"/payouts/{rid}/void").status_code == 403)
        check("owner voids the receipt: its 5 jobs are unpaid again", boss.post(f"/payouts/{rid}/void").status_code == 200
              and db.execute("SELECT count(*) FROM jobs WHERE id = ANY(%s) AND technician_paid_at IS NULL AND payout_id IS NULL", (batch,)).fetchone()[0] == 5)
        check("the voided receipt stays in the history, marked void", j(boss.get(f"/payouts/{rid}"))["voided_at"] is not None
              and rid in [h["payout_id"] for h in j(boss.get("/payouts/history", params={"technician_id": tmain["id"]}))]
              and rid not in [h["payout_id"] for h in j(boss.get("/payouts/history", params={"technician_id": tmain["id"], "include_voided": "false"}))])
        check("the void page says VOID", "VOID" in boss.get(f"/payouts/{rid}/receipt").text)
        check("voiding twice is refused (409)", boss.post(f"/payouts/{rid}/void").status_code == 409)
        check("a voided receipt's jobs can be paid again on a new receipt", boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": batch}).status_code == 201)
        batch_receipt2 = j(boss.get("/payouts/history", params={"technician_id": tmain["id"], "limit": 1}))[0]
        check("...a receipt number is never reused after a void", batch_receipt2["receipt_number"] not in all_numbers, str(batch_receipt2["receipt_number"]))

        fixme = ids_unpaid[8]
        r = boss.patch(f"/payouts/jobs/{fixme}", json={"technician_cut": "700.00"})
        check("owner corrects the pay on one unpaid job", r.status_code == 200 and j(r)["technician_cut"] == "700.00")
        check("pay cannot be corrected once paid out (409)", boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": [fixme]}).status_code == 201
              and boss.patch(f"/payouts/jobs/{fixme}", json={"technician_cut": "1.00"}).status_code == 409)

        hostile_pay = {
            "empty list": {"technician_id": tmain["id"], "job_ids": []},
            "201 ids": {"technician_id": tmain["id"], "job_ids": list(range(1, 202))},
            "huge id": {"technician_id": tmain["id"], "job_ids": [10 ** 30]},
            "text ids": {"technician_id": tmain["id"], "job_ids": ["a'; DROP TABLE jobs;--"]},
            "null ids": {"technician_id": tmain["id"], "job_ids": None},
            "NaN total": {"technician_id": tmain["id"], "job_ids": [1], "expected_total": "NaN"},
            "negative total": {"technician_id": tmain["id"], "job_ids": [1], "expected_total": "-5"},
            "zero technician": {"technician_id": 0, "job_ids": [1]},
            "no body": {},
        }
        codes = {k: boss.post("/payouts/pay", json=v).status_code for k, v in hostile_pay.items()}
        check("hostile payout input is refused (422), never a 5xx", all(c == 422 for c in codes.values()), str(codes))
        check("hostile pay corrections are refused (422)", all(boss.patch(f"/payouts/jobs/{ids_unpaid[9]}", json={"technician_cut": v}).status_code == 422
                                                            for v in ("NaN", "-1", "1e999", "1000000.01", "1.234", None, "abc")))
        check("bad list filters and ids are refused (422)", all(c == 422 for c in (
            boss.get("/payouts/jobs", params={"technician_id": "abc"}).status_code, boss.get("/payouts/jobs", params={"technician_id": tmain["id"], "status": "owing"}).status_code,
            boss.get("/payouts/jobs", params={"technician_id": tmain["id"], "limit": 201}).status_code, boss.patch("/payouts/jobs/99999999999999999999", json={"technician_cut": "1"}).status_code)))
        check("jobs table survived the SQL text", boss.get("/jobs").status_code == 200)

        r_real, r_none = bboss.get("/payouts/jobs", params={"technician_id": tmain["id"]}), bboss.get("/payouts/jobs", params={"technician_id": 999999999})
        check("B listing A's technician -> 404, same as missing", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("B cannot pay, undo, or correct A's technician and jobs (404)", all(c == 404 for c in (
            bboss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": ids_unpaid[10:11]}).status_code,
            bboss.post(f"/payouts/{rid}/void").status_code, bboss.get(f"/payouts/{rid}").status_code, bboss.get(f"/payouts/{rid}/receipt").status_code,
            bboss.patch(f"/payouts/jobs/{ids_unpaid[10]}", json={"technician_cut": "1"}).status_code)))
        check("B's payout summary has none of A's technicians", j(bboss.get("/payouts/summary")) == [])
        check("A's technician's other jobs were not touched by B", db.execute("SELECT technician_paid_at IS NULL FROM jobs WHERE id=%s", (ids_unpaid[10],)).fetchone()[0])
        ev = [boss.post("/payouts/pay", json={"technician_id": tmain["id"], "job_ids": ids_unpaid[10:11]}, headers={"Origin": EVIL}).status_code,
              boss.post(f"/payouts/{batch_receipt2['payout_id']}/void", headers={"Origin": EVIL}).status_code,
              boss.patch(f"/payouts/jobs/{ids_unpaid[10]}", json={"technician_cut": "1"}, headers={"Origin": EVIL}).status_code]
        check("payout changes from an evil origin -> 403", ev == [403] * 3, str(ev))
        mine_view = j(main_c.get("/my/jobs", params={"day": today}))
        view_keys = set().union(*[set(m) for m in mine_view]) if mine_view else {"(none)"}
        check("technician's own view still has only the safe fields, no pay or payout state",
              view_keys <= {"id", "status", "scheduled_date", "customer", "items", "notes", "completion_notes", "completed_at"}
              and not any(w in k for k in view_keys for w in ("paid", "cut", "pay", "amount", "rate", "total")), str(view_keys))

        section("7g. WhatsApp reminders (click-to-send)")
        from urllib.parse import parse_qs, urlparse
        def mine(rid_customer):
            return [x for x in j(boss.get("/reminders", params={"when": "all", "status": "all", "limit": 100})) if x["customer"]["id"] == rid_customer]
        st = j(boss.get("/reminders/settings"))
        check("settings start with built-in wording, 30 days, country code 91", st["warranty_lead_days"] == 30 and st["country_code"] == "91" and "{customer_name}" in st["placeholders"]
              and "Ramesh Shah" in st["confirmation_preview"])
        check("an unknown blank in the wording is refused (422)", boss.patch("/reminders/settings", json={"confirmation_text": "Hi {price}"}).status_code == 422)
        check("NUL / empty / too long wording refused (422)", all(boss.patch("/reminders/settings", json=b).status_code == 422 for b in
              ({"confirmation_text": "a\u0000b"}, {"confirmation_text": "   "}, {"confirmation_text": "x" * 601}, {}, {"warranty_lead_days": 0}, {"country_code": "+91"})))
        check("staff can read settings but not change them; technician sees nothing (403)", stf3.get("/reminders/settings").status_code == 200
              and stf3.patch("/reminders/settings", json={"warranty_lead_days": 5}).status_code == 403 and tech3.get("/reminders/settings").status_code == 403)
        check("owner writes Gujarati wording", boss.patch("/reminders/settings", json={"confirmation_text": "નમસ્તે {customer_name}, {date} ના રોજ {service} માટે મુલાકાત."}).status_code == 200)

        rc = j(boss.post("/customers", json={"name": "Reminder Test", "phone": "9000099911"}))["id"]
        rj = j(boss.post("/jobs", json={"customer_id": rc, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow}))["id"]
        [rem] = [x for x in mine(rc) if x["kind"] == "job_confirmation"]
        check("a visit tomorrow makes a pending confirmation due today", rem["status"] == "pending" and rem["due_on"] == today and rem["scheduled_date"] == tomorrow)
        check("it shows in Today's reminders", rem["id"] in [x["id"] for x in j(boss.get("/reminders"))])
        check("the owner's Gujarati wording is used", rem["message"].startswith("નમસ્તે Reminder Test,"), rem["message"][:40])
        qs = parse_qs(urlparse(rem["whatsapp_link"]).query)
        check("link opens wa.me/91... with exactly the message, one parameter only",
              rem["whatsapp_link"].startswith("https://wa.me/919000099911?text=") and qs["text"][0] == rem["message"] and list(qs) == ["text"])
        check("message has no money and no technician", not any(w in rem["message"] for w in ("₹", "3000", "650", "technician")))
        check("technician cannot see or handle reminders (403)", tech3.get("/reminders").status_code == 403 and tech3.post(f"/reminders/{rem['id']}/sent").status_code == 403)
        check("anonymous cannot see reminders (401)", client().get("/reminders").status_code == 401)
        boss.patch("/reminders/settings", json={"confirmation_text": None})
        check("null goes back to the built-in wording", j(boss.get("/reminders/settings"))["confirmation_text"].startswith("Hello {customer_name}"))

        tricky = {"{date}": "9000099912", "A & B?text=hacked&x=1": "9000099913", "<script>alert(1)</script>": "9000099914"}
        ok_links = True
        for nm, ph in tricky.items():
            cid = j(boss.post("/customers", json={"name": nm, "phone": ph}))["id"]
            boss.post("/jobs", json={"customer_id": cid, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow})
            r_ = [x for x in mine(cid) if x["kind"] == "job_confirmation"][0]
            q_ = parse_qs(urlparse(r_["whatsapp_link"]).query)
            ok_links = ok_links and f"Hello {nm}," in r_["message"] and q_["text"][0] == r_["message"] and list(q_) == ["text"] and " " not in r_["whatsapp_link"]
        check("names like {date}, 'A & B?text=hacked', and <script> neither rewrite the message nor smuggle link parameters", ok_links)
        short_c = j(boss.post("/customers", json={"name": "Short Phone", "phone": "12345"}))["id"]
        boss.post("/jobs", json={"customer_id": short_c, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow})
        sr = [x for x in mine(short_c) if x["kind"] == "job_confirmation"][0]
        check("a phone number too short to dial gives no link and says why", sr["whatsapp_link"] is None and "too short" in (sr["link_problem"] or ""))

        def press(_):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post(f"/reminders/{rem['id']}/sent").status_code
        with cf.ThreadPoolExecutor(8) as ex:
            codes = list(ex.map(press, range(8)))
        check("8 simultaneous 'sent' presses: exactly one wins (200), the rest 409", sorted(codes) == [200] + [409] * 7, str(sorted(codes)))
        check("the reminder is sent once, by one person", db.execute("SELECT status, sent_at IS NOT NULL, handled_by IS NOT NULL FROM reminders WHERE id=%s", (rem["id"],)).fetchone() == ("sent", True, True))
        missed = []
        for _ in range(6):
            boss.post(f"/reminders/{rem['id']}/reopen")
            rs = boss.post(f"/reminders/{rem['id']}/sent")
            stored = db.execute("SELECT status FROM reminders WHERE id=%s", (rem["id"],)).fetchone()[0]
            if rs.status_code != 200 or stored != "sent":
                missed.append(stored)
        check("'sent' is already saved when the response arrives (6 times)", missed == [], str(missed))
        check("skipping a sent reminder is refused (409); reopen then skip works", boss.post(f"/reminders/{rem['id']}/skip").status_code == 409
              and boss.post(f"/reminders/{rem['id']}/reopen").status_code == 200 and j(boss.post(f"/reminders/{rem['id']}/skip"))["status"] == "skipped")

        boss.post(f"/reminders/{rem['id']}/reopen")
        moved = boss.patch(f"/jobs/{rj}", json={"scheduled_date": (today_local() + _dt.timedelta(days=4)).isoformat()})
        again = db.execute("SELECT status, due_on FROM reminders WHERE id=%s", (rem["id"],)).fetchone()
        check("rescheduling to +4 days moves the reminder to +3 and keeps it pending", moved.status_code == 200
              and again == ("pending", today_local() + _dt.timedelta(days=3)), str(again))
        boss.post(f"/reminders/{rem['id']}/sent")
        boss.patch(f"/jobs/{rj}", json={"scheduled_date": (today_local() + _dt.timedelta(days=6)).isoformat()})
        check("moving the visit after it was reminded makes the reminder pending again", db.execute("SELECT status FROM reminders WHERE id=%s", (rem["id"],)).fetchone()[0] == "pending")
        boss.post(f"/jobs/{rj}/cancel")
        check("cancelling the job skips its reminder", db.execute("SELECT status FROM reminders WHERE id=%s", (rem["id"],)).fetchone()[0] == "skipped")

        wc = j(boss.post("/customers", json={"name": "Warranty Test", "phone": "9000099915"}))["id"]
        wj = j(boss.post("/jobs", json={"customer_id": wc, "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        assert main_c.post(f"/my/jobs/{wj}/complete", json={}).status_code == 200
        [wr] = [x for x in mine(wc) if x["kind"] == "warranty_expiry"]
        ends = add_months(today_local(), 24)
        check("completing a job with a warranty makes a warranty reminder 30 days before it ends",
              wr["status"] == "pending" and wr["due_on"] == (ends - _dt.timedelta(days=30)).isoformat() and ends.strftime("%d %b %Y") in wr["message"] and "Drilling" in wr["message"], str(wr["due_on"]))
        check("a warranty reminder due in two years is 'upcoming', not in today's list", wr["id"] not in [x["id"] for x in j(boss.get("/reminders"))]
              and wr["id"] in [x["id"] for x in j(boss.get("/reminders", params={"when": "upcoming"}))])

        oc_ = j(boss.post("/customers", json={"name": "Opt Out Test", "phone": "9000099916"}))["id"]
        oj = j(boss.post("/jobs", json={"customer_id": oc_, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow}))["id"]
        check("before opting out there is a pending reminder", any(x["status"] == "pending" for x in mine(oc_)))
        check("opting a customer out skips their pending reminders", j(boss.patch(f"/customers/{oc_}", json={"whatsapp_opt_out": True}))["whatsapp_opt_out"] is True
              and all(x["status"] == "skipped" for x in mine(oc_)))
        boss.post("/jobs", json={"customer_id": oc_, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow})
        check("and no new reminders are made for them", all(x["status"] == "skipped" for x in mine(oc_)) and len(mine(oc_)) == 1)
        check("bad opt-out values -> 422", all(boss.patch(f"/customers/{oc_}", json={"whatsapp_opt_out": v}).status_code == 422 for v in (None, "maybe", [1])))

        # --- the two manual buttons: "customer confirmed" and "customer said STOP" (they only RECORD; nothing is sent) ---
        cc = j(boss.post("/customers", json={"name": "Confirm Test", "phone": "9000099921"}))["id"]
        cj = j(boss.post("/jobs", json={"customer_id": cc, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow}))["id"]
        other_unconfirmed = j(boss.post("/jobs", json={"customer_id": cc, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow}))["id"]
        rc1 = boss.post(f"/jobs/{cj}/confirm")
        check("confirming a scheduled visit records it (200)", rc1.status_code == 200 and j(rc1)["customer_confirmed"] is True)
        check("it is already saved when the response arrives", db.execute("SELECT customer_confirmed FROM jobs WHERE id=%s", (cj,)).fetchone()[0] is True)
        check("confirming skipped that job's pending reminder",
              db.execute("SELECT status FROM reminders WHERE job_id=%s AND kind='job_confirmation'", (cj,)).fetchone()[0] == "skipped")
        flt = lambda flag: [x["id"] for x in j(boss.get("/jobs", params={"date_from": tomorrow, "date_to": tomorrow, "confirmed": flag, "limit": 100}))]  # noqa: E731
        check("the job list can show confirmed and not-yet-confirmed visits", cj in flt("true") and cj not in flt("false") and other_unconfirmed in flt("false"))
        check("bad confirmed filter -> 422", boss.get("/jobs", params={"confirmed": "maybe"}).status_code == 422)

        def press_confirm(_):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post(f"/jobs/{other_unconfirmed}/confirm").status_code
        with cf.ThreadPoolExecutor(8) as ex:
            codes = list(ex.map(press_confirm, range(8)))
        check("8 simultaneous confirm presses: all 200 and it is recorded once", codes == [200] * 8
              and db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND action='job_confirmed' AND entity_id=%s", (A["b"], other_unconfirmed)).fetchone()[0] == 1, str(codes))
        check("unconfirm clears it", j(boss.post(f"/jobs/{cj}/unconfirm"))["customer_confirmed"] is False)
        boss.post(f"/jobs/{cj}/confirm")
        boss.patch(f"/jobs/{cj}", json={"scheduled_date": (today_local() + _dt.timedelta(days=3)).isoformat()})
        check("moving the visit clears the confirmation and asks the customer again",
              db.execute("SELECT customer_confirmed FROM jobs WHERE id=%s", (cj,)).fetchone()[0] is False
              and db.execute("SELECT status FROM reminders WHERE job_id=%s AND kind='job_confirmation'", (cj,)).fetchone()[0] == "pending")
        check("only a scheduled visit can be confirmed (completed -> 409, missing -> 404)", boss.post(f"/jobs/{wj}/confirm").status_code == 409
              and boss.post("/jobs/999999999/confirm").status_code == 404)
        check("technician cannot confirm (403); staff can (200)", tech3.post(f"/jobs/{cj}/confirm").status_code == 403 and stf3.post(f"/jobs/{cj}/confirm").status_code == 200)
        check("B cannot confirm A's job (404, same as missing)", bboss.post(f"/jobs/{cj}/confirm").status_code == 404 and bboss.post(f"/jobs/{cj}/unconfirm").status_code == 404)
        check("confirm from an evil origin -> 403", boss.post(f"/jobs/{cj}/unconfirm", headers={"Origin": EVIL}).status_code == 403)
        check("bad job ids on confirm -> 422", all(boss.post(f"/jobs/{b_}/confirm").status_code == 422 for b_ in ("abc", "0", "99999999999999999999")))

        sc = j(boss.post("/customers", json={"name": "Stop Test", "phone": "9000099922"}))["id"]
        boss.post("/jobs", json={"customer_id": sc, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow})
        boss.post("/jobs", json={"customer_id": sc, "lines": line, "technician_id": tmain["id"], "scheduled_date": (today_local() + _dt.timedelta(days=2)).isoformat()})
        stop_target = [x for x in mine(sc) if x["status"] == "pending"][0]["id"]

        def press_stop(_):
            with client() as oc:
                login(oc, A["phone"], A["pw"])
                return oc.post(f"/reminders/{stop_target}/opt-out").status_code
        with cf.ThreadPoolExecutor(8) as ex:
            codes = list(ex.map(press_stop, range(8)))
        check("8 simultaneous STOP presses: all 200", codes == [200] * 8, str(codes))
        check("the customer is flagged and every pending reminder for them is skipped",
              db.execute("SELECT whatsapp_opt_out FROM customers WHERE id=%s", (sc,)).fetchone()[0] is True
              and db.execute("SELECT count(*) FROM reminders WHERE customer_id=%s AND status='pending'", (sc,)).fetchone()[0] == 0)
        check("the opt-out is recorded once in the audit log", db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND action='customer_opted_out' AND entity_id=%s", (A["b"], sc)).fetchone()[0] == 1)
        boss.post("/jobs", json={"customer_id": sc, "lines": line, "technician_id": tmain["id"], "scheduled_date": tomorrow})
        check("no new reminders are made for a customer who said STOP", db.execute("SELECT count(*) FROM reminders WHERE customer_id=%s AND status='pending'", (sc,)).fetchone()[0] == 0)
        check("STOP on a missing reminder -> 404; bad ids -> 422", boss.post("/reminders/999999999/opt-out").status_code == 404
              and all(boss.post(f"/reminders/{b_}/opt-out").status_code == 422 for b_ in ("abc", "0", "99999999999999999999")))
        check("technician cannot press STOP (403); B cannot press it for A (404); evil origin 403",
              tech3.post(f"/reminders/{stop_target}/opt-out").status_code == 403 and bboss.post(f"/reminders/{stop_target}/opt-out").status_code == 404
              and boss.post(f"/reminders/{stop_target}/opt-out", headers={"Origin": EVIL}).status_code == 403)

        r_real, r_none = bboss.get(f"/reminders/{rem['id']}"), bboss.get("/reminders/999999999")
        check("B opening A's reminder -> 404, same as missing", r_real.status_code == 404 and j(r_real) == j(r_none))
        check("B cannot mark, skip, or reopen A's reminders (404)", all(c == 404 for c in (bboss.post(f"/reminders/{rem['id']}/sent").status_code,
              bboss.post(f"/reminders/{rem['id']}/skip").status_code, bboss.post(f"/reminders/{rem['id']}/reopen").status_code)))
        check("B's list and settings are its own", all(x["customer"]["name"] != "Reminder Test" for x in j(bboss.get("/reminders", params={"when": "all", "status": "all"})))
              and j(bboss.get("/reminders/settings"))["warranty_lead_days"] == 30)
        ev = [boss.post(f"/reminders/{rem['id']}/sent", headers={"Origin": EVIL}).status_code, boss.post(f"/reminders/{rem['id']}/skip", headers={"Origin": EVIL}).status_code,
              boss.patch("/reminders/settings", json={"warranty_lead_days": 5}, headers={"Origin": EVIL}).status_code]
        check("reminder changes from an evil origin -> 403", ev == [403] * 3, str(ev))
        hostile = [boss.get("/reminders/abc"), boss.get("/reminders/0"), boss.get("/reminders/99999999999999999999"), boss.get("/reminders", params={"status": "done"}),
                   boss.get("/reminders", params={"when": "soon"}), boss.get("/reminders", params={"limit": 101}), boss.post("/reminders/abc/sent")]
        check("hostile ids and filters -> 422, never a 5xx", all(r_.status_code == 422 for r_ in hostile), str([r_.status_code for r_ in hostile]))
        check("SQL-looking wording is stored as plain text", boss.patch("/reminders/settings", json={"warranty_text": "'; DROP TABLE reminders;-- {customer_name}"}).status_code == 200
              and boss.get("/reminders").status_code == 200)
        boss.patch("/reminders/settings", json={"warranty_text": None})
        check("reminder actions are audited", db.execute("SELECT count(DISTINCT action) FROM audit_log WHERE business_id=%s AND action IN ('reminder_sent','reminder_skipped','reminder_reopened','reminder_settings_updated')", (A["b"],)).fetchone()[0] == 4)

        section("7h. Passwords, warranty lookup, overview, audit log, photos, reports, privacy, extra reminders")
        import io
        from pathlib import Path as _P
        from PIL import Image as _Image

        def jpeg(size=(60, 40), secret=None):
            im, buf = _Image.new("RGB", size, (200, 30, 30)), io.BytesIO()
            if secret:
                ex = im.getexif(); ex[0x010E] = secret
                im.save(buf, "JPEG", exif=ex)
            else:
                im.save(buf, "JPEG")
            return buf.getvalue()

        def image_as(fmt, size=(10, 10)):
            buf = io.BytesIO(); _Image.new("RGB", size, (1, 2, 3)).save(buf, fmt); return buf.getvalue()

        check("/ready answers 200 while the database is up", client().get("/ready").json() == {"status": "ready"})

        # --- the office's technician list: names only, never pay, never another business ---
        tl_phone, tl_pw = rand_phone(), "tech-list-" + secrets.token_hex(6)
        tl_id = j(boss.post("/users", json={"name": "Tech List", "phone": tl_phone, "password": tl_pw, "role": "technician", "job_cut": "731.50"}))["id"]
        tl_client = client(); login(tl_client, tl_phone, tl_pw)
        owner_list, staff_list, other_list = boss.get("/technicians"), stf3.get("/technicians"), bboss.get("/technicians")
        check("owner and staff see the technician as id and name only; no phone, no pay anywhere in the answer",
              owner_list.status_code == 200 and staff_list.status_code == 200
              and any(t == {"id": tl_id, "name": "Tech List"} for t in j(owner_list)) and any(t == {"id": tl_id, "name": "Tech List"} for t in j(staff_list))
              and all(set(t) == {"id", "name"} for t in j(staff_list)) and "731" not in staff_list.text and tl_phone not in staff_list.text)
        check("another business never sees that technician; a technician and a signed-out visitor are refused",
              all(t["id"] != tl_id for t in j(other_list)) and tl_client.get("/technicians").status_code == 403 and client().get("/technicians").status_code == 401)

        # --- passwords ---
        pw_phone, pw0 = rand_phone(), "first-e2e-passphrase-" + secrets.token_hex(3)
        pw_user = j(boss.post("/users", json={"name": "Pw Test", "phone": pw_phone, "password": pw0, "role": "staff"}))["id"]
        pc, pc2 = client(), client(); login(pc, pw_phone, pw0); login(pc2, pw_phone, pw0)
        new_pw = "second-e2e-passphrase-" + secrets.token_hex(3)
        r = pc.post("/auth/change-password", json={"current_password": pw0, "new_password": new_pw})
        check("change password: this login stays, other logins end, the old password is refused, the new one works",
              r.status_code == 200 and pc.get("/auth/me").status_code == 200 and pc2.get("/auth/me").status_code == 401
              and login(client(), pw_phone, pw0).status_code == 401 and login(client(), pw_phone, new_pw).status_code == 200)
        weak = [{"current_password": new_pw, "new_password": v} for v in ("short", "password123", "aaaaaaaaaaaa", new_pw, "x" + pw_phone + "yy")]
        check("weak new passwords are refused (422): short, common, too simple, same as old, contains the phone",
              all(pc.post("/auth/change-password", json=b_).status_code == 422 for b_ in weak))
        bad5 = [pc.post("/auth/change-password", json={"current_password": "wrong-wrong-wrong", "new_password": new_pw + "x"}).status_code for _ in range(5)]
        check("5 wrong current passwords: 400 each, then the account is locked", bad5 == [400] * 5 and login(client(), pw_phone, new_pw).status_code == 401, str(bad5))
        check("the lock is recorded in the audit log", db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND action='account_locked' AND user_id=%s", (A["b"], pw_user)).fetchone()[0] == 1)
        reset_pw = "third-e2e-passphrase-" + secrets.token_hex(3)
        check("staff cannot reset a password (403), another business cannot (404), an evil origin cannot (403)",
              stf3.post(f"/users/{pw_user}/reset-password", json={"new_password": reset_pw}).status_code == 403
              and bboss.post(f"/users/{pw_user}/reset-password", json={"new_password": reset_pw}).status_code == 404
              and boss.post(f"/users/{pw_user}/reset-password", json={"new_password": reset_pw}, headers={"Origin": EVIL}).status_code == 403)
        check("the owner resets it: lock cleared, old logins ended, the new password works",
              boss.post(f"/users/{pw_user}/reset-password", json={"new_password": reset_pw}).status_code == 200
              and pc.get("/auth/me").status_code == 401 and login(client(), pw_phone, reset_pw).status_code == 200)
        check("an owner cannot be reset through the API (400); weak team passwords are refused (422)",
              boss.post(f"/users/{A['u']}/reset-password", json={"new_password": reset_pw}).status_code == 400
              and boss.post("/users", json={"name": "x", "phone": rand_phone(), "password": "password123", "role": "staff"}).status_code == 422)

        # --- warranty lookup ---
        wl = j(boss.get("/warranties", params={"q": "Warranty Test"}))
        check("warranty lookup by name finds the customer, with days left and a status", bool(wl) and wl[0]["customer"]["name"] == "Warranty Test" and wl[0]["days_left"] > 600 and wl[0]["status"] == "active")
        check("...by the last digits of the phone, and the status filters work", j(boss.get("/warranties", params={"q": "99915"}))[0]["customer"]["name"] == "Warranty Test"
              and j(boss.get("/warranties", params={"status": "expired"})) == [] and len(j(boss.get("/warranties", params={"status": "covered", "limit": 100}))) >= 1)
        check("technician cannot look up warranties (403); B sees none; hostile input refused (422)", tech3.get("/warranties").status_code == 403
              and j(bboss.get("/warranties", params={"q": "Warranty"})) == [] and boss.get("/warranties", params={"q": "a\u0000b"}).status_code == 422
              and boss.get("/warranties", params={"status": "owing"}).status_code == 422)

        # --- overview ---
        ov, ovs = j(boss.get("/overview")), j(stf3.get("/overview"))
        check("overview: counts for the office, and what is owed to technicians for the owner only",
              ov["today"] == today and isinstance(ov["jobs_today"], int) and ov["technicians_owed_total"] is not None
              and ovs["technicians_owed_total"] is None and ovs["technicians_owed_jobs"] is None)
        check("technician cannot see the overview (403); another business sees only its own", tech3.get("/overview").status_code == 403 and j(bboss.get("/overview"))["jobs_today"] == 0
              and boss.get("/overview", params={"expiring_within_days": 0}).status_code == 422)

        # --- audit log ---
        au = j(boss.get("/audit", params={"limit": 200}))
        check("the audit log lists who did what, newest first", bool(au) and au[0]["id"] > au[-1]["id"] and any(e["action"] == "password_reset" and e["user"] for e in au))
        check("it holds no passwords or hashes", not any(w in str(au) for w in (pw0, new_pw, reset_pw, "argon2", "password_hash")))
        check("staff and technician cannot read it (403); it is read only (405); another business sees none of it",
              stf3.get("/audit").status_code == 403 and tech3.get("/audit").status_code == 403 and boss.post("/audit").status_code == 405
              and not ({e["id"] for e in j(bboss.get("/audit", params={"limit": 200}))} & {e["id"] for e in au}))
        check("filters work and bad ones are refused (422)", all(e["action"] == "password_reset" for e in j(boss.get("/audit", params={"action": "password_reset"})))
              and boss.get("/audit", params={"limit": 201}).status_code == 422 and boss.get("/audit", params={"date_from": "nope"}).status_code == 422)

        # --- photos: real multipart uploads ---
        pj = j(boss.post("/jobs", json={"customer_id": cust["id"], "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        def up(c, job, data, name="p.jpg", ctype="image/jpeg", path="my/jobs"):
            return c.post(f"/{path}/{job}/photos", files={"file": (name, data, ctype)})
        r = up(main_c, pj, jpeg(secret="SECRET-GPS-HOME-ADDRESS"))
        photo = j(r)
        check("a technician uploads a photo to their own job (201)", r.status_code == 201 and photo["width"] == 60 and photo["url"] == f"/photos/{photo['id']}")
        dl = boss.get(photo["url"])
        check("the office downloads it: a JPEG, with the hidden data removed", dl.status_code == 200 and dl.headers["content-type"] == "image/jpeg"
              and b"SECRET" not in dl.content and _Image.open(io.BytesIO(dl.content)).format == "JPEG" and dl.headers["cache-control"] == "private, no-store")
        key = db.execute("SELECT storage_key FROM job_photos WHERE id=%s", (photo["id"],)).fetchone()[0]
        check("the file sits under a random name inside the private folder", (_P(UPLOADS) / key).is_file() and _re.fullmatch(r"\d+/[0-9a-f]{32}\.jpg", key) is not None)
        before_files = len(list(_P(UPLOADS).rglob("*")))
        refused = {"text": up(main_c, pj, b"not a photo"), "html": up(main_c, pj, b"<script>alert(1)</script>"), "gif": up(main_c, pj, image_as("GIF")),
                   "bomb": up(main_c, pj, image_as("PNG", (7000, 7000)), name="b.png", ctype="image/png"), "empty": up(main_c, pj, b"")}
        check("fake and dangerous files are refused (422) and nothing is stored", all(r_.status_code == 422 for r_ in refused.values())
              and len(list(_P(UPLOADS).rglob("*"))) == before_files, str({k: v.status_code for k, v in refused.items()}))
        odd = up(main_c, pj, jpeg(), name="../../../etc/passwd.jpg")
        check("a path-traversal file name has no effect (the name is ignored)", odd.status_code == 201 and not _P(UPLOADS).parent.joinpath("etc").exists()
              and all(_P(UPLOADS).resolve() in p_.resolve().parents for p_ in _P(UPLOADS).rglob("*.jpg")))
        pj2 = j(boss.post("/jobs", json={"customer_id": cust["id"], "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        def up_race(_):
            with client() as pc_:
                login(pc_, tmain["phone"], tmain["pw"])
                return up(pc_, pj2, jpeg()).status_code
        with cf.ThreadPoolExecutor(20) as ex:
            codes = list(ex.map(up_race, range(20)))
        check("20 simultaneous uploads to one job: exactly 12 accepted, 8 refused (409)", sorted(codes) == [201] * 12 + [409] * 8, str(sorted(codes)))
        check("the database agrees: 12 photos on that job", db.execute("SELECT count(*) FROM job_photos WHERE job_id=%s", (pj2,)).fetchone()[0] == 12)
        check("another technician cannot add to or see that job's photos (404)", up(other_c, pj, jpeg()).status_code == 404 and other_c.get(photo["url"]).status_code == 404)
        check("another business cannot see or delete it (404); a visitor cannot (401)", bboss.get(photo["url"]).status_code == 404
              and bboss.delete(photo["url"]).status_code == 404 and client().get(photo["url"]).status_code == 401)
        check("a technician cannot delete (403); an evil origin cannot upload or delete (403)", main_c.delete(photo["url"]).status_code == 403
              and main_c.post(f"/my/jobs/{pj}/photos", files={"file": ("p.jpg", jpeg(), "image/jpeg")}, headers={"Origin": EVIL}).status_code == 403
              and boss.delete(photo["url"], headers={"Origin": EVIL}).status_code == 403)
        check("the office deletes it: the row and the file are gone", boss.delete(photo["url"]).status_code == 204 and not (_P(UPLOADS) / key).exists() and boss.get(photo["url"]).status_code == 404)
        quoted_id = j(boss.post("/jobs", json={"customer_id": cust["id"], "lines": line}))["id"]
        check("a photo on a quoted job is refused (409)", up(boss, quoted_id, jpeg(), path="jobs").status_code == 409)

        # --- the service report ---
        rep = boss.get(f"/jobs/{wj}/report")
        check("service report: HTML, no prices, a strict policy, not cached", rep.status_code == 200 and "SERVICE REPORT" in rep.text and "₹" not in rep.text
              and "default-src 'none'" in rep.headers["content-security-policy"] and rep.headers["cache-control"] == "no-store")
        check("no report for an unfinished job (409); a technician cannot (403); another business gets 404",
              boss.get(f"/jobs/{cj}/report").status_code == 409 and tech3.get(f"/jobs/{wj}/report").status_code == 403 and bboss.get(f"/jobs/{wj}/report").status_code == 404)

        # --- the follow-up and payment reminders (off until the owner turns them on) ---
        fc = j(boss.post("/customers", json={"name": "Extra Reminders", "phone": "9000099931"}))["id"]
        fj = j(boss.post("/jobs", json={"customer_id": fc, "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        main_c.post(f"/my/jobs/{fj}/complete", json={})
        check("with the settings off (the default), completing a job makes no follow-up", not [x for x in mine(fc) if x["kind"] == "followup"])
        boss.patch("/reminders/settings", json={"followup_days": 7, "payment_days": 3})
        fj2 = j(boss.post("/jobs", json={"customer_id": fc, "lines": line, "technician_id": tmain["id"], "scheduled_date": today}))["id"]
        main_c.post(f"/my/jobs/{fj2}/complete", json={})
        inv2 = j(boss.post(f"/jobs/{fj2}/invoice"))
        by_kind = {x["kind"]: x for x in mine(fc) if x["job_id"] == fj2}
        check("turned on: completing makes a follow-up (+7 days), billing makes a payment reminder (+3) with the amount and number",
              by_kind.get("followup", {}).get("due_on") == (today_local() + _dt.timedelta(days=7)).isoformat()
              and by_kind.get("payment_due", {}).get("due_on") == (today_local() + _dt.timedelta(days=3)).isoformat()
              and "₹3,000.00" in by_kind["payment_due"]["message"] and inv2["invoice_number"] in by_kind["payment_due"]["message"])
        boss.post(f"/invoices/{inv2['id']}/pay", json={"payment_method": "cash"})
        check("paying the bill skips the payment reminder", [x["status"] for x in mine(fc) if x["kind"] == "payment_due" and x["job_id"] == fj2] == ["skipped"])
        boss.patch("/reminders/settings", json={"followup_days": None, "payment_days": None})

        # --- privacy: export and erase ---
        ec = j(boss.post("/customers", json={"name": "Erase Me", "phone": "9000099932", "address": "Secret Street 9", "notes": "private note"}))["id"]
        ej = j(boss.post("/jobs", json={"customer_id": ec, "lines": line, "technician_id": tmain["id"], "scheduled_date": today, "notes": "gate code 4321"}))["id"]
        main_c.post(f"/my/jobs/{ej}/complete", json={"notes": "customer lives alone"})
        eph = j(up(boss, ej, jpeg(), path="jobs"))
        ekey = db.execute("SELECT storage_key FROM job_photos WHERE id=%s", (eph["id"],)).fetchone()[0]
        einv = j(boss.post(f"/jobs/{ej}/invoice"))
        ex = j(boss.get(f"/customers/{ec}/export"))
        check("export holds the details, the job, the bill, and the photo list, but no technician pay and no photo file",
              ex["customer"]["name"] == "Erase Me" and len(ex["jobs"]) == 1 and len(ex["invoices"]) == 1 and len(ex["photos"]) == 1
              and "technician_cut" not in str(ex) and "storage_key" not in str(ex))
        check("export and erase are owner only (403); another business gets 404; a wrong confirmation is refused (422)",
              stf3.get(f"/customers/{ec}/export").status_code == 403 and tech3.post(f"/customers/{ec}/erase", json={"confirm": "ERASE"}).status_code == 403
              and bboss.get(f"/customers/{ec}/export").status_code == 404 and bboss.post(f"/customers/{ec}/erase", json={"confirm": "ERASE"}).status_code == 404
              and boss.post(f"/customers/{ec}/erase", json={"confirm": "yes"}).status_code == 422 and boss.post(f"/customers/{ec}/erase", json={"confirm": "ERASE"}, headers={"Origin": EVIL}).status_code == 403)
        er = boss.post(f"/customers/{ec}/erase", json={"confirm": "ERASE"})
        seen = j(boss.get(f"/customers/{ec}"))
        check("erase: personal data replaced, the photo file deleted, job notes cleared, the books intact",
              er.status_code == 200 and j(er) == {"customer_id": ec, "jobs_cleared": 1, "photos_deleted": 1}
              and seen["name"] == f"Erased customer #{ec}" and seen["phone"] == "" and seen["address"] is None and seen["notes"] is None and not (_P(UPLOADS) / ekey).exists()
              and j(boss.get(f"/jobs/{ej}"))["notes"] is None and j(boss.get(f"/invoices/{einv['id']}"))["amount"] == "3000.00")
        check("an erased customer cannot be erased again, edited, or given a new job (409)", boss.post(f"/customers/{ec}/erase", json={"confirm": "ERASE"}).status_code == 409
              and boss.patch(f"/customers/{ec}", json={"name": "Back"}).status_code == 409
              and boss.post("/jobs", json={"customer_id": ec, "lines": line}).status_code == 409)

        # --- limits, on a second server with tiny limits ---
        lim = start_server(8772, {"RATE_LIMIT_LOGIN_PER_MINUTE": "3", "RATE_LIMIT_PER_MINUTE": "1000000", "MAX_REQUEST_BYTES": "2000"})
        try:
            lc = client("http://127.0.0.1:8772")
            codes = [lc.post("/auth/login", json={"phone": "0000011111", "password": "whatever-123"}).status_code for _ in range(5)]
            check("login rate limit: 3 attempts answered (401), then 429", codes == [401, 401, 401, 429, 429], str(codes))
            blocked = lc.post("/auth/login", json={"phone": "0000011111", "password": "whatever-123"})
            check("the 429 says when to retry and keeps the security headers", int(blocked.headers["retry-after"]) >= 1 and blocked.headers.get("x-content-type-options") == "nosniff")
            check("an oversized request is refused with 413 before it is read", lc.post("/auth/login", content=b"x" * 5000, headers={"content-type": "application/json"}).status_code == 413
                  and lc.post("/customers", content=iter([b"x" * 1500, b"x" * 1500]), headers={"content-type": "application/json"}).status_code == 413)
            check("/health and /ready are never limited", all(lc.get(u).status_code == 200 for u in ["/health", "/ready"] * 8))
        finally:
            lim.terminate()
            lim.wait()

        section("8. CSRF and CORS")
        for path, body in (("/auth/login", {"phone": A["phone"], "password": A["pw"]}), ("/auth/logout", None),
                           ("/users", {"name": "n", "phone": rand_phone(), "password": "a-long-password", "role": "staff"})):
            r = boss.post(path, json=body, headers={"Origin": EVIL}) if body else boss.post(path, headers={"Origin": EVIL})
            check(f"POST {path} from evil origin -> 403", r.status_code == 403)
        check("evil-origin request did NOT log the owner out", boss.get("/auth/me").status_code == 200)
        pre = client().options("/users", headers={"Origin": EVIL, "Access-Control-Request-Method": "POST"})
        check("CORS preflight from evil origin gets no permission", "access-control-allow-origin" not in pre.headers)
        pre = client().options("/users", headers={"Origin": FRONTEND, "Access-Control-Request-Method": "POST",
                                                  "Access-Control-Request-Headers": "content-type"})
        check("CORS preflight from our frontend is allowed (with credentials)",
              pre.headers.get("access-control-allow-origin") == FRONTEND and pre.headers.get("access-control-allow-credentials") == "true")
        check("our frontend origin can log in", login(client(), A["phone"], A["pw"], headers={"Origin": FRONTEND}).status_code == 200)

        section("9. Audit log")
        rows = db.execute("SELECT action, count(*) FROM audit_log WHERE business_id=%s GROUP BY action", (A["b"],)).fetchall()
        actions = dict(rows)
        check("audit has login_success, login_failed, user_created, user_deactivated, user_reactivated",
              all(a in actions for a in ("login_success", "login_failed", "user_created", "user_deactivated", "user_reactivated")), str(actions))
        leaks = db.execute("SELECT count(*) FROM audit_log WHERE business_id=%s AND detail::text <> '{}' AND action NOT IN ('service_created','service_rate_changed','technician_pay_changed','job_created','job_updated','invoice_created','invoice_paid','business_updated','technician_paid','payout_voided','job_pay_corrected','reminder_settings_updated','photo_added','photo_deleted','customer_erased')", (A["b"],)).fetchone()[0]
        check("audit rows carry no free-form personal data", leaks == 0)
        check("no plaintext password anywhere in users table",
              db.execute("SELECT count(*) FROM users WHERE business_id=ANY(%s) AND password_hash NOT LIKE '$argon2%%'", ([A["b"], B["b"]],)).fetchone()[0] == 0)
        check("sessions store only hashes (no raw 43-char token matches)",
              db.execute("SELECT count(*) FROM sessions WHERE token_hash = %s", (tok1,)).fetchone()[0] == 0)

        dev.terminate(); dev.wait(); dev = None

        section("10. Production mode")
        prod = start_server(8766, {"ENVIRONMENT": "production", "CORS_ORIGINS": '["https://app.example.com"]'})
        pc = client(PROD)
        check("/docs hidden (404)", pc.get("/docs").status_code == 404)
        check("/openapi.json hidden (404)", pc.get("/openapi.json").status_code == 404)
        r = login(pc, A["phone"], A["pw"], headers={"Origin": "https://app.example.com"})
        sc = r.headers.get("set-cookie", "")
        check("login from the configured frontend works", r.status_code == 200)
        check("cookie is __Host-session, Secure, HttpOnly, Path=/, no Domain",
              sc.startswith("__Host-session=") and "Secure" in sc and "HttpOnly" in sc and "Path=/" in sc and "Domain" not in sc, sc[:60])
        check("login from an unlisted origin -> 403", login(client(PROD), A["phone"], A["pw"], headers={"Origin": "http://localhost:5173"}).status_code == 403)
        check("API's own address is NOT trusted in production",
              login(client(PROD), A["phone"], A["pw"], headers={"Origin": PROD}).status_code == 403)
        r = client(PROD).post("/auth/logout")
        check("logout clears the cookie with matching Secure flag", "Max-Age=0" in r.headers.get("set-cookie", "") and "Secure" in r.headers.get("set-cookie", ""))
        prod.terminate(); prod.wait(); prod = None
    finally:
        for p in (dev, prod):
            if p:
                p.terminate()
        for biz in (A, B):
            for t in ("reminders", "invoices", "job_photos", "job_items", "payout_items", "jobs", "payouts", "services", "customers", "audit_log", "users"):
                db.execute(f"DELETE FROM {t} WHERE business_id=%s", (biz["b"],))
            db.execute("DELETE FROM businesses WHERE id=%s", (biz["b"],))
        shutil.rmtree(UPLOADS, ignore_errors=True)
        left = db.execute("SELECT (SELECT count(*) FROM businesses),(SELECT count(*) FROM users),(SELECT count(*) FROM sessions)").fetchone()
        print(f"\nCLEANUP rows left (businesses, users, sessions): {left}")
        db.close()
    print(f"\nRESULT: {sum(results)}/{len(results)} checks passed, {len(findings)} notes")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
