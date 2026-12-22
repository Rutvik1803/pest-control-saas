# Security plan

This app holds customer names, phones, home addresses, and when each home is empty. That is sensitive. The goal is a solid baseline from day one, not a perfect system. No one can promise zero vulnerabilities, so the plan also covers testing, logging, and backups.

## The biggest risks, in order

1. **One business sees another's data** (the main multi-tenant failure).
2. **Stolen or guessed logins** (weak passwords, no rate limit).
3. **Leaked secrets or photos** (keys in git, public file links).
4. **Lost data** (no backup, or a backup that was never restored).
5. **Privacy mistakes** (real data in demos, logs, or AI prompts).

## What is already in the schema

- `business_id` on every business-owned table.
- Composite foreign keys, so a job can never point to another business's customer or technician.
- Row-level security: the database hides other businesses' rows, even if app code forgets a filter. It fails closed.
- The app connects as `app_user`: not a superuser, cannot bypass row-level security, and cannot edit or delete `audit_log`.
- Passwords are stored only as hashes. Accounts have a lockout counter and `token_version` to force logout.
- CHECK constraints stop negative prices and areas.

## Checklist by phase

### Phase A: while building (before any real data exists)
- [x] `.env` is git-ignored. `.env.example` has fake values. Secret scanning (gitleaks) runs as a pre-commit hook.
- [x] `business_id` is never taken from the request. It comes from the user's row in the database (`tenant_db` in `app/auth.py`). Tested: sending another business's id in the URL or a header changes nothing.
- [x] Passwords hashed with argon2id. Minimum length 10 (enforced when an account is created). Passwords are never logged or returned.
- [x] All queries use bound parameters. **No SQL built with string formatting**, and a test (`tests/test_code_rules.py`) now fails if anyone writes an f-string, `%`, or `.format()` inside a SQL call. Bandit's static scan is clean.
- [x] **Changes are saved before the response is sent.** Endpoints use `conn: Connection = TenantDb`, never the plain `tenant_db`. FastAPI otherwise commits *after* sending the response, so a client could be told "saved" before it was saved, or told "saved" when the commit then failed. This was found by the real-server script (a flaky check) and is guarded by `tests/test_commit_before_response.py` plus a rule test. The normal test client cannot see this class of bug.
- [x] **Customers have two layers of protection:** every query filters by the caller's business, and row-level security backs it up. A test removes the filters from the code and proves the database alone still hides other businesses' customers.
- [x] Customer search treats `%` and `_` as ordinary characters, caps `limit` at 100, and rejects NUL characters.
- [~] **Customer data is personal data** (names, phones, home addresses). v1 has no delete endpoint on purpose. Before a second business signs up we need a deletion/anonymisation design and a privacy notice (see Phase C). Never put real customer data in demos, logs, or AI prompts.
- [ ] Customer search uses `ILIKE '%text%'`, which reads every customer of the business. Fine for thousands of rows. Add a trigram index (`pg_trgm`) if a business grows far beyond that.
- [x] **Prices are exact and bounded.** Money is decimal text, never floating point. Rate (0 to 1,000) and area (up to 50,000) are limited in the API **and** by database CHECK constraints, so a huge or negative number can't produce a wrong or overflowing price. NaN, Infinity, `1e999`, and too many decimals are refused (tested).
- [x] **Technicians cannot see prices.** The price list and the calculator refuse them (403). Staff can see prices but **not technician pay**; only the owner can see or change what a technician is paid, and a staff member asking for it in a calculation gets a 403 with nothing leaked.
- [x] **Rate and pay changes are audited** with the old and new value (small, non-personal detail).
- [x] **Price and pay isolation is tested twice over:** the price list relies on row-level security plus an explicit filter (tests prove the database alone protects it); technician pay lives on `users`, which has no row-level security, so its filter is mandatory and a test fails without it.
- [~] A calculation returns the technician pay of a technician in the owner's own business only; another business's technician or service gives the same 404 as a missing id.
- [x] **A technician sees only their own jobs.** `/my/jobs` filters by the logged-in technician; another technician's job, another business's job, and a missing job all return the identical 404. The response has exactly seven safe fields (name, phone, address, area, services, area, notes): **no prices, no pay, and not the owner's private customer notes**. A test checks the exact field list, so adding a field by accident fails it.
- [x] **Customer contact details reach a technician only for jobs assigned to them**, and only while the job is scheduled or completed. Cancelling a job removes it from their view.
- [x] **A job can be completed once.** One atomic statement (`WHERE status = 'scheduled'`), tested with 12 simultaneous requests: exactly one wins. A second press can't overwrite the notes or restart the warranty.
- [x] **Dates are checked in the business's time zone and bounded** (today to a year ahead, completion not before the day), so a typo or a server in another time zone can't start a warranty early or book 2099.
- [x] **The database refuses inconsistent jobs** (a scheduled job with no technician or date, a completed job with no completion time), so a future bug can't create them.
- [x] **Jobs, items, customers and services have two protection layers** (explicit filter plus row-level security). A test removes every filter from the jobs code and proves the database alone still hides other businesses. Technician lookups touch `users`, which has no row-level security, so that filter is mandatory and a test fails without it.
- [~] Office staff can see job prices and customer details (they quote and schedule). They cannot see technician pay.
- [x] **The bill page cannot be used for script injection.** Customer, business, and service text goes through Jinja2 with autoescaping on, and a test feeds it `<script>`, `<img onerror>`, and `<iframe>` payloads and checks only the escaped text appears. The page is also served with `Content-Security-Policy: default-src 'none'`, so even markup that slipped through could not run, load, or submit anything. It is `no-store` (not kept in shared caches) and cannot be framed.
- [x] **The bill never shows the technician or their pay**, tested by name, by amount, and by the word "technician". Technicians cannot open invoices at all.
- [x] **Invoice numbers cannot repeat or skip**, even under 10 simultaneous requests (tested on a real server). A job gets exactly one invoice even if 8 requests race for it.
- [x] **A payment is recorded once** (one atomic statement, 12 simultaneous presses tested). Only the owner can undo one, and both are audited. The database also refuses inconsistent payment data.
- [x] **Business details:** owner-only to change, staff read-only, technicians nothing. No id appears in the URL, so there is no other business to reach. The audit log records which fields changed, never their values.
- [x] **Invoices have two protection layers** (explicit filter plus row-level security); a test removes every filter and proves the database alone still hides other businesses' bills.
- [~] The bill page holds personal data (name, phone, address). It is only available to a logged-in owner or staff member. **If bills are later shared by link (for example over WhatsApp), the link must be unguessable, expiring, and revocable.** That needs its own design.
- [x] **Payouts are owner-only.** Staff and technicians get 403 on every payout endpoint, and a technician's own view still has no pay or payout state (tested by exact field list, not by searching text).
- [x] **A payout is all-or-nothing and happens once.** One batch either pays every named job or none. Jobs are locked in id order, and 8 simultaneous requests for the same jobs produced exactly one payout (real server). An optional expected total refuses a stale screen.
- [x] **Payouts cannot cross businesses or technicians.** Another business's technician gets the same 404 as a missing one. Naming another business's jobs, or another technician's, gets a 409 that reveals nothing. `users` has no row-level security, so the technician check is mandatory (a test fails without it); jobs also have row-level security (a test removes every filter and the database alone still protects them).
- [x] **Pay corrections and payouts are audited** with amounts and counts only, never names. A paid-out job's pay can't be edited until the payout is voided.
- [x] **The database refuses a payout on a job that isn't completed**, and any technician pay above 1,000,000.
- [x] **Payout receipts are permanent and numbered without gaps.** Mistakes are voided, never deleted: the receipt stays in the history marked VOID with who voided it, and the application's database role has no permission to delete payouts. Receipt numbers never repeat or skip, including under 12 simultaneous payouts and after a void (tested on a real server).
- [x] **The receipt page is as locked down as the bill:** escaped text, a policy that forbids scripts, no caching, no customer phone or address (tested with a unique sentinel customer), no prices. It is owner-only.
- [x] **A slow or failed database can't hang or crash the service.** Connect and query time limits, a clean 503 with no details, and a 30-second overall request limit that answers 504 (verified by freezing the real test database). The database error text is logged, never shown.
- [ ] A reverse proxy in front of the app should also set its own timeout and a maximum request size (not yet deployed).
- [x] **The app never contacts a customer by itself.** Reminders are click-to-send: a person opens the link and presses Send in their own WhatsApp. A human sees every message.
- [x] **A customer who opts out is never messaged again.** The flag skips all their pending reminders and stops new ones (tested, including after opting back in).
- [x] **Reminder wording cannot be turned into code or into a different link.** The message is filled in a single pass (a customer named `{date}` stays `{date}`), wording is never evaluated (no `format`, `eval`, or attribute access: tested with `{customer_name.__class__}`, `{0}`, `%s`), unknown blanks are refused when saved, and the whole message is URL-encoded (names containing `&`, `?text=`, `<script>`, spaces, or Gujarati and Hindi text stay inside the one `text` parameter).
- [x] **Messages carry minimal data:** name, date, service, business name. Never a price, the technician, or their pay (tested).
- [x] **The two buttons only record; they send nothing.** "Customer confirmed" and "customer said STOP" change flags in our own database and skip reminders. They never contact the customer or WhatsApp, and need no keys or accounts.
- [x] **STOP is easy to honour and cannot be undone by accident.** One tap flags the customer, skips everything pending for them across all their jobs, and blocks new reminders (tested, including a customer with several jobs and a sent reminder staying as history). Pressing it again changes nothing and is audited once. Both buttons are owner and staff only, refuse a foreign origin, and return the same 404 for another business's records as for missing ones.
- [x] **A moved visit is never shown as confirmed.** Rescheduling clears the confirmation so a customer is not treated as having agreed to a date they were never told.
- [~] **STOP is applied by a person.** If the owner reads a STOP and doesn't tap the button, the next reminder still appears. Automating it needs the paid API (replies delivered to a webhook).
- [x] **Reminders are owner and staff only.** Technicians get 403 everywhere; only the owner changes wording and timing. Reminders have row-level security plus explicit filters, with a test that removes the filters and proves the database alone protects them.
- [x] **"Sent" happens once.** One atomic statement, tested with 8 simultaneous presses on a real server. A database rule keeps status, sent time and handler consistent, and a unique index allows one reminder of each kind per job.
- [~] Customer phone numbers are personal data and are in the link. Click-to-send keeps them on the owner's own phone and WhatsApp. If sending is ever automated through a provider, the numbers and messages pass through that provider, which needs its own review.
- [x] **Every text field that reaches the database uses `SafeText`** (`app/validation.py`). Postgres can't store a NUL (0x00) character, and without this a hidden NUL in a name or phone caused a 500. Found by the end-to-end probe. **New customer names, addresses and notes must use it.** A safety net in `main.py` also turns any database "bad value" error into a clean 422 with no details.
- [~] Inputs validated with Pydantic. Done for login; every new endpoint must do the same.
- [~] Roles enforced on the server (`require_role`, tested). Each new endpoint must use it. Still to build: a technician sees only their own jobs.
- [x] **`users` isolation is tested.** The table has no row-level security, so every query in `app/users.py` filters by the owner's business in the SQL itself. Tests prove an owner can't list, deactivate, or reactivate another business's people, and that probing ids gives the same 404 as a missing id.
- [x] Team management: owner-only, owners are never created through the API, people can't deactivate themselves or an owner, and deactivating ends every session at once. This matters twice: it also stops old sessions from coming back to life if the person is reactivated.
- [~] Creating a team member with a phone number that exists anywhere in the system returns 409, which tells the owner that *some* business uses that number. Accepted for now because only logged-in owners can reach it. Revisit before self-signup.
- [x] `SET LOCAL app.business_id` is set in one place, the `tenant_db` dependency. Every endpoint touching business data must use it.
- [~] **Tenant isolation tests**: done for the database and the `tenant_db` dependency. Each new endpoint still needs its own test (user from business A requests business B's record by id, expects 404).
- [x] CORS allows only our own frontend origin. No `*`. Foreign `Origin` on login/logout is refused.
- [ ] Error responses never show stack traces or SQL.

### Phase B: before my friend uses it for real
- [ ] HTTPS only, HSTS on, security headers (CSP, `X-Content-Type-Options`, `frame-ancestors 'none'`).
- [x] Login uses a random session token in an `HttpOnly`, `SameSite=Lax` cookie (not `localStorage`), 12 hours, with an `Origin` check against CSRF. `Secure` and the `__Host-` cookie name switch on when `ENVIRONMENT=production`, so **check both after deploying** (the `__Host-` prefix only works over HTTPS).
- [x] Sessions live on the server (`sessions` table). Only a SHA-256 hash of the token is stored, so a database leak doesn't expose live sessions.
- [x] Account lockout: 5 wrong passwords lock the account for 15 minutes. Same generic error for every failure, so phone numbers can't be probed. Failed and successful logins go to `audit_log`.
- [ ] Rate limit by IP on login and any public endpoint. Lockout alone doesn't stop one attacker trying one password on many accounts.
- [x] **Request size and per-visitor rate limits** (`app/limits.py`): 1 MB per request (photos a little over 8 MB), refused with 413 before being read, whether or not the sender declares a length; 20 login attempts per minute and 600 requests per minute per address (429 with `Retry-After`; `/health` and `/ready` exempt). In memory per process: with several servers, add a shared store or the proxy's limit. `X-Forwarded-For` is trusted only when `TRUST_PROXY_HEADERS=true`.
- [x] **Passwords can be changed and reset** (`/auth/change-password`, owner `POST /users/{id}/reset-password`, and `python -m app.reset_password` for a locked-out owner). Changing ends every other session; a weak password (common list, phone digits, same as current) is refused. All audited.
- [x] **Photos are treated as hostile input** (`app/images.py`, `app/storage.py`): only JPEG/PNG/WebP, pixel limit checked before decoding, every photo re-encoded (strips location data and anything hidden after the image), random file names, private folder, served only to the office or the assigned technician with `no-store` and a sandbox policy. 12 photos per job.
- [x] **Privacy tools** (`app/privacy.py`): owner-only customer export, and erase (anonymises the person, deletes their photos and files, keeps the money records). Needs a privacy notice before a second business (Phase C).
- [x] **Audit viewer** (`GET /audit`, owner only, read-only) and an `account_locked` audit event.
- [ ] **Lockout can be abused.** Anyone who knows the owner's phone number can lock them out by guessing wrong 5 times, repeating every 15 minutes. Fixes: rate limit by IP first, notify the owner when an account locks, and give a way to unlock that doesn't depend on logging in. (Partly done: an owner can unlock a team member with `POST /users/{id}/reactivate`. Nobody can unlock the owner yet.)
- [ ] **Set `CORS_ORIGINS` in production** to the real frontend address (e.g. `["https://app.example.com"]`). The `Origin` check refuses anything not listed, so an unset value makes every login return 403. Verified: it does.
- [x] Real logout: logout deletes the session on the server, so a copied cookie stops working at once (tested). `revoke_all_sessions` logs a user out of every device. **Call it when a password is changed or reset.**
- [ ] Photos: allow only JPEG/PNG/WebP, max size 5 MB, re-encode and strip location data (EXIF), random storage key, **private bucket**, short-lived signed links.
- [ ] Bill PDF and WhatsApp links: escape user text in templates, URL-encode the WhatsApp message.
- [ ] Database not open to the internet, TLS on the connection, `app_user` for the app and a separate owner role only for migrations.
- [ ] Daily automatic backup, and **restore it once to prove it works**.
- [ ] Log security events to `audit_log` (failed logins, marking paid, deleting a customer). Logs never contain passwords, tokens, or full phone numbers.
- [x] Dependency checks are automated in CI (`pip-audit` for the backend, `npm audit` for the frontend, Dependabot for the workflow's actions). One advisory is ignored on purpose, with a guard test: see the "known advisory" item in the frontend list below and `docs/ci.md`.
- [ ] **Limit request size.** There is no maximum body size: a 2 MB request is read in full before being rejected. Set a limit (about 1 MB) at the reverse proxy, e.g. nginx `client_max_body_size`, or in the app.
- [ ] Hide the `server: uvicorn` header (minor information leak).
- [ ] Production uses a paid database. No real data on a free tier that expires.

### Phase C: before a second business signs up
- [~] Password reset today is owner-initiated or by the admin command. Self-service reset by email or phone verification is still to build and must not be guessable.
- [ ] Write a short privacy notice. India's DPDP Act 2023 applies once I handle customers' personal data for other businesses. I should check this with a qualified person, since I'm not a lawyer.
- [x] Customer data export and deletion on request (owner-run; see above).
- [ ] Optional 2FA for the owner role.
- [ ] A third-party penetration test or at least a full security review.

## Frontend (started 2026-12-21)
- [x] **The session cookie stays out of reach of the page's code.** It is HttpOnly and the app never reads, copies or stores a token (nothing in localStorage or sessionStorage).
- [x] **One site, no loosened settings.** The app calls `/api` on its own address (a proxy forwards it). No `SameSite=None`, no wide CORS. Verified: a foreign `Origin` is still refused (403) through the proxy.
- [x] **Calls can only go to our own API.** The client uses a relative base URL, so cookies cannot be sent to another site by a coding slip.
- [x] **Errors never leak detail.** Server errors show a fixed sentence; only the backend's own plain 4xx messages are shown (`frontend/src/api/errors.ts`).
- [x] **Install scripts off, exact versions, audit clean** (`frontend/.npmrc`, lockfile, `npm audit`). `.env` files are git-ignored; only public values may use a `VITE_` name.
- [x] **Typed calls against the real API spec.** A wrong path or body fails the build; a stale type file fails `npm run api:check`.
- [x] **Third-party UI code is reviewed before it is committed.** shadcn's CLI adds source and packages; the first run added an obscure-looking helper package (checked: first-party) and the CLI itself as a runtime dependency (removed with `shadcn eject`, 224 to 90 packages). Only the official registry is used.
- [x] **No third-party requests from the app.** The font is bundled, so no font CDN sees our users and the CSP can stay tight.
- [x] **Frontend uses Node 24 LTS** (Node 20 reached end of life on 30 April 2026), pinned in `frontend/.nvmrc` and `engines`.
- [x] **No raw HTML from data:** lint fails the build on `dangerouslySetInnerHTML`, `eval`, `new Function` and string timers (proven with a deliberate bad file). A test also shows a title like `<img onerror=...>` renders as plain text.
- [x] **No third-party requests,** tested in a real browser on every run: the app only ever talks to its own address.
- [ ] Strict Content-Security-Policy on the shipped app.
- [x] **Sign-in screen, proven in a real browser against the real backend:** the session is an `HttpOnly`, `SameSite=Lax` cookie that scripts on the page cannot see (`document.cookie`, localStorage and sessionStorage are all empty after signing in); every failure shows the same message (wrong password, unknown phone, locked account); five wrong passwords lock the account and even the right password then gets the same plain message, with no session created; one account's lockout does not affect another's.
- [x] **Credentials never leave the form:** not in the address bar, not in storage, not shown after a rejected attempt (the password field is cleared), and sent only to our own address. Hostile text typed in or returned by the server is shown as plain text.
- [x] **No double sends and a visible cool-down** after "too many attempts".
- [x] **Pages are protected and tidy by role.** Signed-out visitors never see private content, not even briefly. Technicians are steered to their day. This is convenience: **the server refuses office data to a technician (403) even for a hand-made request**, tested in a real browser against the real backend.
- [x] **Signing out really signs out.** The server deletes the session; a cookie copied before logout is refused afterwards (replayed in a real browser). The app then wipes every cached answer, so the next person on a shared phone sees nothing. If the server could not be told, the app does not pretend: it stays signed in and says so.
- [x] **Sessions that end behind our back are noticed:** any 401, and every return to the app, re-checks. The person is sent to sign in with a plain notice, and what they were doing is remembered.
- [x] **No open redirect.** After signing in the app returns only to pages inside itself; `//evil.example`, full addresses, backslash tricks, control characters and `javascript:` are ignored (tested with two defences removed).
- [x] **Change password ends the person's other devices** (proven with two real browser profiles) while this one stays signed in; the old password stops working; the refused password is cleared from the screen.
- [x] **Nothing sensitive in browser storage:** localStorage, sessionStorage and `document.cookie` are empty after signing in, after signing out, and after a session expires (checked in the browser tests).
- [x] **Technician pay is hidden from staff by the server, and the screen draws nothing for it.** Proven on the real backend: the staff member's `GET /overview` returns `null` for both pay numbers and the page has no "Technician pay" anywhere; a technician's request for the overview is refused (403).
- [x] **The screen shows what the server counts.** With real jobs, a real bill (₹1,000.00) and a real pay rate (₹150.00) created through the real API, every number on the screen matched the server's, in a real browser.
- [x] **Rules enforced by a test (`codeRules.test.ts`):** no browser storage, no network calls outside the API client, no hard-coded web addresses, no raw HTML or eval, no console output in app code.
- [x] **Customers are protected end to end, proven on the real backend through the screen:** another business's customers never appear in the list or search, and asking for one by id gives the same 404 as a customer that does not exist (editing it too); a technician is steered away and the server refuses both reading and adding (403); staff can add.
- [x] **Customer data is treated as hostile text.** A name like `<img src=x onerror=...>` or an address like `<script>` is stored and shown as plain text, in the list, after a reload, with no script running; search text such as `'; DROP TABLE customers; --` and a lone `%` is harmless (a lone `%` finds only names that contain a percent sign). The server also refuses NUL characters, over-long text and bad phone numbers with a 422 (never a 500).
- [x] **Private notes stay private:** the list never renders the notes, and the form says only the office sees them.
- [x] **A customer's page is protected like the list, proven on the real backend through the screen:** another business's customer shows "not found" on both the page and the edit page, with none of their details anywhere, and their warranties and jobs come back empty; a technician is steered away and the server refuses reading, editing, warranties and jobs for a customer (403).
- [x] **Edits cannot clobber other people's changes** (only changed fields are sent), and the server refuses bad edits itself (NUL characters, empty or over-long names, bad phones, an empty edit, clearing the phone, an impossible id) with 422, never a crash.
- [x] **Erased customers stay erased on screen:** the name, area, address and notes are really gone from the page and no edit is offered; the server also refuses an edit (409).
- [x] **Addresses are validated before use:** a customer number in the address bar must be a plain positive whole number or nothing is requested.
- [x] **Prices are for the office, and only the owner changes them, proven on the real backend through the screens:** staff see the list read-only (no Add or Edit), are steered away from the add and edit pages, and the server refuses their create and change (403); a technician never sees prices (steered away, and the server refuses the list and the calculator with 403).
- [x] **Technician pay never reaches staff:** the choice is not offered to them, the team list is never requested for them, a hand-made request for pay gets 403 with no pay in the answer, and the screen would not draw it even if it arrived. Staff also cannot list the team (403).
- [x] **The screen cannot disagree with the bill:** it never calculates a price, so the number the customer is told is the number the server will put on the job. Rates and areas are exact text; the server refuses bad ones itself (over 1,000, negative, a third decimal, NUL characters, blank names, a warranty over 120 months, an area of 0 or over 50,000, more than 20 lines, unknown services) with 422/404, never a crash.
- [x] **Another business's price list is invisible and untouchable:** its services never appear, and editing or quoting one gives 404.
- [x] **Rate changes are on the record** (who, old price, new price) and cannot rewrite history: existing jobs keep their price.
- [x] **The office can choose technicians without seeing their pay:** `GET /technicians` returns an id and a name only (tested: the exact field list, no phone, no pay anywhere in the text); another business's technicians never appear; technicians and signed-out visitors are refused. Staff still cannot open the full team list (403).
- [x] **Jobs are protected end to end, proven on the real backend through the screens:** another business's customer, service, technician and job are invisible and untouchable (404, never pre-chosen from the address, "not found" on the job page); an erased customer cannot be given a job (409) and is never offered; a technician is steered away from every jobs screen and the server refuses (403); staff make jobs but the server sends them no technician pay (null) and the screen draws none.
- [x] **The server refuses bad jobs itself, with no crash:** no lines, 21 lines, an area of 0, an unknown service, customer or technician, the owner's id as a technician, notes over 2,000 characters or with a NUL, a date that is not a date, in the past, or more than 366 days ahead.
- [x] **The technician's pay is copied into the job and cannot be rewritten later** (a later pay change left the job's pay alone), and the day-before confirmation reminder is really created for a scheduled job.
- [x] **Hand-over data is not trusted:** the services passed from the calculator to the new-job form are read strictly, and anything unexpected is ignored.
- [x] **Changing a job is protected end to end, proven on the real backend through the screens:** another business's job gives "not found" on the page, the edit page and every change call (get, change, cancel, confirm), and a technician filter never leaks another business's jobs; a technician is steered away and gets 403 on every job-changing call; staff can change and cancel but never see the technician's pay (not on the page, not in the data).
- [x] **A finished or cancelled job cannot be changed, by the screen or the server** (409 on change, cancel and confirm); the server also refuses to clear a technician or a date whatever the screen offers.
- [x] **No double sends:** a lock that closes the instant a button is pressed (not after the screen redraws) means a fast double tap cannot cancel twice, confirm twice or create two jobs. Tested by pressing twice inside one screen update, and by removing the lock on purpose.
- [x] **Cancelling needs a second, clear press,** and says what will happen; confirming and un-confirming say they send nothing to the customer.
- [x] **The jobs list is shaped by the address, and the address is not trusted:** an unknown view, a bad date or a non-numeric technician falls back to the default; nothing from the address is sent unchecked.
- [x] **A technician sees only their own visits, and never a price or pay, proven on the real backend through the screen:** the page shows exactly the visits assigned to that technician for the server's today (not tomorrow's, not another technician's, not a quote); the data the server sends has no price, rate, amount or pay field at all, and the page draws none even if one arrived by mistake (tested with stray fields).
- [x] **Another technician's or another business's visit is "not found",** by id and by day (`/my/jobs/:id`, completing it), and every office call (jobs, customers, overview, technician list) is refused to a technician (403); the office, in turn, gets 403 on `/my/jobs` and is steered away from the page.
- [x] **Customer text is plain text on the technician's phone too:** a name like `<img onerror=...>`, an address like `<script>` and notes with HTML never run, and a bad phone number gets no call link.
- [x] **Photos are checked twice and never public.** The phone only shrinks and type-checks as a courtesy; the server decodes every upload, refuses anything that is not really a JPEG, PNG or WebP (a file that only claims to be one gets 422, shown on the screen), refuses over 8 MB or over 12 a visit, and saves a clean copy with the location and other hidden data removed. Pictures need the sign-in cookie to be shown and are never cached by the server. Proven on the real backend through the screen: a photo over the limit goes through only because it was shrunk; the office can see a technician's photo; **nobody signed in gets 401, another business gets 404 (the photo and the list), and another technician's visit gives 404 for its page, its photos and finishing it**.
- [x] **A technician can finish only their own visit,** and only once: a second finish is refused (409) and the first note stands; a visit scheduled for a later day is refused in words and nothing changes; a visit that is not theirs is "not found", exactly like one that does not exist.
- [x] **Finishing cannot be done by accident or sent twice:** two presses with a clear question between them (it starts the customer's warranty and cannot be undone), and a lock that closes the instant a button is pressed. Notes are plain text on every screen.
- [x] **Photos from the phone are never trusted for their address:** a picture's address is built from its number only.
- [x] **The office's photo and report calls are for the office only, proven on the real backend:** a technician gets 403 on listing a job's photos, deleting a photo and reading the report; another business gets 404 on a job's photos, its report, deleting its photo and fetching it (and "Job not found" on the screen); the calls from other roles changed nothing. Staff can do what the owner can.
- [x] **A deleted photo is really gone:** after the office deletes it through the screen, the server answers 404 for the picture and no longer lists it on the job.
- [x] **The service report never shows prices, the technician or their pay, and the note is escaped:** the real report for a real finished job was read in a real browser (the customer, the service, the area and a warranty date are there; no price, rate, pay or technician name), a note containing `<script>` appears as plain text and runs nothing, and the page is sent with a policy that forbids scripts and with no caching.
- [x] **Reports and photos open in new tabs safely** (`noopener noreferrer`), the addresses are built from numbers only, and the report is offered only for a finished job (the server also refuses the others with 409).
- [x] **Nobody is surprised by what the customer sees:** the technician is told their note appears on the customer's report; the office is told to read it first.
- [x] **Bills are protected end to end, proven on the real backend through the screens:** another business gets 404 on a bill, its printable page, paying it, undoing it, and making a bill for our job (and our job's bill is not findable by them: an empty list; "Bill not found" on the screen); a technician gets 403 on every bill call and is steered away from the bill pages; staff can make a bill and record a payment but the server refuses their undo (403) and the screen never offers it.
- [x] **Money is the server's exact text.** A bill's amount equals the job's price exactly (₹1,000.00 for 400 sq ft at 2.50), the Home "still to collect" money moved by exactly that amount when the bill was made and moved back when it was paid and when the payment was taken back; the screen calculates nothing.
- [x] **A payment cannot be recorded twice or by accident:** a second payment is refused (409) and changes nothing, and the screen asks first and ignores a double tap.
- [x] **Bill numbers never repeat or skip,** even when the "Make the bill" button is pressed twice in a hurry (one bill, one number used; the next job's bill is the next number).
- [x] **The printable bill never shows the technician or their pay, and customer text is escaped:** the real bill page was read in a real browser (the work, the total and UNPAID are there; no technician name, no pay); a customer named `<script>…</script>` appears as plain text and runs nothing; the page is sent with a policy that forbids scripts and with no caching.
- [x] **Money lists are protected end to end, proven on the real backend through the screens:** another business's Money page shows none of our bills (the search finds nothing; the API list is empty), our finished jobs are not on their "to bill" list, and a technician is steered away and refused (403) on the bill and job lists; staff can use Money and make a bill.
- [x] **The Money page shows exactly what the server counts:** the chips, the total still to collect and the list of jobs to bill matched the server's own numbers and lists for real data, in a real browser.
- [x] **What is typed in the search is plain text:** `%`, quotes and `'; DROP TABLE invoices; --` match nothing and change nothing (the table is still there), names containing HTML or a script are shown as text, and the search asks the server once, not for every letter.
- [x] **Technician pay is for the owner only, proven on the real backend through the screens:** staff and technicians are steered away from every pay page and get 403 on the summary, the history, a receipt, its printable page, paying, voiding and correcting a job's pay; another business sees none of our technicians or receipts (404 on a receipt, its printable page, voiding it, a technician's unpaid jobs and paying them; "Receipt not found" and "Technician not found" on the screen).
- [x] **A payment cannot be wrong or repeated:** the server refuses a payment that includes a job that is not payable (all or nothing, shown as nothing changed), refuses one whose total differs from the screen's (a stale screen), refuses paying the same jobs twice (409), and a very quick double press makes one receipt. Proven by counting receipts before and after.
- [x] **The money moves by exactly the amount paid:** after paying through the screen, what is owed to the technician, what has been paid and Home's "owed to technicians" figure each moved by exactly ₹325.50 (to the paisa), and moved back by exactly the receipt's total when it was voided. A receipt's amounts are frozen: changing a job's pay afterwards left the receipt's total unchanged.
- [x] **Receipts are kept, not deleted:** a voided receipt stays in the list marked VOID with its jobs, its jobs become owed again, and it cannot be voided twice.
- [x] **The printable receipt is the server's page,** sent with a policy that forbids scripts and with no caching, showing the technician, the jobs and the total, marked VOID when voided; a customer name containing `<script>` appears as plain text on the receipt and on the screen and runs nothing.
- [x] **A known advisory, handled on purpose:** `pip-audit` reports GHSA-rr9w-vmjp-9cg9 (Pillow `ImageMath`, no fixed version exists). Our code never uses `ImageMath` (it only opens, checks and re-saves photos), so it cannot be reached; CI ignores exactly that one advisory, with the reason written in the workflow, and `tests/test_code_rules.py` fails if `ImageMath` is ever used. To do when a fixed Pillow is released: update `constraints.txt` and delete the ignore.
- [x] **Every push is tested automatically on a clean machine** (`docs/ci.md`), including both browser suites against a throwaway database, the backend scanners (bandit, pip-audit), `npm audit`, and a **secret scan of the whole history**.
- [x] **The CI workflow itself is hardened:** read-only repository access, no secrets, no deployment, third-party actions pinned to verified commit hashes (Dependabot proposes updates), exact library versions (`constraints.txt`, `package-lock.json`).
- [ ] The PWA caches app files only, never API answers. Logout clears all cached data.
- [x] Clear all cached customer data when the session ends (done in step 6).

## AI features (later)
- Send the minimum to the model: no names, phones, or addresses unless truly needed.
- A human approves every AI-written message before it reaches a customer.
- Log input, output, and cost per call, without personal details.
- Treat text from customers (WhatsApp messages) as untrusted. It can contain instructions that try to steer the model.

## Rules I never break
- No real customer data, keys, or secrets in the repo, demos, or screenshots.
- No shortcut around tenant isolation, even for "just a quick admin script".
- Found a leak? Rotate the secret first, then fix the code.
