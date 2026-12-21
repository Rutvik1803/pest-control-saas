# Progress

## Rules
- Daily minimum: 30 minutes, or 10 minutes on a hard day.
- Never skip two days in a row.

## Stack (confirmed 2026-12-17)
React + TypeScript (PWA) · FastAPI · PostgreSQL · Alembic migrations · `business_id` on every business-owned table

## Streak
Current streak: 1 day

| Date | Minutes | What I did |
|---|---|---|
| 2026-12-17 | 30 | Confirmed the stack, wrote the questions for my friend, got his answers |

## Frontend progress (started 2026-12-21)
- Decisions: same repo (`frontend/`), REST (no GraphQL), shadcn/ui + Tailwind, TanStack Query, English only. The 28-step build list was agreed in chat.
- **Step 1 done:** Vite + React + TypeScript project runs (`npm run dev`), builds, lints; strict TypeScript; install scripts disabled; `npm audit` 0 vulnerabilities. Not yet committed.
- **Step 2 done:** the app talks to the API through a dev proxy (`/api`, one site, so the cookie and the Origin check work); types are generated from `docs/openapi.json` and the client is type-checked against them (`npm run api:types`, `npm run api:check`); every failure becomes one friendly, safe error message. Checked with a real backend: `/api/health` 200, `/api/auth/me` 401, wrong-password login 401, foreign Origin 403. A deliberate wrong path and wrong body both fail the build. TypeScript pinned to 5.9.3 (the generator needs 5.x; problems-and-fixes 32). Not yet committed.
- **Step 3 done** (not yet committed): Tailwind v4 + shadcn/ui (reviewed what it added; ejected its CLI dependency, 224 to 90 packages), design tokens (green theme, status colours, 44 px tap targets, contrast measured against WCAG AA), self-hosted font, and the responsive shell: bottom tab bar on phones, side menu on tablets, skip link, role-ready nav lists. Router 7.18.8 (8 needs Node 22). Checked in screenshots at 390, 360, 820 and 1280 px. Build, lint, typecheck, audit clean. **Heads-up:** your Node 20 reached end of life on 30 April 2026; upgrading to Node 22/24 LTS is recommended before production.
- **Step 4 done** (not yet committed): three layers of tests. **36 unit and component tests** (Vitest: error mapping, API client, layout shell) and **69 real-browser checks** (Playwright in Chrome at 390, 360, 820 and 1280 px: no sideways overflow, right menu per size, 44 px tap targets, keyboard skip link, accessibility scan WCAG 2.2 AA on every page, no requests to other sites; 3 skipped by design). Lint now bans raw HTML, `eval` and friends. **11 of 11 deliberate bugs caught.** E2E ran 3 times, no flakiness. Node 24 LTS installed with nvm for this project (`frontend/.nvmrc`); router upgraded to 8.5.5. `npm run check` runs everything.
- **Step 5 done** (not yet committed): the **sign-in screen** at `/login` (react-hook-form + zod, shadcn input and label reviewed, phone-friendly fields with 44 px height and 16 px text, show/hide password, generic error for every failure, password cleared on failure, locked button while sending, countdown on "too many attempts"). **55 unit tests, 122 browser checks (fake API) and 8 real-browser checks against the real backend** (HttpOnly cookie, nothing in storage, identical messages for wrong password and unknown phone, lockout after 5 tries, one account's lockout doesn't touch another's; throwaway accounts created and deleted, 0 rows left). **12 of 12 deliberate login bugs caught.** The temporary connection card is gone. New: `backend/scripts/test_account.py` (local database only), `npm run e2e:real`.
- **Step 6 done** (not yet committed): **who is signed in, protected pages, sign-out, expiry, change password.** TanStack Query holds the session in memory only; route guards keep signed-out visitors away from private content (no flash); technicians land on `/today` and get only Today and Account; owner and staff get the office menu; **Account** page (name, role, change password, sign out; sign-out also in the tablet side menu); **change password** (current + new + confirm, server's reasons shown, other devices signed out); a safe return-to-page after sign-in (no open redirect); a "session ended" notice. **126 unit tests, 174 browser checks, 20 real-backend browser checks.** Real-backend proof: a **cookie copied before logout is refused after it**; a technician's hand-made request for customers, payouts, services and the audit log gets **403 from the server**; changing the password signs out another real browser profile; temporary accounts removed, 0 rows left. **15 of 15 deliberate bugs caught.** Found by the browser tests: a redirect race that lost the "session ended" notice (problems-and-fixes 39). New: `backend/scripts/test_account.py add-user`.
- Step 7 of the original list (change password and role-based home) was built together with step 6.
- **Step 8 done** (not yet committed): the **Home overview** for owner and staff. Visits today and tomorrow, then "Needs attention" (overdue, unconfirmed tomorrow, finished without a bill, unpaid bills with the total, reminders to send, warranties ending), only lines that need action, most urgent first, or a calm all-clear; the owner also sees what is owed to technicians (staff see nothing: the server sends null). Money in Indian grouping from exact text (no floating point). Loading, error and "could not refresh" states; a Refresh button. **172 unit tests, 212 browser checks, 26 real-backend checks** (with a real job, bill and pay rate created through the real API: the screen matched the server's numbers). New **code-rules test** (no browser storage, no network outside the API client, no web addresses, no raw HTML or console output, no hook returning a value). **15 of 15 deliberate bugs caught.** Repeated an earlier test mistake, so it is now a rule (problems-and-fixes 41).
- **Step 9 done** (not yet committed): **Customers**, for owner and staff. A list (A to Z, 50 at a time with "Show more"), a search box (name, area or part of a phone, waits 300 ms, cancels stale requests, keeps `?q=` in the address), each customer with a call link, the place and a "No WhatsApp" mark (private notes never shown), nice empty, no-match and error states; an **Add customer** form that mirrors the server's rules, shows the server's reasons under the right field, **warns before adding the same phone number twice**, and returns to the list with an "Added …" notice. **235 unit tests, 289 browser checks, 42 real-backend checks** (real search by name, area and last digits, real paging of 55 customers, another business's customers invisible and 404 by id, `%` and SQL-looking text harmless, hostile names shown as text, NUL and over-long text refused by the server, staff can add, technician refused). **17 of 17 deliberate bugs caught.** New shadcn `textarea` (reviewed).
- **Step 10 done** (not yet committed): **a customer's own page.** Tap a customer (anywhere on the card; the call link still calls) to see their details, the private notes, a clear **WhatsApp on/off button** (stopping also skips waiting reminders), **Warranties** (Active / Ending soon / Ended with the days left) and **Visits** (newest first, quotes on top), each loading on its own. **Edit** sends only the fields that changed (so a colleague's change is not overwritten), warns about a phone number already in use, and shows "Saved." once. Erased customers are shown as erased with nothing to edit. The add and edit screens now share one form. **307 unit tests, 354 browser checks, 60 real-backend checks** (real warranties from a job completed by a real technician, a colleague's concurrent change preserved, a real waiting reminder skipped on STOP, another business's customer "not found", erased customer, staff and technician access). **19 of 19 deliberate bugs caught**; the harness now judges by exit code after a weak text check was found (problems-and-fixes 43).
- **To do in step 27 (polish):** the app is now one 509 kB file (161 kB compressed). Split it by area so each loads only when opened, and add a size budget so it cannot grow unnoticed.
- **Next: step 11** (the price list and quote calculator: the owner sets a rate per square foot for each service; the office types the area and sees the price).

## Where we stopped
- His answers (including follow-ups) are in `docs/friend-answers.md`.
- The business is **one-time jobs with a 2-3 year warranty**, not recurring contracts.
- **Schema is live and tested** (2026-12-17). It is the first Alembic migration: `backend/migrations/sql/0001_initial_schema.sql` (moved from `docs/`). Local Postgres runs in Docker (`pestcontrol-db`, `127.0.0.1:5436`). Rollback and re-apply both work.
- **14 tests pass**, including 12 database security tests: business A can't read, insert, update or delete business B's rows, jobs can't link across businesses, `audit_log` is append-only, `app_user` is not privileged, and a guardrail test fails if a future business table lacks row-level security.
- Bugs found and fixed while testing: Python 3.9 too old (use 3.13), Alembic couldn't find `app`, `%I` in SQL was read as a placeholder by the driver, `app_user` could touch `alembic_version`.
- **Login is built and tested** (2026-12-17, not yet committed): argon2id passwords, `HttpOnly` cookie session, lockout after 5 failures, generic errors, audit log, `Origin` check, `require_role`, and the `tenant_db` dependency every future endpoint must use. 32 tests pass. I broke two rules on purpose (token version check, tenant scoping) and the tests caught both.
- `docs/problems-and-fixes.md`: the journal of every problem we hit, how we found it, how we backtracked, and what prevents it now (15 entries, plus interview stories). Claude adds to it as new problems appear.
- Reference docs added: `docs/system-design.md` (how it fits together) and `docs/tech-decisions.md` (what we use and why). Claude keeps both updated as we build.
- `python -m app.create_owner` creates the first business and owner (hidden password prompt). **Not run yet.**
- **Sessions moved to the server** (2026-12-17, migration 0002): logout now really ends a session, and only a hash of the token is stored. JWT, `SECRET_KEY` and `token_version` are gone. 35 tests pass. I broke two rules on purpose again (logout delete, expiry check) and the tests caught both.
- **Swagger docs** (2026-12-17): http://127.0.0.1:8000/docs (dev only) to try endpoints. `docs/openapi.json` and `docs/api-endpoints.md` are generated by `python -m app.export_openapi` and tracked in git. Tests fail if they're stale or an endpoint lacks `summary=`/`tags=`. 40 tests pass. Found and fixed a bug: Swagger's login would have been refused by the CSRF check.
- **Team management built** (2026-12-17, not yet committed): `POST /users` (add staff/technician), `GET /users`, `POST /users/{id}/deactivate` and `/reactivate`. Owner only. 61 tests pass. I broke four rules on purpose (list filter, business check, session cleanup, role check) and the tests caught all four. Swagger docs regenerated.
- **Full test and security pass** (2026-12-17, not yet committed): ran all 7 endpoints over real HTTP plus attack-style probes (`backend/scripts/e2e_check.py`, 87 checks, all pass). Found and fixed a real bug: a hidden NUL character in a name or phone caused a 500. Added `SafeText`, a safety net, and regression tests. Removed all formatted SQL and added a test that enforces it. `pip-audit` and `bandit` are clean. 66 tests pass.
- **Customers built** (2026-12-17, not yet committed): `POST /customers`, `GET /customers?q=` (name, area, phone), `GET /customers/{id}`, `PATCH /customers/{id}`. Owner and staff only; technicians get 403. 118 tests and 107 real-server checks pass. **Found and fixed a serious bug:** the API sent "201" before saving (FastAPI commits after the response). Fixed with `TenantDb`; guarded by a live-server test. Bandit and pip-audit clean. No delete endpoint on purpose.
- **Pricing built** (2026-12-17, not yet committed): the owner sets a **rate per sq ft** for each service (`/services`), anyone in the office types the square feet into `POST /quotes/calculate` and sees the final price, and each technician has their own **pay per job** (`PATCH /users/{id}/pay`). Exact money (decimals, half-up rounding). Technicians see no prices; staff see no technician pay. Migration 0003. 219 tests and 139 real-server checks pass, four runs in a row. Eight deliberate bugs were all caught.
- **Assumption to confirm with the customer:** technician pay is a fixed amount per job, different for each technician. If it also depends on area or service, tell Claude.
- **Jobs built** (2026-12-17, not yet committed): the office turns a quote into a job (`POST /jobs`), schedules and reassigns it (`PATCH /jobs/{id}`), lists and filters jobs, and cancels; each **technician sees only their own jobs for the day** with the customer's contact details and **no prices or pay** (`GET /my/jobs`) and marks a job done (`POST /my/jobs/{id}/complete`), which **starts the warranty clock** per service. Rate, warranty and technician pay are copied into the job. "Today" is in the business time zone. Migration 0004. 286 tests and 171 real-server checks pass (including 12 phones pressing "complete" at once: exactly one wins). Eight deliberate bugs caught.
- **The bill built** (2026-12-17, not yet committed): the owner sets business details once (`/business`); a completed job gets one invoice with a sequential number (`POST /jobs/{id}/invoice`, `INV-00001`...); payments are recorded as cash/UPI/other and the owner can undo one (`/invoices/{id}/pay`, `/undo-payment`); invoices can be listed (who still owes) and searched; and **`GET /invoices/{id}/bill` is a printable page** (open it in a browser, Print, Save as PDF) with the customer, services, total in Indian grouping, paid/unpaid, a **warranty table with end dates**, and terms. It never shows the technician or pay. Escaped and sent with a strict policy. Migration 0005. 367 tests and 202 real-server checks pass (10 invoices at once get 10 gap-free numbers; 12 simultaneous payments record exactly one). Nine deliberate bugs caught.
- **Still to do for the bill:** a real PDF file (needs fonts for Gujarati/Hindi), GST lines if he is registered, and sharing a bill by WhatsApp link (needs an unguessable, expiring link).
- **Technician payouts built** (2026-12-17, not yet committed): owner-only. `GET /payouts/summary` shows what each technician is owed (unpaid completed jobs and total) and what has been paid; `GET /payouts/jobs` lists the jobs behind it; `POST /payouts/pay` pays a named set of jobs **all-or-nothing** (optional `expected_total` refuses a stale screen); `POST /payouts/undo` reverses a mistake; `PATCH /payouts/jobs/{id}` corrects the pay on one unpaid job (and the summary flags jobs whose pay was never set). Migration 0006. 420 tests and 227 real-server checks pass (8 simultaneous payouts of the same jobs: exactly one wins). Nine deliberate bugs caught.
- **Not built:** a payout receipt or history screen. Ask him whether he wants one.
- **2026-12-18: payout receipts, resilience, and a look at the bill** (not yet committed).
  - **Payout receipts:** every payout gets a numbered receipt (`PAY-00001`...) with the jobs and amounts frozen; history per technician (`GET /payouts/history`, `/payouts/{id}`); a printable receipt page with signature lines (`/payouts/{id}/receipt`); a mistaken payout is **voided** (`POST /payouts/{id}/void`), kept in the history marked VOID, never deleted. Replaces the old undo endpoint. Migration 0007.
  - **The test error from 17 Dec is explained:** the laptop was asleep (the power log shows it). And it led to a real fix: with the database frozen the app used to hang forever. Now: connect, query and request time limits, a clean 503/504, and automatic recovery. Tested on a real frozen database.
  - **You can see the bill:** `python scripts/sample_bill.py` renders a sample from fake data; a screenshot is in the README (paid bill, Gujarati name, Indian rupee grouping, warranty table, prints on one A4 page).
  - **Decisions recorded:** technician pay is a fixed amount per job, different for each technician (confirmed). GST is deferred: not registered yet, but will be.
  - 448 tests and 238 real-server checks pass. Ten receipt bugs deliberately introduced, all caught.
- **WhatsApp reminders built** (2026-12-18, free click-to-send, not yet committed). The app never sends anything: it builds a `wa.me` link with the message typed, a person taps Send, then marks it sent.
  - **Two reminders:** a day-before confirmation and a warranty-expiry reminder (30 days before, changeable). Created by the action that causes them (schedule, reschedule, cancel, complete) in the same transaction, so there is no scheduler to run.
  - **`GET /reminders`** = Today's reminders, each with the message and the link. **`POST /reminders/{id}/sent | skip | reopen`.** **`GET/PATCH /reminders/settings`** = wording (any language, with blanks like `{customer_name}`), days before expiry, country code.
  - **Opt-out:** a customer who says STOP is flagged and gets nothing more (`whatsapp_opt_out`). Migration 0008.
  - 522 tests and 273 real-server checks pass (8 phones pressing "sent" at once: exactly one wins). Thirteen reminder bugs deliberately introduced, all caught.
  - **Replies are not read by the app** (the free option cannot). Two **manual buttons** record what the owner read in his own WhatsApp: `POST /jobs/{id}/confirm` (customer confirmed; skips that job's reminder; cleared if the visit moves; `GET /jobs?confirmed=false` shows who still needs chasing) and `POST /reminders/{id}/opt-out` (customer said STOP; flags them and skips everything pending). Neither sends anything to the customer. 550 tests and 292 real-server checks pass. Eight more bugs deliberately introduced, all caught.
  - **Needs your friend:** the Gujarati wording, a decision on the days before expiry, and telling customers at booking that they will get WhatsApp messages (reply STOP to stop). **Test one link on a real phone** to check WhatsApp shows the whole message.
- **Backend finished** (2026-12-21, not yet committed; migration 0009). The "what is left" list is done:
  - **Warranty lookup** (`GET /warranties`), **overview** (`GET /overview`), **audit viewer** (`GET /audit`, owner only), **service report** page (`GET /jobs/{id}/report`, no prices or pay).
  - **Job photos** (JPEG/PNG/WebP only, always re-encoded, random private file names, max 12 per job, technician only on own job).
  - **Password change / reset** (+ `python -m app.reset_password` for a locked-out owner); weak passwords refused; other sessions end on change.
  - **Request size limit** (1 MB; photos a bit over 8 MB) and **per-address rate limits** (login 20/min, all 600/min); an `account_locked` audit event.
  - **Follow-up and payment-due reminders** (both **off by default**; the owner turns them on).
  - **Customer export and erase** (owner only; invoices kept, person anonymised).
  - **Deployment readiness:** `/ready`, Docker image (non-root), `docs/deployment.md`, `scripts/backup_and_verify.py` (restore-tested).
  - **738 tests and 334 real-server checks pass** (4 e2e runs in a row, no data left behind). bandit and pip-audit clean. Bugs planted on purpose in each area, all caught. Found and fixed: chunked oversize bodies answered 400 instead of 413 (`docs/problems-and-fixes.md` 28 to 31).
  - **Deliberately not built:** the real PDF file (use browser Print to PDF), GST, paid WhatsApp API, reading customer replies, 2FA, self-service "forgot password", object storage for photos, the frontend.
  - **Still to do outside code:** deploy to a real host, test one WhatsApp link on a real phone, a privacy notice, an outside security review before a second business.
- Security hardening added to the schema (composite foreign keys, row-level security, lockout columns, audit log). Security plan by phase is in `docs/security.md`.

## v1 scope (locked 2026-12-17)
1. Customers and jobs, searchable by name or phone (this replaces the diary lookup for warranty claims).
2. Quote from area × rate per service.
3. Schedule a job with a technician, then a click-to-send WhatsApp confirmation.
4. Technician sees today's jobs on their phone and marks them done with notes and photos.
5. Bill PDF with warranty, payment status, and the technician's fixed cut.

Right after v1: warranty-expiry reminders.
**Parked until a real customer needs it:** yearly contracts (AMC).

- Backend skeleton is **running and tested** (2026-12-17): `pytest` 2 passed, `/health` returns ok with the security headers. Python 3.13 venv in `backend/.venv` (the Mac's default 3.9 was too old and broke `str | None`).
- Git repo initialised (`main`, no commits yet). `.env` and `.venv` confirmed git-ignored. The pre-commit hook is installed, but the gitleaks scan has not run yet: it first runs on the first commit and downloads the tool then.
- Known small issue: pytest shows a warning asking for `httpx2`. Harmless for now.
- Plan approved on 2026-12-17: see the week-by-week path agreed in chat (Week 1 foundation, Week 2 core data, Week 3 daily workflow, Week 4 money and go-live).

## Next task (about 30 min)
Read `backend/migrations/sql/0001_initial_schema.sql` and `docs/security.md`, and write down 3 things that look wrong, missing, or unclear.
**Done when:** I have 3 notes (even "looks fine because..."). I can also explain in my own words why `job_items` copies the rate, and what row-level security does. (Interview questions!)

## Hard-day version (10 min)
Run `pytest` and read the names of the 14 tests out loud. Each name says one thing the database protects.

## After that
1. Commit the login work.
2. Create my own owner login with `python -m app.create_owner`, then log in with curl.
3. Deploy "hello world" (backend, database, HTTPS) and check the `Secure` cookie flag.
4. Week 2: customers with search, the price list, quotes.

## After that
1. Repo setup: FastAPI + Alembic, first migration from the schema, run it on a local database.
2. Deploy a "hello world" end to end.

## After that
1. First database schema and Alembic migration, adjusted using his answers.
2. Repo setup, then a deployed "hello world".
