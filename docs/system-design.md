# System design

How the system fits together and why. For the tools and libraries, see [tech-decisions.md](tech-decisions.md). For security details, see [security.md](security.md).

**Status key:** ✅ built and tested · 🔜 planned (not built yet)

---

## 1. What the system does

A multi-tenant web app for small pest control businesses. Customer #1 is a friend's business in Ahmedabad.

His real workflow (from [friend-answers.md](friend-answers.md)):

```
Customer calls → site visit + measure rooms → quote (area × rate per service)
   → customer agrees → pick date + free technician → technician does the job
   → bill with warranty → payment (cash/UPI) → technician's fixed cut
```

One job gives 2-3 years of relief, so this is **one-time jobs with a warranty, not recurring contracts**. That shaped the whole data model.

**Pain the app solves:** the diary can't answer "did we treat this house, and is it still under warranty?" without a person remembering. Search by name/phone and warranty-expiry reminders solve that.

## 2. Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser / phone (PWA) 🔜"]
        UI["React + TypeScript"]
    end
    subgraph Server["Backend (FastAPI) ✅"]
        MW["Security headers + CORS"]
        AUTH["Auth: login, session, roles ✅"]
        API["Business endpoints 🔜<br/>customers, quotes, jobs, bills"]
        TDB["tenant_db dependency ✅"]
    end
    DB[("PostgreSQL ✅<br/>row-level security")]
    FILES[("Private file storage 🔜<br/>job photos")]
    WA["WhatsApp click-to-send link 🔜"]

    UI -- "HTTPS + HttpOnly cookie" --> MW --> AUTH --> API --> TDB --> DB
    API --> FILES
    UI -. "opens wa.me link" .-> WA
```

Three layers, deliberately simple: a React frontend, one FastAPI backend, one PostgreSQL database. No queues, caches, or microservices in v1. There is nothing a single small business needs that these three can't do.

**API reference:** every endpoint is listed in [api-endpoints.md](api-endpoints.md) and fully described in [openapi.json](openapi.json). Both are generated from the code. Try them live at `/docs` in development.

## 3. Request lifecycle (the most important diagram)

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant D as PostgreSQL
    B->>A: POST /auth/login (phone, password)
    A->>D: find user by phone
    A->>A: argon2 verify, lockout check
    A-->>B: Set-Cookie session (HttpOnly, SameSite=Lax)
    B->>A: GET /customers (cookie sent automatically)
    A->>D: find session by hash of cookie value (not expired?)
    A->>D: user still active?
    A->>D: BEGIN; set app.business_id = user's business
    A->>D: SELECT ... FROM customers
    D-->>A: only rows of that business (row-level security)
    A-->>B: JSON
```

Key idea: **the business id never comes from the client.** It comes from the user's row in the database.

## 4. Multi-tenancy: three layers of defence ✅

One business must never see another's data. We don't rely on a single check:

| Layer | What it does | Catches |
|---|---|---|
| 1. App code | `tenant_db` dependency sets the business for the request | Normal use |
| 2. Row-level security (RLS) | The database hides rows where `business_id` doesn't match `app.business_id`. If unset, it shows nothing. | A developer forgetting a filter |
| 3. Composite foreign keys | `(business_id, customer_id)` must match, so a job can't point at another business's customer | Bad data written by a bug |

Plus the guardrail test that fails if a future table with `business_id` has no RLS.

**Deliberate exception:** `users` and `businesses` have no RLS, because login must find a user before it knows the business. They are protected by app code and tests.

**Trade-off:** one shared database and schema is cheapest and simplest for many small tenants. A separate database per business would isolate more strongly but costs more and is harder to run. We can revisit if a large customer demands it.

## 5. Data model ✅

Full SQL: [backend/migrations/sql/0001_initial_schema.sql](../backend/migrations/sql/0001_initial_schema.sql).

```mermaid
erDiagram
    businesses ||--o{ users : has
    businesses ||--o{ customers : has
    businesses ||--o{ services : "price list"
    customers ||--o{ jobs : books
    users ||--o{ jobs : "technician"
    users ||--o{ sessions : "logged in on"
    jobs ||--|{ job_items : "lines sold"
    services ||--o{ job_items : "priced from"
    jobs ||--o{ job_photos : has
    jobs ||--o| invoices : "billed by"
    customers ||--o{ reminders : receives
    businesses ||--o{ audit_log : records
```

Design decisions worth explaining:

- **`job_items` copies the rate and warranty months** from `services` at quote time. If he raises prices later, old quotes and bills must not change. (Snapshot pattern.)
- **A job has several lines**, e.g. drilling treatment plus gel. A single "service" column couldn't hold that.
- **`warranty_ends_on` is stored on each line** and set when the job completes. "Which warranties end in the next 30 days?" is then one indexed query, and that drives renewal reminders.
- **`reminders` is a to-do list.** With click-to-send WhatsApp, a reminder stays `pending` until a person taps the link, then becomes `sent`. Moving to the official WhatsApp API later doesn't change the table.
- **Status columns are text + CHECK**, not Postgres enums. Changing an enum is awkward; changing a CHECK is one line.
- **Money is `numeric(10,2)`**, never floating point.
- **No `contracts` table.** Yearly contracts (AMC) are parked until a real customer needs one.
- **`users.job_cut`** holds each technician's own fixed pay per job (0 for everyone else). It is a default that a job copies when assigned.
- **`audit_log` is append-only.** The app role can insert and read but not update or delete.

## 6. Job lifecycle ✅ (built; see "Jobs" above for the current diagram)

```mermaid
stateDiagram-v2
    [*] --> quoted: site visit + price
    quoted --> scheduled: customer agrees, technician + date assigned
    scheduled --> completed: technician marks done
    quoted --> cancelled
    scheduled --> cancelled
    completed --> [*]
```

On `completed`: set `completed_at`, compute each line's `warranty_ends_on`, create the invoice, and create the warranty-expiry reminder.
Rescheduling just changes `scheduled_date` (no new status). Missed visits are cancelled and re-quoted. Revisit if real use shows this is too simple.

## 7. Authentication and sessions ✅

- Login id is the **phone number** (globally unique), password hashed with argon2id.
- **Server-side sessions.** Login creates a random 256-bit token, sent as an `HttpOnly`, `SameSite=Lax` cookie (`Secure` and `__Host-` prefix in production), valid 12 hours. The `sessions` table stores only a SHA-256 hash of it.
- Every request looks the session up in the database. Logging out, deactivating a user, or `revoke_all_sessions` ends access at once. A copied cookie dies the moment the session row is deleted.
- Each login creates its own session row, so logging out on the phone leaves the laptop logged in.
- 5 failed logins lock the account for 15 minutes. Every failure returns the same message.
- Roles (`owner`, `staff`, `technician`) are enforced on the server by `require_role`.
- `sessions` has no `business_id` and no row-level security, the same deliberate exception as `users`: it is looked up before the business is known. A 256-bit random token cannot be guessed.

### Customers ✅
The diary replacement. `POST /customers`, `GET /customers?q=`, `GET /customers/{id}`, `PATCH /customers/{id}`.
- **Who:** owner and office staff. Technicians don't get the customer list; they'll see only the customers of their own jobs (week 3).
- **Search:** one box finds by name (any case, part of a word), area, or part of a phone number (the last 4 digits work, spaces ignored). `%` and `_` are plain characters. Results are A to Z with `limit`/`offset` paging (max 100).
- **Edit:** `PATCH` changes only the fields sent; `null` clears address, area, or notes; name and phone can't be cleared. It is one fixed SQL statement with `CASE` per field, so no SQL is built from user input.
- **No delete in v1:** customers carry job and warranty history, and deletion needs a privacy design first.
- **Phone numbers are not unique:** one person can have several properties and families share numbers. Duplicate detection can come later if it becomes a real problem.
- **Isolation:** every query filters by business and row-level security backs it up (two layers, both tested).

### Price list, quote calculator, and technician pay ✅
The owner no longer needs a calculator. Prices change, so rates are **data the owner edits**, not code.
- **Price list (`/services`):** each service has a name, pest type, a **rate per square foot**, and warranty months. The owner adds and edits them (`POST`, `PATCH`). Staff can view them. **Technicians cannot see prices at all.** There is no delete: a service that is no longer sold is switched off (`is_active`), so old jobs stay readable.
- **Quote calculator (`POST /quotes/calculate`):** send the services and the square feet, get the price per line and the total. It uses today's rates and saves nothing. Owner and staff can use it.
- **Exact money:** rates and prices are decimals, never floating point, and travel as text (`"3000.00"`). Each line is rounded to the paisa, half-up (like a calculator: 2.525 becomes 2.53), and the total is the sum of the rounded lines, so a bill always adds up.
- **Limits:** a rate up to 1,000 per sq ft and an area up to 50,000 sq ft, so the biggest line (50,000,000) always fits the database money column. The API and the database enforce the same limits.
- **Rate changes are recorded** with the old and new rate. A change affects only quotes made from now on. When jobs are built, a quote will **copy** the rate (`job_items`), so old quotes and bills never change.
- **Technician pay:** each technician has their own fixed pay per job (`users.job_cut`), set when they are added or changed later (`PATCH /users/{id}/pay`). When jobs arrive it becomes the default `jobs.technician_cut` (copied, so later changes don't rewrite old jobs). Only the owner can see or change it. The owner can add a technician to a calculation to see the technician's pay and **what the business keeps**.

### Jobs ✅
A **job** is a quote that became real work: a customer, one or more services with the area, a technician, and a date.
- **Office (`/jobs`, owner and staff):** create a job from a quote, list jobs (filter by status, date range, technician, customer, so "who is free on Tuesday" and "what is overdue" are one call), open one, schedule or reschedule it, reassign the technician, cancel it, or mark it done when a technician can't.
- **Technician (`/my/jobs`):** sees **only their own** jobs, for one day (today by default). For each job: the customer's name, phone, address and area, the services with the area, and the office's instructions. **No prices and no pay.** They mark a job done with a note. A job that belongs to someone else, or to another business, looks exactly like a job that doesn't exist.
- **Everything is copied at creation:** the rate, the warranty months, and the technician's pay go into the job, so later changes to the price list or to a technician's pay never rewrite it (`job_items` snapshot). The job total always equals the calculator, because both use one shared pricing function.
- **"Today" is the business's today**, in its own time zone (`business_timezone`, default Asia/Kolkata), not the server's. A server runs on UTC; at 1 a.m. in Ahmedabad it is still yesterday there.
- **Completing starts the warranty:** each service's `warranty_ends_on` is today plus that service's own months (none if it has no warranty). Completing is one atomic step, so pressing the button twice, or 12 phones at once, completes it exactly once.
- **Rules that keep a job honest** (in the API and as database CHECKs): a scheduled job always has a date and a technician; a job is completed exactly when it has a completion time; dates must be from today up to a year ahead; a job can't be completed before its day.

```mermaid
stateDiagram-v2
    [*] --> quoted: POST /jobs
    quoted --> scheduled: technician + date set
    scheduled --> scheduled: reschedule / reassign
    scheduled --> completed: technician (or office) marks done, on or after the day
    quoted --> cancelled
    scheduled --> cancelled
    completed --> [*]
    cancelled --> [*]
```

### Business details and invoices (the bill) ✅
- **Business details (`/business`):** the owner sets the business name, phone, address, UPI id, and warranty terms once. Staff can read them. They appear on every bill. There is no business id in the URL: you can only ever read or change the business you are logged in to.
- **An invoice per completed job (`POST /jobs/{id}/invoice`):** only a completed job can be invoiced, and a job gets one invoice. The amount is the job's total, and the services, rates, and warranty dates on the bill come from the job, which can no longer change once completed. A later price change never alters a bill.
- **Numbering (`INV-00001`, `INV-00002`, ...):** per business, never repeating and never skipping, even when ten invoices are made at the same instant. The counter is a column on the business row, bumped inside the same transaction as the invoice. The row lock makes parallel requests take turns, and a failed attempt rolls the counter back too.
- **Payment:** `POST /invoices/{id}/pay` records cash, UPI, or other. It is one atomic statement, so only one of twelve simultaneous presses is recorded. A payment recorded by mistake can be undone by the **owner only**, and every payment and undo is audited. Invoices can be listed by status ("who still owes me") and searched by number or customer name.
- **The printable bill (`GET /invoices/{id}/bill`):** a clean page for the customer: business details, customer, services with area, rate and amount, the total in Indian digit grouping (₹1,23,456.00), paid or unpaid (with the UPI id when unpaid), a **warranty table with end dates**, and the owner's terms. Open it in a browser and use Print, then Save as PDF. It never shows the technician or their pay. Dates use the business time zone.
- **A real PDF file is the next step,** not this one. Server-side PDFs need bundled fonts and text shaping so Gujarati and Hindi names print correctly, which deserves its own careful step. The bill page already holds all the content.
- **Data:** `invoices` (already in the schema) gained database rules (paid means a payment time and method; unpaid carries none), and `businesses` gained `invoice_seq`.

### Technician payouts and receipts ✅
The owner needs to know what he owes each technician, to pay them, and to hand over a record. **Owner only**: staff and technicians get nothing here, and a technician never sees what he is owed.
- **What is owed:** each job already carries the technician's pay (copied when the job was made). A technician is owed that amount for every **completed** job until it is paid out. `GET /payouts/summary` shows each technician's unpaid jobs and total and what has been paid. `GET /payouts/jobs` lists the jobs behind a balance, oldest first.
- **Paying gives a numbered receipt (`POST /payouts/pay`):** the owner names the jobs and gets `PAY-00001`, `PAY-00002`, ... The receipt freezes the jobs and amounts at that moment, so it never changes later. It is **all or nothing**: if any named job is not completed, belongs to another technician, or is already paid, nothing changes. An optional `expected_total` refuses the payout if the jobs add up to something other than what he saw on screen. Deactivated technicians can still be paid, because you still owe someone who has left.
- **Numbers never repeat or skip,** even with 12 payouts at once, the same way invoice numbers work (a counter on the business row, bumped in the payout's own transaction).
- **No double payout:** rows are locked in id order, so overlapping requests take turns. Tested with 8 at once for the same jobs: exactly one wins.
- **History and the printable receipt:** `GET /payouts/history` lists every receipt, newest first, filterable by technician. `GET /payouts/{id}` is one receipt with each job and amount. `GET /payouts/{id}/receipt` is a page to print or save as PDF and hand to the technician: business details, receipt number and date, the technician, each job with its amount, the total, and **signature lines** ("Paid by", "Received by"). Like the bill, it is escaped, served with a strict content policy, and never cached. It shows customer **names** but never their phone, address, or prices.
- **Mistakes are voided, never deleted (`POST /payouts/{id}/void`):** the whole receipt is voided, stays in the history marked **VOID** with who voided it and when, and its jobs become unpaid again. To fix part of a payout, void it and pay the right jobs again. The database role cannot delete payouts at all, so history is permanent.
- **A forgotten pay is visible:** if a technician's pay was never set it is 0, so his jobs would silently owe nothing. The summary counts those jobs, and `PATCH /payouts/jobs/{id}` lets the owner correct the pay on one completed, unpaid job (audited; a paid job must be voided first).
- **Data:** `payouts` (one row per receipt), `payout_items` (the frozen jobs and amounts), `jobs.payout_id` (which active receipt paid the job), and `businesses.payout_seq`. Migrations 0006 and 0007.

### WhatsApp reminders (free, click-to-send) ✅
Customers get a WhatsApp message before a visit and before a warranty ends. **The app never sends anything by itself.** For each reminder it builds a `wa.me` link with the message already typed, a person taps it, WhatsApp opens on their phone, and *they* press Send. Then they mark it sent. It costs nothing, needs no approvals, and a human sees every message, which matches the rule that a person approves anything a customer receives.
- **Two reminders now:** a **day-before confirmation** ("our technician visits you on 19 Dec, please reply YES") and a **warranty-expiry reminder** (30 days before the earliest warranty on a job ends, "we can treat your home again"). A **follow-up** after a completed job and a **payment-due** reminder for an unpaid bill are also built, but **off by default** (days set to 0) until the owner turns them on.
- **No scheduler to run.** Reminders are created at the moment something happens, inside the same transaction as the change: scheduling a job creates the confirmation, rescheduling moves it (and makes it pending again even if it was already sent, because the customer must hear the new date), cancelling skips it, completing skips the confirmation and creates the warranty reminder. A reminder shows in "Today's reminders" once its date arrives. A visit today or in the past gets no confirmation (the day before is gone). A short warranty is due now, never in the past.
- **Today's reminders (`GET /reminders`):** the pending ones that are due, each with the customer, the message with their details filled in, and the link. `when=upcoming` shows what is coming; `status` shows sent or skipped. Owner and staff only: technicians do not contact customers.
- **Mark them:** `POST /reminders/{id}/sent`, `/skip`, `/reopen`. "Sent" is one atomic step, so pressing it twice (or 8 phones at once) records it once.
- **Wording and timing (`GET/PATCH /reminders/settings`):** the owner can write the two messages in any language, including Gujarati, using blanks `{customer_name}`, `{business_name}`, `{date}`, `{service}`, `{expires_on}`. Previews show how each reads. He also sets how many days before a warranty ends to remind, and the country code (default 91) added to 10-digit numbers.
- **Opting out:** a customer who says STOP is flagged (`PATCH /customers/{id}` with `whatsapp_opt_out: true`). All their pending reminders are skipped and none are created for them again.
- **Safe by construction:** the message is filled in **one pass**, so a customer named `{date}` stays `{date}`; the wording is never run as code (no `format`, no attribute access), and any blank that isn't one of ours is refused when saving; the link is fully URL-encoded, so a name like `A & B?text=hacked` cannot add or change a parameter. Messages carry only a name, a date, a service, and the business name: never a price, the technician, or their pay.
- **One reminder per kind per job** (a unique index), so nothing is ever created or sent twice.

**Replies: what the app does and does not do.** Replies (YES, STOP, anything else) arrive in the owner's own WhatsApp on his phone. **The app never sees them**; only the paid automatic option could pass replies to it. So two small **manual buttons** let the owner record what he read. Neither sends anything to the customer, and neither needs any WhatsApp connection:
- **"Customer confirmed"** (`POST /jobs/{id}/confirm`, and `/unconfirm` to undo): records on the job that the customer said yes (it sets the existing `customer_confirmed` flag). It works only on a *scheduled* job. It also skips that job's pending reminder, because there is no need to ask again. If the visit is later **moved to another date, the confirmation is cleared** and the customer is asked again, since the new date was never confirmed. Pressing it twice is safe and is recorded once. `GET /jobs?confirmed=false` shows the visits that still need chasing, for example tomorrow's, so he knows whom to phone.
- **"Customer said STOP"** (`POST /reminders/{id}/opt-out`): one tap flags the customer, skips every pending reminder for them (all their jobs, confirmation and warranty), and prevents new ones. A reminder that was already sent stays as history. It can be undone by setting `whatsapp_opt_out` back to false on the customer. Recorded once.
- **Why manual:** a person reads each reply and decides, which fits the rule that a human stays in control. The risk is human: if he reads a STOP and forgets to tap the button, the next reminder will still appear in his list. The button makes it one tap instead of a search.
- **What would make it automatic:** the paid API delivers replies to a webhook. Nothing built here prevents adding that later; the two buttons would then be set by the webhook instead of by a person.

**Later, if the volume grows: automatic sending (the WhatsApp Business Platform, "the API").** Not built, and not needed for one business. For reference: it needs a Meta business account, business verification, a number dedicated to the API, usually a provider (Twilio, Gupshup, Interakt, WATI, AiSensy), and **every message template approved by Meta**. A customer's message opens a 24-hour window for free replies; outside it only approved templates can be sent. Pricing is per message by type (for India most sources say about ₹0.115 for utility and ₹0.86 for marketing before tax, but they disagree, so check Meta's rate card). Our design already fits it: the reminders table, the one-per-job rule, the opt-out flag, and the wording would stay the same, and only "who presses send" would change. A warranty "come back for another treatment" message may count as *marketing* (the pricier type).

### When the database is slow or gone ✅
A database outage must not turn into a hung page or a raw error. Four limits, all tested:
- **Connecting** gives up after 5 seconds. **One query** is cancelled after 15 seconds (this also stops a runaway search from holding a worker).
- **Any database failure becomes a clean 503** ("try again in a moment", with `Retry-After`). The reason goes to the server log only, never to the user.
- **Every request has an overall time limit** (30 seconds, `request_timeout_seconds`). If the answer isn't ready, the visitor gets a clean **504**. Worker threads can't be cancelled while they wait on the database, so the app stops *waiting* for them and answers itself; the stuck work is discarded when it finishes.
- **Recovery is automatic.** After the database returns, the next request works and logins stay valid.
Verified for real: with the test database **frozen** (the worst case), the first request used to hang for over a minute; it now answers 504 in the configured time, the next gets 503, and after the unfreeze everything recovers instantly. A reverse proxy should also set its own timeout in production.

### When a change is saved ✅
Each request that changes data runs in one database transaction. The transaction **commits before the response is sent** (`scope="function"` on the `TenantDb` dependency). If the commit fails, the client gets an error, never a false "saved". This is easy to get wrong in FastAPI and invisible to its test client, so a test runs a real server to check it.

### How accounts are created ✅
There is **no self-signup in v1** (out of scope, and no public "create account" door to abuse).
1. An administrator (you) creates the business and its owner with `python -m app.create_owner`.
2. The owner adds staff and technicians with `POST /users` (role `staff` or `technician` only, never `owner`) and tells them their first password.
3. When someone leaves, the owner calls `POST /users/{id}/deactivate`. Their sessions end at once. `reactivate` brings them back and also clears a lockout.
4. Owners cannot deactivate themselves or another owner, so a business can't lock itself out by accident.

Because `users` has no row-level security, every query in `app/users.py` filters by the owner's business in the SQL, and tests prove it.
Passwords: anyone can change their own (`POST /auth/change-password`, which ends their other sessions); the owner can reset a team member's (`POST /users/{id}/reset-password`, which clears a lockout and ends their sessions); a locked-out owner is rescued by an administrator with `python -m app.reset_password`. **Not built yet:** self-service "forgot password" and real self-signup (Phase C, needs phone or email verification).

**Why not JWT?** We started with a signed token (JWT), but a JWT can't be cancelled before it expires, so logout was weak. Current guidance favours server-side sessions for a first-party web app. We moved on 2026-12-17. The cost is one extra database lookup per request, which a single indexed query makes negligible here.

**Known gaps** (tracked in [security.md](security.md)): no 2FA, no self-service password reset, and no "active devices" screen yet. Per-address rate limits and request size limits are built (`app/limits.py`).

### Frontend: how the app reaches the API 🚧
The React app (`frontend/`) is the only thing the browser loads. It calls **`/api/...` on its own address**; a proxy removes `/api` and forwards to FastAPI. Development uses the Vite dev server for this, and production would use a reverse proxy (Caddy or nginx) serving the app files and forwarding `/api` to the backend, under one domain. Because it is one site, the HttpOnly session cookie and the backend's `Origin` check work as designed.
```
Browser --(cookie, same site)--> localhost:5173 --/api--> FastAPI :8000 --> PostgreSQL
```
API types come from `docs/openapi.json`, so a backend change that the screens don't match fails the frontend build.

### Frontend: WhatsApp reminders ✅
```
Home "N WhatsApp reminders to send"  /  More --> /more/reminders        chips: To send (n) | Coming up | Sent | Skipped     ?view=
GET /reminders?status=&when=&limit=50&offset=      card: kind, customer, message, [Open in WhatsApp] (checked link, new tab)  [I sent it]  [Skip]
   POST /reminders/:id/sent | /skip | /reopen      Undo after each tap;  409 "not pending" --> told at the top of the page, list looks again
   customer said STOP --> only "Skip this one"      number unusable --> the server's reason + "Fix the number" (/customers/:id/edit)
```
```
Reminder card, "If the customer replied in WhatsApp:"
   [The customer confirmed]  --POST /jobs/:id/confirm-->  job confirmed, its confirmation reminder ends, notice + link "Open the job (to undo)"   (confirmation reminders only)
   [The customer said STOP]  --two-step "Yes, stop the messages" / "Not yet"-->  POST /reminders/:id/opt-out
                              customer switched off, waiting reminders skipped, nothing is sent to them; notice + link "Open the customer (to turn it back on)"
More --> Wording and timing  /more/reminders/settings   (owner and staff open it; only the owner can save)
   GET/PATCH /reminders/settings    four messages (visit confirmation, warranty ending, check-in after a visit, payment reminder), each with the
                                    server's own preview, the allowed blanks, "Use the built-in wording" (two-step; sends null), and the days:
                                    warranty lead 1 to 365, check-in and payment 0 to 365 (0 = off), country code 1 to 3 digits
   only changed fields are sent; 422 messages are put beside the field they are about; staff see the same boxes read-only
```
Server rules the screens rely on: reminders are made by the server (a confirmation the day before a visit, a warranty reminder, optional check-in and payment reminders); only pending ones can be sent or skipped (409 otherwise); reopen puts a sent or skipped one back; STOP customers get none; the message and link are built by the server, fully encoded.

### Frontend: technician pay ✅
```
/money (owner)  [Technician pay]    Home "owed to technicians" -->  /money/payouts
/money/payouts           GET /payouts/summary  (who is owed)         card (if owed) --> /money/payouts/technicians/:id
                         GET /payouts/history  (receipts, 50 a time) card            --> /money/payouts/:id
/money/payouts/technicians/:id   GET /payouts/jobs?technician_id=  tick jobs  [Change pay] PATCH /payouts/jobs/:id
                         "Pay ₹X?" --> POST /payouts/pay {technician_id, job_ids, expected_total}  --> /money/payouts/:id ("Paid. Receipt PAY-0000N made.")
/money/payouts/:id       GET /payouts/:id   printable: /api/payouts/:id/receipt (new tab)   [Void this receipt] POST /payouts/:id/void
```
Server rules the screens rely on: owner only (403 for others), a receipt per payment (PAY-00001…, never repeats), all or nothing, `expected_total` checked, a job can be paid once, a void keeps the receipt and makes its jobs owed again, a receipt's amounts are frozen.

### Frontend: the Money page ✅
```
/money  (Money tab)        header: "₹X still to collect" (Home's numbers)      chips: To collect (n) | To bill (n) | Paid        ?view=bill|paid
  To collect / Paid:  GET /invoices?status=unpaid|paid&q=&limit=50&offset=      search box (bill number or customer)     card --> /money/bills/:id
  To bill:            GET /jobs?status=completed&invoiced=false                 card --> /jobs/:id      [Make the bill] --> POST /jobs/:id/invoice --> /money/bills/:id
Home:  "N unpaid bills" --> /money     "N finished jobs without a bill" --> /money?view=bill
```
The jobs filter `invoiced=false` uses the same rule as Home's "finished jobs without a bill" count, and a test keeps the two equal.

### Frontend: bills and payment ✅
```
/jobs/:id (finished)  Bill card:  GET /invoices?job_id=  -> none: [Make the bill] POST /jobs/:id/invoice --> /money/bills/:id ("Bill INV-0000N made.")
                                                          -> has one: INV-0000N, amount, Paid / Not paid yet, [Open the bill]
/money/bills/:id      GET /invoices/:id   To collect / Collected   Customer   The work (area x rate = amount, warranty)
                      Payment:  unpaid: [Paid in cash | Paid by UPI | Paid another way] -> "Record ₹X as paid ...?" -> POST /invoices/:id/pay {payment_method}
                                paid:   "Paid in cash on 21 Dec 2026."   owner only: [Undo this payment] -> "Put this bill back to unpaid?" -> POST /invoices/:id/undo-payment
                      Printable bill: /api/invoices/:id/bill (the server's page, new tab, print or save as PDF from the browser)
```
Server rules the screens rely on: only a finished job can be billed (409), one bill per job (409), bill numbers per business never repeat or skip, only an unpaid bill can be paid and only once (409), only the owner can undo a payment (403), the bill never shows the technician or their pay. The Money page itself (the list of unpaid bills) is the next step.

### Frontend: the office's photos and the service report ✅
```
/jobs/:id (office)   Photos:  GET /jobs/:id/photos   add: POST /jobs/:id/photos   delete (asks first): DELETE /photos/:id   open full size: /api/photos/:id (new tab)
                     Finished job -> "Service report for the customer" -> /api/jobs/:id/report (the server's page, new tab, print or save as PDF from the browser)
```
The technician and the office share one photo area (`features/photos`); they differ only in the endpoints they give it and in who may delete. Server rules the screens rely on: photos only for scheduled or finished jobs (409 otherwise), at most 12 of at most 8 MB, only real JPEG, PNG or WebP; the report only for a finished job (409), and it never shows prices, the technician or their pay.

### Frontend: finishing a visit and photos ✅
```
/today (list) --tap--> /today/:id   GET /my/jobs/:id (the visit)  +  GET /my/jobs/:id/photos
   Photos:  choose --> phone shrinks (<= 2000 px JPEG) --> POST /my/jobs/:id/photos (multipart "file", 60 s limit), one at a time --> shown from /api/photos/:id
   Finish:  note (optional) --> "Mark this visit as done?" --> POST /my/jobs/:id/complete {notes}  --> Done (warranty starts, confirmation reminder skipped)
```
The server's rules the screen relies on: only the technician's own visit (404 otherwise), scheduled for today or earlier (409 for a later day), finish once (409 for a second time), at most 12 photos of at most 8 MB, only real JPEG, PNG or WebP.

### Frontend: the technician's day ✅
```
technician signs in --> /today --GET /my/jobs (own visits for the server's "today"; no prices, no pay)--> cards: customer, address, [Call], the work, office notes, To do | Done
                                   Refresh button; the last list is kept if a refresh fails
```
The office never sees this page (steered to Home; the server answers 403 to `/my/jobs`), and a technician is steered back here from every office address. Each card opens the visit, where photos are added and the visit is finished (next section).

### Frontend: managing jobs ✅
```
/jobs?view=today|tomorrow|overdue|confirm|quotes|day  [&date=][&tech=]   --GET /jobs (status, date_from/to, technician_id, confirmed; 50 a page)-->  cards --> /jobs/:id
/jobs/:id  "What you can do":  Schedule / Change  -->  /jobs/:id/edit  --PATCH /jobs/:id (only what changed)-->  back to the job ("Saved.")
                               Confirm / Undo     --POST /jobs/:id/confirm | unconfirm-->  (sends nothing to the customer)
                               Cancel (asks first) --POST /jobs/:id/cancel-->  final
```
Every Home number opens the list it counts. After a change the job in the cache is replaced and the jobs lists, Home and that customer's visits are refetched. Server rules the screen relies on: only a quoted or scheduled job can change; a technician or date can be changed, never cleared; moving the date clears the confirmation and moves the day-before reminder; a new technician's current pay rate is copied in; cancelling skips the job's reminders.

### Frontend: making a job ✅
```
Customer page "New job" --> /jobs/new?customer=ID          Calculator "Make a job from this quote" --> /jobs/new (services + areas come along)
/jobs/new:  customer (search, tap)  +  services and areas (live server price)  +  [technician, date]  +  notes
            --POST /jobs-->  scheduled (technician AND date) | quote (anything less)   -->  /jobs/:id (read-only for now)
```
The price, warranty and the technician's pay are copied into the job when it is made. A scheduled job also gets its day-before WhatsApp confirmation prepared. Technician choices come from `GET /technicians` (names only). Dates use the business's own "today" from the server.

### Frontend: price list and quotes ✅
```
Price list --GET /services (--include_inactive)-->  A to Z; owner: Add / Edit  --POST / PATCH (only changed fields)--> list refreshed
Quote calculator:  choose service + area (1 to 20 lines) --(400 ms pause, cancel stale)--> POST /quotes/calculate {service_id, area_sqft as exact text}
                   <-- lines, total (the server's rounding); owner + chosen technician: pay and "you keep"
```
The same server maths prices a job when it is created, so a quote and the job made from it cannot disagree. A rate change affects only quotes made from then on. Owner and staff can quote; only the owner changes prices or sees technician pay; technicians see none of it.

### Frontend: the app in pieces, and moving between screens ✅
```
Build:   index-<hash>.js (start-up: sign-in, Home, a technician's Today, the frame, ~46 kB)
         vendor-<hash>.js (React, router, forms, validation: ~468 kB; its name only changes when a library does)
         <Screen>-<hash>.js  one piece per other screen, fetched the first time it is opened (+ small shared pieces)
Worker:  the build writes the list of every .js and .css piece into sw.js; install saves them all, so a screen not yet opened still opens offline
Frame:   <AppShell>  =  menu + <main>  +  <RouteBoundary> around the screen:
           while a screen's code is fetched: "Opening…"      if it cannot be fetched: "This screen could not be loaded. Check your connection, then reload the app." [Reload the app]
           if a screen breaks while drawing: "Something went wrong on this screen. ..." [Reload the app]       (no technical words; moving to another screen starts fresh)
         useFocusOnNavigation: after the PATH changes, focus goes to the new screen's heading (read out; the next Tab goes into the screen); not on first load,
           not for filters (query only), waits for a late heading, leaves focus alone if the person is already typing, falls back to the content area after 3 s
Not found: its own screen ("Page not found", link Home / to the technician's visits) with its own title
Phone calculator: a bar with the server's total stays on screen just above the bottom menu (hidden from screen readers, not shown at tablet size and up)
Large text: buttons wrap their words (the shared Button no longer forces one line), the header's main action wraps, total rows wrap
```

### Frontend: installable and offline-aware (PWA) ✅
```
Build (npm run build):  public/{manifest.webmanifest, icons/*.png, icon.svg, sw.js}  -->  dist/      sw.js gets a fingerprint of the build written into it
Page head:   manifest link, theme colour #086733, apple-touch-icon, viewport-fit=cover
Start-up (main.tsx):  listenForInstallOffer()   registerServiceWorker() (real builds only)   <PwaBanners /> above everything

Service worker (sw.js)                    kept on the phone                          never touched
   install: fetch /index.html and the       /index.html, /assets/* (the app's           anything under /api (data, and the printable
   /assets/* files it names, into            own scripts, styles, fonts) under          bills, reports and receipts), any save (POST,
   cache app-<build>; WAITS                  one cache named after the build            PATCH, DELETE), other sites, icons, the manifest
   activate: delete older app-* caches, claim
   any address of the app, navigating: the saved /index.html (works with no signal); nothing saved and no signal: a plain "You are offline" page
   a message {type:'SKIP_WAITING'} (only the app sends it, only when the person taps Update now) makes the waiting version take over
App:   "You are offline" bar (browser online/offline events)   "A new version of the app is ready. [Update now]" bar   More page: "Install the app"
       data requests and saves use networkMode 'always': with no signal they FAIL at once with the usual message, and a save never waits to fire later
```
The browser decides there is a new version by comparing `sw.js` byte for byte, so the build writes its fingerprint into it (and refuses to build if the placeholder is missing or doubled). The app asks for a new version on every return to the front and hourly. A new version is never applied by itself: the screen would reload under someone who is typing.

### Frontend: the activity log and a customer's personal data (owner only) ✅
```
More --> Activity log   /more/activity   GET /audit   newest first, 50 at a time ("Show more"), read only
   filters: What was done (grouped list) | Who did it (the team) | From day | To day      ?action=&user=&from=&to= in the address (odd values dropped)
   each entry: a sentence ("Asha Patel recorded a payment (upi)."), the time and where it came from, a link to what it was about (customer, job, bill, ...)
Customer page (owner only, not for an already-erased customer)   "Their personal data"
   [Download their data]   GET /customers/:id/export  --> a file  customer-<id>-data.json  made on this device, nothing kept in the app
   [Erase their personal data]  asks, lists what will happen, needs the word ERASE typed   POST /customers/:id/erase {"confirm": "ERASE"}
        after it: the customer shows as "Erased customer #id", every list in the app is read again, "Erased for good. N jobs cleared, M photos deleted." stays
```
The log's sentences are built on the screen from the entry's action and its small facts (amounts, receipt numbers), as plain text; money is formatted from the server's exact text. A kind of entry the screen does not know is still shown, in plain words, never hidden. A test reads the backend source and fails if the backend starts writing a kind of entry the filter list does not have. The log cannot be changed or cleared from anywhere (the server answers 405 to any write), and it never holds passwords or a customer's name (proved on a real server).

### Frontend: business details ✅
```
More --> Business details   /more/business   GET /business   name, phone, address, UPI id, warranty terms (owner and staff can read)
   [Save changes]  (owner only; disabled until something changes)   PATCH /business   only the changed fields; an emptied detail is sent as null
   422 messages are put beside their own box; "Saved." stays until something is changed again; staff see the same boxes read-only with a note
```
Where the details appear: the printable bill (name, address, phone, UPI id, warranty terms), the service report and the technician payout receipt (name, address, phone), and the WhatsApp messages (`{business_name}`). **All of these read the details when they are opened, not when they were made, so a change also shows on older bills and reports** (proved on a real server). After a save the screen refreshes the WhatsApp reminders and their wording preview, which carry the name. The form is rebuilt from the saved copy whenever that changes (a colleague's save, a refresh), so a colleague's change is never sent back; the "Saved." notice lives in the page above the form so it survives that rebuild.

### Frontend: the team (owner only) ✅
```
More --> Team (owner only)   /more/team            GET /users     "Can sign in" (role, phone, technician's pay per job) | "Access switched off"
   [Add a person]            /more/team/new        POST /users    name, phone, Office staff | Technician (+ pay per job), first password ["Suggest a password"]
   one person                /more/team/:id        (found in the same GET /users list)
        Pay per job (technicians)   PATCH /users/:id/pay            applies to jobs given from now on; jobs already made keep theirs
        Password (staff, technicians) POST /users/:id/reset-password  asks first; signs them out everywhere; clears the field after
        Access                       POST /users/:id/deactivate | /reactivate   asks first to switch off; you and owners cannot be switched off
```
Owner only: the screens are inside the owner-only part of the router, the More page shows the link to owners only, and the server answers 403 to staff and technicians and 404 for another business's people. Passwords are never kept: they live only in the box, are cleared after a successful reset, and are never in the address, the history or the list the server sends. "Suggest a password" makes three groups of four letters and digits that cannot be mistaken for each other (no 0/o, 1/l/i), using the browser's secure random numbers. After a change the team list, the "who does this job" choosers, the quote calculator and the payouts are refreshed.

### Frontend: warranty lookup ✅
```
Home "N warranties ending soon" --> /more/warranties?view=ending      More --> Warranty lookup --> /more/warranties
GET /warranties?q=&status=&limit=50&offset=    search box (name, area, address or phone; the last 4 digits work), 300 ms after typing stops
   chips: All (all) | Running (covered) | Ending soon (expiring, next 30 days, soonest first) | Ended (expired)     ?view=&q= in the address
   card: customer (link), call link, area and address; service, badge in words (Running / Ending soon / Ended), "Ends 10 Jan 2028 · 385 days left",
         "24 months warranty · treated on ... · 1,200 sq ft", link "Open the job"
   no match: says what was searched, offers "Clear the search" and "Look in the customers" (/customers?q=)       "Show more" for each further 50
```
Owner and staff only (a technician is steered to Today and the server answers 403). Dates and areas are shown from the server's exact text; the days left and the status are the server's own (the screen never works out a date). The search is sent as plain text and the server treats `%`, `_` and `\` as ordinary characters. Home's count and this page use one definition of "ending soon", so the number on Home and the list it opens agree. An erased customer's warranties stay (the business keeps its records) and are listed under "Erased customer #id" with no phone.

### Frontend: one customer ✅
```
/customers/:id  --GET /customers/:id-->  details (phone call link, area, address, private notes)   [404: "not found", same for another business's customer]
                --PATCH {whatsapp_opt_out}-->  WhatsApp on/off (the server skips waiting reminders when turned off)
                --GET /warranties?customer_id=-->  Warranties (Active / Ending soon / Ended, days left)
                --GET /jobs?customer_id=-->  Visits (newest first, quotes on top)
/customers/:id/edit --PATCH only the changed fields--> back to the page with "Saved."   (duplicate-phone warning if the number was changed)
```
Warranties and Visits load separately, so one failing never hides the rest.

### Frontend: customers ✅
```
Customers --GET /api/customers?q=&offset=&limit=50--> list (name, call link, place, "No WhatsApp"), 50 at a time, "Show more"
   search box (waits 300 ms, cancels stale requests, keeps ?q= in the address)
Add customer --GET ?q=<phone> (is this number already here?)--> warning, or --POST /api/customers--> back to the list with "Added …"
```
Owner and staff only (a technician is steered away, and the server refuses). The customer's own page (details, edit, history) comes next.

### Frontend: the Home overview ✅
```
Home (owner / staff) --GET /api/overview--> counts for today, tomorrow, overdue, unconfirmed, unbilled, unpaid (+total), reminders due, warranties ending, [owner only: technician pay owed]
  -> "Visits" (today, tomorrow)  ->  "Needs attention" (only lines with something to do, most urgent first)  ->  "Technician pay" (owner only)
```
Every line is a link into the section that deals with it. Refreshes when the app comes back to the front, or on the Refresh button.

### Frontend: signing in 🚧
```
Login form --POST /api/auth/login--> FastAPI: checks phone + password, lockout, audit
   200: sets the HttpOnly session cookie  -> app goes to Home (role-based landing page: step 6)
   401: ONE message for wrong password / unknown phone / locked / disabled  -> shown as-is
   429: too many attempts from this address -> button counts down the server's Retry-After
```
The browser keeps the cookie and sends it by itself; the app's code never sees it.

**Knowing who is signed in (built):** on every page load the app asks `GET /api/auth/me`. 200 = the user and role; 401 = nobody. Nothing private is drawn until that answer arrives.
```
open any address -> "Checking your sign-in…" -> me?
   nobody          -> /login (remembers the page you wanted)   -> sign in -> back to that page
   owner / staff   -> office screens (Home, Customers, Jobs, Money, More, Account)
   technician      -> Today and Account only; office addresses redirect to /today
```
**Ending a session, three ways, all the same result** (every cached answer wiped, back to /login):
1. the person presses **Sign out** (the server deletes the session first; if that fails they stay signed in and are told),
2. **any request answered 401** (expired, signed out elsewhere, password changed),
3. **coming back to the app** triggers a fresh `me` check that finds nobody (a notice says "Your session ended").
The role menus and redirects are convenience; the server enforces every permission.

### Frontend: layout on phones and tablets 🚧
One shell (`AppShell`) wraps every signed-in screen and adapts to the screen: **phone** = slim top bar plus a bottom bar of five big tabs (Home, Customers, Jobs, Money, More), kept clear of the phone's home indicator; **tablet and wider (768 px+)** = a side menu on the left and no bottom bar. Content is capped at a readable width. Owner and staff share five tabs (everything else sits under More); **technicians get only Today and Account** (`src/app/nav.ts`, wired to roles at sign-in, step 6). Accessibility basics are in the shell: a "Skip to content" link, labelled navigation landmarks, the current page marked for screen readers, visible focus rings, and 44 px minimum targets. Checked at 390 px and 360 px phone widths, 820 px tablet and 1280 px desktop.

### Finishing the backend: lookups, photos, privacy, operations ✅
- **Warranty lookup** (`GET /warranties`): replaces the diary. Search by name, phone, area or address, filter covered / expiring / expired, with the days left and soonest-first ordering for expiring ones.
- **Overview** (`GET /overview`): the counts a morning screen needs (jobs today and tomorrow, overdue, tomorrow's unconfirmed visits, completed but not billed, unpaid bills and total, reminders due, warranties expiring). What technicians are owed appears for the owner only; for staff it is `null`.
- **Audit viewer** (`GET /audit`): owner only, read-only, filterable by action, entity, user and dates.
- **Service report** (`GET /jobs/{id}/report`): a printable page for a completed job, with services, warranty and notes but **never prices, the technician or pay**. Same escaping and strict policy as the bill.
- **Photos:** see section 8. A technician can add photos only to their own job; the office can add, list and delete; at most 12 per job (enforced under a row lock, so 20 simultaneous uploads give exactly 12 successes).
- **Privacy:** `GET /customers/{id}/export` (everything we hold about a person, minus technician pay) and `POST /customers/{id}/erase` (needs `{"confirm":"ERASE"}`): replaces the name, clears phone, address, notes and job notes, deletes photos and files, skips reminders, sets opt-out. **Invoices and payments are kept** (the business must keep its accounts), now pointing at "Erased customer #id". An erased customer cannot be edited or booked.
- **Operations:** `/health` (is it up) and `/ready` (can it reach the database); a Docker image running as a non-root user; `docs/deployment.md`; `scripts/backup_and_verify.py`, which dumps the database, restores it into a scratch database, compares row counts and a content fingerprint for every table, and only then says OK. **A backup that was never restored is only a hope**, so the script is the restore test.

### Notifications: a technician is told when a job is assigned ✅
A phone that the person agrees to (Account page, "Turn on notifications") gives the browser's push address and two keys; they are stored in `push_subscriptions` (per business, row-level security forced, unique per business and address). When the office creates a scheduled job, or assigns or reassigns one (or a quote becomes scheduled), the job endpoint puts a message in an **outbox**. The outbox is sent after the transaction has **committed** (it closes after the database, because FastAPI closes dependencies in reverse order), to every device of that one technician, in parallel with a three second budget, signed with our VAPID key and encrypted for each device by `pywebpush`. A device the push service says is gone (404/410) is forgotten. A failure of any kind is logged without personal data and never fails the request. The message is generic ("New job assigned. Open the app to see your visits.") and tapping it opens `/today`. In the browser `public/sw.js` shows every push and opens only in-app addresses; signing out first switches the phone off. With no VAPID settings the whole feature is off. See [security.md](security.md) and problem 64.

## 8. Planned features and how they'll work 🔜

- **Technician view:** built (see "Jobs"): own jobs for a day, mark done with a note and photos. Still to build: the phone-friendly frontend (PWA, online only in v1).
- **Photos:** built (`app/photos.py`, `images.py`, `storage.py`). Upload to a private folder under a random name; only JPEG/PNG/WebP, size and pixel limits, always re-encoded (strips location data). Served only through the API to the office or the assigned technician. The database stores the key. On a host with no permanent disk, move the folder to object storage (S3-style) later.
- **Bill PDF file:** the bill page is built (see "Business details and invoices"). The PDF file comes next, with bundled fonts so Indian-language names print.
- **Reminders:** a daily job creates `pending` reminders (day-before confirmation, follow-up, warranty expiry). A person taps a `wa.me` link with a pre-filled message. Free, and a human sends it.
- **Technician cut:** `technician_cut` is a fixed amount per job, with `technician_paid_at` to track payout.
- **AI (phase 2):** enquiry understanding, technician notes to customer report. A human approves any AI-written message before it reaches a customer, minimal data goes to the model, and inputs, outputs, and cost are logged. Compare at least two models on a small test set first.
- **Deployment:** small paid host with managed Postgres and HTTPS. Not on a free tier that expires. Daily backups with one tested restore.

## 9. Scaling thinking (for interviews)

Today's design comfortably serves hundreds of small businesses on one modest server and database. The first bottlenecks would be:
1. Database connections: add a connection pooler.
2. PDF generation and photo processing: move to a background worker.
3. Reminders: already batch-style, so easy to move to a scheduled worker.

We don't build any of that until real usage shows it's needed.

## 10. Open questions

- How should rescheduled and missed visits be tracked if he wants history? (Possible `job_events` table.)
- Do yearly contracts come soon enough to design for now? (Currently parked.)
- Per-business invoice numbering and GST: not confirmed with him yet.
- **Technician pay model (confirmed 2026-12-18):** each technician has their own fixed pay per job, different for each. Built. If pay ever also depends on the area or the service, add a rate per technician per service.
- Should staff be allowed to give a discount or type a custom price on a quote? (Not in v1; the calculator uses the price list only.)
- **GST (planned for the future):** the customer is **not GST-registered yet but will be**. When he is, the bill needs his GSTIN, tax lines (CGST/SGST or IGST), and usually a financial-year invoice number such as 2026-27/0001. The bill is deliberately plain until then. Nothing built today blocks adding it: the invoice already keeps the amount and its lines separately.
- **Payments:** only whole payments for now (no partial payments, no due dates). Is that enough?
- **Technician visibility:** a technician cannot see what he is owed. Would the owner want him to? (Currently no, by design.)
- **WhatsApp wording and consent:** the owner/his friend writes the Gujarati (and any Hindi) wording in the app. Customers should be told at booking that they will receive WhatsApp messages about their visit and warranty, and that replying STOP stops them. Check the data-protection side with a qualified person before other businesses use this.
- **Follow-up and unpaid-bill reminders:** deliberately not built yet. The data model allows a `followup` kind.
- **Double-booking:** nothing stops a technician being given two jobs at the same time. The list filter shows a technician's day. Add a warning if it becomes a problem.
- **Customer notes for the technician:** the owner's private notes on a customer are hidden from technicians. If a note like "dog at home" is needed on site, put it in the job's instructions.
- Does the technician need offline mode? (Out of scope for v1.)

## 11. Short answers for interviews

- **Why one database with RLS, not a database per tenant?** Cheapest and simplest for many small tenants, with isolation enforced by the database itself and tested.
- **What if a developer forgets a `WHERE business_id`?** RLS returns nothing for the wrong business, and a test fails if a table lacks RLS.
- **Why copy the rate into `job_items`?** So changing the price list never rewrites history.
- **What would you change at scale?** Add a connection pooler, move PDFs and photos to workers, and consider read replicas.
