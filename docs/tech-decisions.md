# Technical decisions: what we use and why

A reference list of every tool and library in the project, why it was picked, what else was possible, and what it costs us. For how the pieces fit together, see [system-design.md](system-design.md).

**Status key:** ✅ in use · 🔜 planned

---

## Stack at a glance

| Area | Choice | Status |
|---|---|---|
| Language | Python 3.13 | ✅ |
| Web framework | FastAPI + Uvicorn | ✅ |
| Validation / config | Pydantic, pydantic-settings | ✅ |
| Database | PostgreSQL 16 | ✅ |
| DB driver | psycopg 3 | ✅ |
| Query layer | SQLAlchemy 2 (engine + `text()` SQL) | ✅ |
| Migrations | Alembic with plain SQL files | ✅ |
| Password hashing | argon2-cffi (argon2id) | ✅ |
| Sessions | Random token in an `HttpOnly` cookie, hash stored in a `sessions` table | ✅ |
| Tests | pytest + FastAPI TestClient (httpx) | ✅ |
| Local DB | Docker Compose | ✅ |
| API docs | OpenAPI + Swagger UI, exported to `docs/openapi.json` | ✅ |
| Secret scanning | gitleaks via pre-commit | ✅ |
| Frontend | React + TypeScript, as a PWA | 🔜 |
| Messaging | WhatsApp click-to-send links | 🔜 |
| PDFs, file storage, hosting | not chosen yet | 🔜 |

---

## Decisions

### Python + FastAPI
- **Why:** Python is where the AI work will happen (phase 2), so one language covers the core and the AI. FastAPI gives fast development, automatic request validation, and automatic API docs. It's a common choice in job listings for AI-integration roles.
- **Alternatives:** Node.js/Express (already known), Go, .NET.
- **Cost:** Slower raw speed than Go, and weaker typing than TypeScript. Irrelevant at this scale.
- **Decision rule:** we stay on FastAPI. No "fallback to Node" debate.

### Python 3.13 (not the Mac's default 3.9)
- **Why:** 3.9 is past end-of-life and crashed on modern syntax (`str | None`). 3.13 was already installed.
- **Lesson:** the README now states "Python 3.10 or newer".

### Pydantic and pydantic-settings
- **Why:** Pydantic validates every incoming request (types, lengths). pydantic-settings reads configuration from environment variables, so no secrets live in code.
- **Cost:** none worth noting.

### PostgreSQL 16
- **Why:** reliable, relational data (customers → jobs → lines → invoices), strong constraints, and **row-level security**, which is the core of our multi-tenant safety. `pgvector` is available later if search is needed.
- **Alternatives:** MySQL (no real RLS), MongoDB (this data is relational), SQLite (no RLS, not for multi-user).
- **Cost:** needs a managed host in production. Plan for backups.

### Row-level security + composite foreign keys
- **Why:** so the database itself enforces that one business can't see or link to another's data, even if our code has a bug.
- **Cost:** every request must set `app.business_id` (done in one place, `tenant_db`), and the app must connect as a limited role (`app_user`), not the owner. Slightly more setup, much stronger safety.

### psycopg 3
- **Why:** the modern, maintained Postgres driver for Python, and it's what SQLAlchemy 2 recommends.
- **Gotcha we hit:** it reads `%I` inside SQL strings as a placeholder, which broke our migration. We now send the migration file through a plain cursor with no parameters.

### SQLAlchemy 2, used with plain SQL (`text()`) for now
- **Why:** we use SQLAlchemy for the connection pool and transactions, and write SQL with bound parameters. No string-built SQL anywhere, which prevents SQL injection. Plain SQL keeps the code easy to read and explain.
- **Honest note:** we have **no ORM models yet**. If the code grows a lot of repeated queries we may add models later. That is a deliberate "keep it simple first" choice, not an oversight.

### Alembic with plain SQL migrations
- **Why:** Alembic is the standard migration tool for SQLAlchemy and gives versioned, repeatable, reversible database changes. Our first migration reads a plain `.sql` file because it uses Postgres features Alembic can't auto-generate (RLS policies, roles, grants).
- **Rules:** migrations run as the table **owner** role (`pest_owner`). The running app uses `app_user`. Every new business table needs its composite keys, RLS policy, and grants. A test fails if RLS is missing.
- **Tested:** upgrade, downgrade to nothing, and upgrade again all work.

### argon2id for passwords (argon2-cffi)
- **Why:** the current first choice in OWASP's password storage guidance. It is deliberately slow and memory-hungry, so stolen hashes are expensive to crack. Passwords are never stored or logged.
- **Alternatives:** bcrypt (older, fine for legacy), scrypt, PBKDF2 (for compliance needs).
- **Cost:** a login takes tens of milliseconds of CPU on purpose.
- **Verified 2026-12-17:** the library's defaults are 3 iterations, 64 MiB memory, 4 lanes. That is stronger than OWASP's stated minimum (19 MiB, 2 iterations, 1 lane). Re-check if the library or OWASP changes.

### Server-side sessions in an `HttpOnly` cookie (Python's `secrets` + SHA-256)
- **Why:** the cookie can't be read by JavaScript, so a script-injection bug can't steal the session. `SameSite=Lax` plus an `Origin` check blocks cross-site request forgery. `Secure` and the `__Host-` cookie prefix turn on in production.
- **How it works:** login makes a random 256-bit token (`secrets.token_urlsafe(32)`). The browser gets the token. The database `sessions` table gets only its **SHA-256 hash**, so a database leak doesn't give attackers working sessions. A fast hash is fine here, unlike for passwords, because the token is already random and can't be brute-forced.
- **What it buys us:** logout deletes the row, so a copied cookie dies immediately. Deactivating a user, or `revoke_all_sessions`, also takes effect at once.
- **Alternative we replaced (JWT):** a signed token can't be cancelled before it expires. Current guidance favours server-side sessions for a first-party web app talking to its own backend. JWT fits better for service-to-service or third-party API access.
- **Cost:** one indexed database lookup per request.

### Security checks we run
- **Unit and integration tests** (550): pytest against the real local Postgres, as the limited `app_user` role.
- **End-to-end probe** (`backend/scripts/e2e_check.py`, 292 checks): starts its own dev and production servers, uses temporary businesses, hits every endpoint over real HTTP, and fires attack-style input: SQL injection strings, NUL bytes, oversized and malformed bodies, 30 parallel password guesses, cross-business access, CSRF/CORS from a hostile origin, cookie replay after logout, response-time comparison for account enumeration, and production cookie flags. Cleans up after itself.
- **Bandit** (static scan for insecure code patterns) and **pip-audit** (known-vulnerable dependencies): both clean on 2026-12-17. Neither is installed through `requirements.txt` or run automatically yet.
- **Rule tests** (`tests/test_code_rules.py`): fail if anyone builds SQL with string formatting, or uses the unsafe `Depends(tenant_db)` instead of `TenantDb`.
- **Live-server test** (`tests/test_commit_before_response.py`): starts a real server and checks the database the instant each response arrives.

### Test layout: shared helpers and conftest
- `tests/helpers.py` builds businesses and users straight in the database (as the table owner) and logs in. `tests/conftest.py` provides the `owner`, `world`, and `client` fixtures. New test files reuse them instead of copying.
- Every test cleans up the rows it created. 550 tests run in about 110 seconds against the real local Postgres.

### Reminder messages and links (`app/reminder_rules.py`)
- **Blanks:** a regex finds `{name}` and replaces known names in **one pass** (`re.sub` with a lookup), so values are never scanned again. Anything not in our five blanks is left exactly as typed, and the wording is never passed to `str.format`, `eval`, or a template engine. Saving wording with an unknown blank is refused.
- **Link:** `https://wa.me/<number>?text=<message>`, with the message percent-encoded (`quote(..., safe="")`). The number is digits only with the country code first and no `+`. A 10-digit number gets the business's country code; a `+` number is trusted; an 11 to 15-digit number is assumed to include a country code; a leading 0 is a local prefix and is dropped; anything shorter gets no link and a plain explanation.
- **Length:** one guide says WhatsApp limits a prefilled message to about 140 characters, but I found no official confirmation. The default messages are longer than that, so **test on a real phone** and shorten the wording if WhatsApp trims it.
- **Where reminders come from:** small functions called from the job and customer actions (`sync_confirmation`, `create_warranty_reminder`, `skip_pending`, `skip_pending_for_customer`), inside the same transaction.

### Time limits and failing cleanly (`app/db.py`, `app/timeouts.py`, `app/main.py`)
- **Database:** `connect_timeout` 5 s (a new connection gives up), `statement_timeout` 15 s (a runaway query is cancelled by the server), `pool_timeout` 10 s (waiting for a free pooled connection), and `pool_pre_ping` (a dead pooled connection is replaced quietly). All configurable (`DB_CONNECT_TIMEOUT_SECONDS`, `DB_STATEMENT_TIMEOUT_MS`).
- **Errors:** `OperationalError`, `InterfaceError` and a pool timeout become a **503** with `Retry-After: 5` and a plain message. The exception type goes to the log; the text (which can contain hosts or queries) never reaches the user.
- **Request limit:** a small ASGI middleware (`RequestTimeoutMiddleware`, `REQUEST_TIMEOUT_SECONDS`, default 30) answers **504** if the endpoint hasn't responded in time. It does not cancel the work: our endpoints run in worker threads, which can't be cancelled while blocked on the database, and anyio shields them. So it stops waiting, answers, and discards whatever the stuck work later tries to send. It sits innermost so the 504 still gets CORS and security headers.
- **Known limit:** a stuck request still holds a worker thread and a database connection until the database answers. Under a long outage the pool can fill; later requests then get 503/504 quickly instead of hanging. A reverse proxy timeout is the second line of defence.
- **Why test it for real:** the unit tests passed before the fix. Only freezing the real database showed the hang.

### Locking for money (`app/payouts.py`)
- To pay or undo, the code first selects the named jobs `ORDER BY id FOR UPDATE`, then compares how many it got with how many were asked for. Fewer means something wasn't eligible, so the whole request is refused and the transaction rolls back.
- Locking in one fixed order means two requests that overlap wait for each other instead of deadlocking, and the second then finds the jobs already paid and is refused.
- Summing uses exact decimals, and the summary query casts to `numeric(12,2)` so even a zero comes back as `"0.00"` like every other amount.

### Seeing the bill without a server (`scripts/sample_bill.py`)
`python scripts/sample_bill.py` renders a paid and an unpaid bill from **made-up data** with the real template and the real `render_bill` function, into `backend/sample-output/` (git-ignored). Open it in a browser, or print it. The README screenshot was taken from it with a headless browser. A real bill is at `GET /invoices/{id}/bill` after logging in.

### The bill page (`app/invoices.py`, `app/templates/bill.html`)
- **Jinja2, autoescape on:** every `{{ value }}` is HTML-escaped. The template has no `|safe` anywhere. Money uses a small `inr` filter for Indian digit grouping (`123456.7` becomes `₹1,23,456.70`).
- **Content-Security-Policy `default-src 'none'`:** the page needs no scripts, images, fonts, or forms, so none are allowed. `style-src 'unsafe-inline'` is the only exception, for the page's own small stylesheet.
- **Print-friendly:** a `@media print` style removes the grey background so Print, then Save as PDF, looks like a proper A4 bill.
- **Unicode:** the page is UTF-8 and the font list includes Noto Sans Gujarati and Devanagari, so customer names in those scripts display in the browser.

### Dates and time zones (`app/timeutil.py`)
- Every "today" (the technician's day, the earliest booking date, when a warranty starts) is **today in the business's time zone**, from the `business_timezone` setting (an IANA name such as `Asia/Kolkata`). A server's clock is UTC, which is a day behind for the first hours of an Indian morning.
- `tzdata` is in `requirements.txt` so the time-zone database comes with the app and doesn't depend on the host (slim containers often have none).
- A test sets two zones 25 hours apart and checks the date differs, proving the setting is used.
- Warranty end = completion date + the service's months, using calendar months (31 Jan + 1 month = 28 or 29 Feb), done in PostgreSQL.

### Money handling (`app/money.py`)
- **Decimal, not float:** `0.1 + 0.2` is `0.30000000000000004` as floats and exactly `0.30` as decimals. Prices, rates, areas, and pay are `Decimal` in Python and `numeric(10,2)` in Postgres.
- **Text over the wire:** the API returns `"3000.00"` (a string) so no client can lose precision. Numbers or text are accepted as input.
- **Rounding:** half-up to the paisa per line (2.525 becomes 2.53, like a calculator; banker's rounding would give 2.52). The total is the sum of the rounded lines.
- **Limits:** rate at most 1,000 per sq ft, area at most 50,000, so the largest line fits `numeric(10,2)`. The same limits are CHECK constraints in the database (migration 0003).

### OpenAPI / Swagger docs, saved in git
- **What:** FastAPI generates an OpenAPI spec and a Swagger page at `/docs` from our code. We improved it: a description with "how to try it", typed responses, documented error codes, and the cookie login marked on protected endpoints.
- **Tracking:** `python -m app.export_openapi` writes `docs/openapi.json` (full spec) and `docs/api-endpoints.md` (readable table). Both are committed, so every API change shows up in a git diff. Tests fail if the files are stale, or if an endpoint has no `summary=`/`tags=`. That keeps the docs from drifting.
- **Why this way:** the spec comes from the code, never written by hand, so it can't lie. It also lets a frontend or a tool generate a typed client later.
- **Safety:** `/docs` and `/openapi.json` are off in production (verified: 404).
- **Gotcha we hit:** browsers send the API's own address as `Origin` when you press "Try it out", and our CSRF check refused it. In development we now also allow the API's own address. Another website is still refused (tested).
- **Limit:** the "Authorize" padlock doesn't do anything for our cookie login. Use `POST /auth/login` instead, as the page's description explains. The spec must be exported in development mode, because production uses a different cookie name.

### Frontend foundation (`frontend/`)
- **Vite + React 19 + TypeScript, in the same repo.** One repo because the screens and the API change together and `docs/openapi.json` is shared (see system-design). Vite is the standard fast build tool; the scaffold was pinned (`create-vite@9.4.1`) so it can be reproduced.
- **TypeScript strict, plus `noUncheckedIndexedAccess`.** The scaffold did not set `strict` explicitly, so we did. Many bugs (a missing value used as if it were there) are then caught when building, not by a user.
- **`.npmrc` with `ignore-scripts=true`.** npm packages can run code on your machine the moment they are installed; this is a common supply-chain attack. Blocking it costs nothing for our packages. `engine-strict` refuses an unsupported Node version, and `save-exact` writes exact versions.
- **`.gitignore` blocks `.env` files** (only `.env.example`, with no secrets, is tracked). Rule: only public values may go in a `VITE_` variable, because they end up in code anyone can read.
- **oxlint** (the scaffold's linter) now; security-focused lint rules are added when the first screens exist.

### Talking to the API: proxy, generated types, one error shape (`frontend/src/api/`)
- **The browser only talks to its own address.** Everything under `/api` is forwarded by the dev server (Vite proxy) to the backend, with the prefix removed. Production does the same with a reverse proxy. Why: the login cookie is `SameSite=Lax` and the backend checks the `Origin` header. One site means both work with no loosened setting (no `SameSite=None`, no wide CORS). Checked for real: a login from our own address reaches the backend (401 for a wrong password), and a foreign `Origin` through the same proxy still gets 403.
- **Types are generated from `docs/openapi.json`** (`npm run api:types`, tool: openapi-typescript, a build-time tool that never ships) and the client is **openapi-fetch** (about 6 KB, same maintainers). Every call is checked against the API: a misspelled path or a wrong body fails the build. `npm run api:check` fails if the generated file is stale, the same idea as the backend's OpenAPI test. Chosen over writing types by hand (drifts) and over a bigger generator (more code to trust).
- **TypeScript is pinned to 5.9.3, not 7.** The scaffold installed TypeScript 7, but openapi-typescript requires 5.x. Forcing the install would hide a real mismatch (problems-and-fixes 32). TypeScript 7's benefit is speed, which does not matter at this size. Revisit when the tools support 7.
- **One error shape (`errors.ts`).** Every failure becomes an `ApiError` with a message safe to show. Only the backend's own plain 4xx messages are shown; server errors (5xx) and anything unexpected get a fixed sentence, so internal detail never reaches a screen. Handled: no connection, a 20-second timeout, 429 with the wait time, 413, 403, and form errors per field (422).
- **Lost sessions are handled in one place.** A 401 anywhere except login and "who am I" calls a handler the session layer registers (step 6).

### Look and feel: Tailwind, shadcn/ui, tokens (`frontend/src/index.css`, `src/components/ui/`)
- **Tailwind CSS v4** (build-time only, in devDependencies) and **shadcn/ui** (radix base, `vega` preset, pinned CLI `shadcn@4.24.1`). shadcn copies component source into our repo, so we own it; accessible behaviour comes from Radix. To add a component: `npx shadcn@4.24.1 add <name>`, then read every new file and package before committing.
- **Reviewed what the CLI added.** The helper imports `cn` from an npm package of that name; checked: published by the shadcn maintainer from the shadcn-ui organisation, so kept. The CLI also added itself (`shadcn`) as a runtime dependency just for one CSS file, which pulled in a large tree. We ran `shadcn eject`, which inlines that CSS and removes the dependency: **224 to 90 top-level packages**, audit still clean. Cost: future CLI updates to that CSS don't apply by themselves (acceptable; we own it).
- **The font is bundled** (`@fontsource-variable/inter`, self-hosted), not loaded from a font CDN: no third-party requests, and the strict Content-Security-Policy can say `font-src 'self'`.
- **Tokens:** a calm green primary, soft status colours (success, warning, info, error), radius, and **44 px minimum tap targets** (we raised the shadcn button sizes, which defaulted to 36 px). Contrast was **measured, not eyeballed** (WCAG AA 4.5:1 for text, 3:1 for field borders and focus rings): all pass after two fixes (error text and input border).
- **No dark mode in v1.** The `dark` variant is tied to a `.dark` class that nothing sets. (Removing it entirely made Tailwind follow the phone's dark setting, which would have mixed light tokens with dark-only styles.)
- **Reduced motion respected** globally; text size adjust disabled so phones don't enlarge text on rotation.
- **Router: react-router 7.18.8, not 8.** Version 8 needs Node 22.22+, and this machine has Node 20.19. `engine-strict` stopped the install, as intended.
- **Node 20 reached end of life on 30 April 2026** (no more security patches). Fine for a local dev tool for now, but upgrade to Node 22 or 24 LTS before building for production, and then revisit router 8.

### Frontend testing: three layers (`frontend/`)
- **Vitest + Testing Library + jsdom** for logic and components (`src/**/*.test.ts(x)`): the error mapping (a 500 never shows backend detail, 429 reads Retry-After, 422 gives per-field messages), the API client (relative address only, cookies same-site only, the 401 rule), the layout shell (the right menu per role, the current page marked for screen readers, text that looks like markup stays text). Components are queried the way a person or screen reader finds them (by role and name), not by CSS class, so tests survive restyling.
- **Playwright in real Chrome** (`e2e/`) at four sizes (phone 390, small phone 360, tablet 820, desktop 1280): nothing overflows sideways, bottom tabs on phones and a side menu on tablets, 44 px tap targets, keyboard skip link, tapping the menu navigates, **axe accessibility scan (WCAG 2.2 AA) on every page**, and **no request goes to any other site**. It uses the installed Chrome (`channel: 'chrome'`), so nothing big is downloaded locally. No retries on purpose: a test that needs one is flaky and gets fixed.
- **A fake API in browser tests** (`e2e/fixtures.ts`), so they never depend on the backend being up. Tests that talk to the real backend (login and later) are separate.
- **Lint as a security test:** `react/no-danger` (no raw HTML from data), `no-eval`, `no-implied-eval` and `no-new-func` are errors. Proven by a deliberate bad file that made lint fail.
- **`npm run check`** runs lint, typecheck, API-types check, unit tests and build in one command.
- **Node 24 LTS** (via nvm, pinned by `frontend/.nvmrc` and `engines`). The latest test tools need Node 22.12+ and Node 20 reached end of life on 30 April 2026. nvm installs Node side by side, so the machine's default and other projects were not touched. This also let us use react-router 8.

### Forms and the sign-in screen (`frontend/src/features/auth/`)
- **react-hook-form + zod** (+ `@hookform/resolvers`) for every form from here on. The form library avoids re-rendering on each keystroke and gives accessible error wiring; zod states the rules once, in code, and gives the types. The browser checks are for friendliness only; **the backend remains the judge** (same limits, one generic answer).
- **No password-length rule on the sign-in form.** Showing "at least 8 characters" to someone who is only guessing would teach them our rules. (Tested: a one-character password is sent, and the server decides.)
- **One message for every failure.** The backend returns the same 401 for a wrong password, an unknown phone, a locked account and a disabled one, on purpose. The screen therefore cannot say "you are locked out"; it shows that message plus a fixed help line ("ask the owner to reset it; locked accounts open again after 15 minutes"), which reveals nothing about any account. Checked in a real browser against the real backend.
- **After a failed attempt** the phone stays, the password is cleared and focused, and the button is locked while a request is in flight (no double sends). A 429 shows a countdown on the button using the server's `Retry-After`.
- **Phone-friendly inputs:** `type="tel"` with the numeric keypad, `autocomplete="username"` and `"current-password"` (password managers work), 44 px fields, and **16 px text on every screen size**, because iOS zooms the page into any field with smaller text. A show/hide button with `aria-pressed`.
- **403 on sign-in is explained** ("not available from this address") because it means the page was opened from an address the server does not trust, a likely developer mistake rather than an attack.

### Browser tests against the real backend (`frontend/e2e-real/`, `backend/scripts/test_account.py`)
`npm run e2e:real` starts the real backend and the app, creates throwaway businesses and owners through a small backend script, drives a real Chrome, and deletes everything afterwards, failing the run if any row is left. The script **refuses to run unless the database is local and the environment is not production**. Passwords are random, live only in memory, and never enter the repository. The test server uses a higher login rate limit (200 a minute) because two browser sizes make many deliberate wrong guesses from one address; the default limit is covered by the backend's own tests (and showed up for real, see problems-and-fixes 37).

### Who is signed in: session, guards, and the sign-out rules (`frontend/src/features/auth/`)
- **TanStack Query holds the session** (`['session']`), as it will hold all server data. Reasons: it handles loading, errors, retries and "come back to the app, check again" for us, and it gives one place (`queryClient.removeQueries()`) to wipe every cached answer. **Answers live in memory only**: no persistence plugin, nothing in localStorage or sessionStorage, so a person's customers cannot outlive their session or leak to the next person on a shared phone.
- **`GET /auth/me` answering 401 is a normal answer** ("nobody is signed in"), turned into `null` rather than an error. Only a real problem (no connection, server trouble) shows "can't reach the server, try again".
- **Nothing private is drawn until the server has said who is signed in** (`RequireAuth` shows "Checking your sign-in…"). No flash of private content, and the page the visitor wanted is remembered so signing in returns them there.
- **Role guards are tidiness, not security.** `RequireRole` sends a technician who opens an office address to their day, but the server is the real guard: it answers 403 to a technician's request for customers, payouts, services or the audit log, even when made by hand. That is tested in a real browser against the real backend.
- **One owner of the redirect.** The session code records *why* nobody is signed in (`visitor`, `expired`, `signedOut`) and the route guard does the only redirect, passing the reason on. My first version had both redirecting and, in a real browser, lost the "session ended" notice to a race (problems-and-fixes 39).
- **Three ways a session ends, all handled the same way** (cache wiped, back to sign-in): the person presses Sign out; any request is answered 401; the app comes back to the front and `me` finds nobody. The `me` re-check uses `refetchOnWindowFocus: 'always'`, so a revoked session (password changed elsewhere, owner deactivated the user) is noticed on return even if the last check was recent. It costs one small request.
- **Sign out tells the server first** (`POST /auth/logout` deletes the session row, so a copied cookie dies at once; proven by replaying a copied cookie after logout). If the server cannot be told, the person **stays signed in and is told**: pretending to sign out while the server session lives would be worse. A deliberate sign-out forgets which page they were on; an expiry remembers it.
- **Return-to-page is checked (`safeRedirect`).** Only pages inside the app are accepted. A full address, `//evil.example`, a backslash trick, control characters, `javascript:` and the sign-in page itself are all ignored. Two independent defences (a text check and a "does this leave our site" check) guard `//`; tests remove both to prove the tests notice.
- **Retry policy (`lib/queryClient.ts`):** only no-connection and server trouble are retried, twice. A 4xx will not change by asking again, and changes (mutations) are never retried because they could be done twice.
- **Role-based home:** technicians land on `/today`, owner and staff on Home. **Change password** asks for the current password, applies the server's rules (at least 10 characters; the server also refuses common passwords and ones containing the phone number) and signs out the person's other devices. A wrong current password counts toward the same lockout as sign-in, so the form says only what the server says.

### Continuous integration (`.github/workflows/ci.yml`, `docs/ci.md`)
- **GitHub Actions, five parallel jobs** (backend, frontend, browser with a fake server, browser with the real backend, secret scan), on every push and pull request. GitHub Actions because the code is already on GitHub, it needs nothing to install or host, and the free allowance is enough for a project this size (check the current limits on your plan: browser jobs use the most minutes).
- **CI tests, it does not deploy (no CD yet).** There is no host to deploy to; automating a release to a place that does not exist would be premature. The first releases will be manual.
- **Read-only and secret-free.** The workflow can only read the repo and uses no GitHub secrets: the database is a throwaway container whose passwords are throwaway values that protect nothing.
- **Actions pinned to exact commits, verified against GitHub, refreshed by Dependabot.** A movable tag can be re-pointed at malicious code; a commit hash cannot. This is the standard defence against a compromised action.
- **Exact Python versions (`backend/constraints.txt`).** The requirements files only said "at least" (`>=`), so CI and the Docker image would have installed the newest of everything on the day, which may differ from the versions the tests ran against. A constraints file pins all 75 packages to the tested versions; the image and CI install with `-c constraints.txt`. (The frontend already had this through `package-lock.json` and `npm ci`.)
- **Rehearsed before the first push:** from a fresh clone with no `.env`, against a brand-new empty Postgres container, the same commands passed. That finds "works on my machine" problems (a forgotten file, a hidden local setting) before GitHub does.
- **The whole git history is scanned for secrets** (the commit hook only looks at what is being committed), using the same gitleaks version, installed with its checksum verified.

### Making a job (`frontend/src/features/jobs/`) and the technician list (`backend/app/technicians.py`)
- **A new backend endpoint, `GET /technicians`, was needed.** Staff create and schedule jobs, but the only team list (`GET /users`) is owner-only because it carries phone numbers and each technician's pay. A names-only list (id and name, nothing else) for owner and staff fixes that without widening what staff can see. The filter by business is the only thing keeping other businesses' technicians out (the `users` table has no row-level security), so a test removes it to prove it matters. 745 backend tests, 336 real-server checks, bandit and pip-audit clean; 7 planted bugs caught.
- **The new-job form follows the server's rules exactly.** A job is scheduled only with BOTH a technician and a date; with one or none it is saved as a quote. The form says which will happen, in a sentence, and the button changes ("Schedule job" or "Save as quote"). The price, warranty and technician's pay are copied into the job when it is made (the page says so); the form never shows technician pay.
- **The date comes from the business's clock, not the phone's.** The limits (today to 366 days ahead) use the business's own "today" from the server (the overview's `today`, in its time zone). The Today and Tomorrow buttons use it too. A unit test sets the phone's clock to a different day than the business's, so anything using the phone's date is caught on any day it runs. The native date picker is used, with `min` and `max` set.
- **Choosing a customer is search-then-tap** (name, area or part of a phone; waits for 2 characters and a pause; erased customers are never offered; a way to add a new one). Opened from a customer's page, the customer is already chosen; opened from the calculator, the services and areas come along. **Navigation state is only a hint**: the hand-over is read strictly (exact shape, numbers, at most 20 lines) and anything else is ignored, so the form simply starts empty.
- **The calculator was split into reusable pieces** (`useQuoteLines`, `useLivePrice`, `LineEditor`, `PriceCard`) shared by the calculator and the new-job form, so the service editor and the live server price behave identically in both. "Make a job from this quote" appears only when there is a current price.
- **A read-only job page** (`/jobs/:id`) so creating a job does not end in a dead end: when, status, customer (call link), technician, whether the customer confirmed, notes, each line with its price and warranty, the total, and (owner only) the technician's pay. Rescheduling, cancelling and the full jobs list come next.
- **Server reasons land in the right place:** a date problem under the date, a missing or erased customer on the customer card (an early version showed no message at all there, found by a test), a missing technician under the technician, a switched-off service as a message at the top, and a fixed sentence for any server error.
- **A darker hover for primary buttons** (`--primary-hover`): the old paler hover dropped the white-on-green contrast below 4.5:1 for anyone using a mouse (problems-and-fixes 45).


### Managing jobs: the list and what you can do to a job (`frontend/src/features/jobs/`)
- **The list is six views, each just a combination of the server's own filters** (no new backend): Today, Tomorrow, Overdue (scheduled for an earlier day, not finished), To confirm (tomorrow's visits the customer has not confirmed: the same rule as the Home number), Quotes, and Pick a day (every job that day, any state). Each Home number now opens the list it counts. The choice lives in the address (`?view=&date=&tech=`), so a reload or a shared link shows the same list; anything unexpected in the address falls back to Today.
- **"Today" and "tomorrow" are the business's, from the server,** never the phone's clock. Until it arrives the page says it is loading rather than guessing.
- **50 at a time with "Show more"** (the server's page size); a short page is the end. The last list stays on screen, marked "Updating…" in words, while another loads; an empty old list is treated as loading so it is never read as "nothing here".
- **The whole card opens the job; the call link sits above it** (call only for scheduled visits), the same pattern as the customer list.
- **One edit screen for scheduling a quote and changing a job.** It sends only what changed. A technician or a date can be changed but never cleared (the server refuses), so the screen does not offer it; notes can be cleared (sent as `null`). A sentence under the fields says what the choice will do, including that moving the date clears the customer's confirmation and prepares a new reminder, and that a new technician's current pay rate applies.
- **Confirm / un-confirm are one button that flips,** with the line "This sends nothing to the customer." **Cancel asks first** ("This cannot be undone. Its WhatsApp reminders will be skipped.") and is final; finished and cancelled jobs show no actions and no edit form.
- **After any change:** the job is replaced in the cache at once; the jobs lists, Home and that customer's visits are marked out of date (a test checks nothing else is).
- **A lock that closes the instant it is taken** (`useOneAtATime`) stops a fast double tap sending twice. "Disable while saving" alone is not enough: it only works after the screen redraws. Used for cancel, confirm, the edit form and (retrofitted) the new-job form.


### The technician's day (`frontend/src/features/today/`)
- **No backend change.** `GET /my/jobs` already returns only the signed-in technician's own visits for the business's today, with the customer's name, phone, address and area, the work and the office's notes, and **no prices and no pay**. The page asks for exactly that and trusts nothing else.
- **Everything needed at the door is on the card:** the customer, the full address, a big call button, what to do (service and area), and the office's notes. A button on each card opens the visit itself, where the technician adds photos and finishes it (see "Finishing a visit and photos" below).
- **Visits to do first, finished ones after** (stable order), with a summary in words ("2 visits to do, 1 done." or "All done: 3 visits finished."). Colour never carries the meaning alone: the badge says "To do" or "Done".
- **The date shown comes from the visits themselves,** because they are all for the server's "today". A technician cannot call the office overview (it refuses them), so the page never needs the phone's clock; a day with no visits shows no date, only "No visits for you today."
- **No maps link yet.** A link to a map needs a web address, and the project forbids web addresses in app code unless one is deliberately allowed; this is noted as an idea for the polish step rather than slipping it in.
- **Refresh button, and the last list is kept** with a plain warning if a refresh fails (a technician in a basement may lose signal). The list is also re-checked when the app is brought back to the front.
- **A layout rule learned here:** lists use `grid-cols-1` and text beside an icon uses `min-w-0`, so one very long word wraps instead of widening the page (problems-and-fixes 47).


### Finishing a visit and photos (`frontend/src/features/today/`)
- **Tapping a visit opens it** (`/today/:id`): the same facts as the card, then Photos, then Finish. No backend change: the endpoints (`/my/jobs/:id`, `/complete`, `/photos`) already existed.
- **The phone makes a photo smaller before sending it** (`shrinkPhoto.ts`): at most 2000 pixels on the longest side, as a JPEG, turned upright. A phone photo can be 5 to 15 MB, the server refuses over 8 MB, and sending that over a mobile connection is slow and uses the technician's data. **The server still checks and re-saves every photo itself** (it is the real gatekeeper; it also strips the location and other hidden data); the phone's shrinking is a courtesy, and if anything about it fails the original is sent unchanged. Proven on the real backend with a photo over 8 MB that the server would have refused as it was.
- **Uploads get longer than ordinary requests** (60 seconds instead of 20) through a second copy of the one API client, because a phone connection can be slow. It is still the single place that talks to the server.
- **Photos go up one at a time,** each shown as "Adding a photo…" in words, then appearing in the list; one that fails stays as a line with the reason and "Try this photo again" / "Forget this photo", and the others are not lost. At most 12 a visit (the server's limit); extra ones are left out with a sentence saying how many.
- **The screen checks the file's type and says why** ("Only JPEG, PNG or WebP photos can be added.") to save a wait, and the server checks again: a file that only *claims* to be a photo is refused by the server and the reason shown.
- **Pictures are shown from the app's own address by number** (`/api/photos/7`), which needs the sign-in cookie, so there is no public link and nothing is cached by the server (`no-store`).
- **Finishing asks twice.** A note (optional, trimmed, at most 2000 characters, the same check as the office forms), then "Mark this visit as done? This tells the office it is finished and starts the customer's warranty. It cannot be undone." There is no "undo" on the server, so the screen is honest about it. A quick double tap sends one request (the same lock as step 13). If the server says it was already finished (the office did it), the screen catches up instead of staying stuck.
- **After finishing:** the visit shows as Done with the note; the day's list is marked out of date; photos can still be added.
- **A small shared check for notes** (`lib/text.ts`) replaced two copies of the same rule in the job forms.


### Office photos and the service report (`frontend/src/features/photos/`, `features/jobs/`)
- **One photo area for both sides** (`features/photos/PhotoSection.tsx`). Each side hands it a small "source": where its photos are listed and uploaded, whether the person may delete one, whether adding is allowed, and one sentence on who can see them. The technician's source has no delete; the office's has it. The shrinking, one-at-a-time sending, limits and error lines are written once.
- **On the job page, photos appear for every job that has had a visit** (not for a quote). A scheduled or finished job takes new photos; a cancelled job keeps the ones it has and says "New photos cannot be added to this job." Each photo shows who added it, and tapping it opens the full-size picture in a new tab (safe link settings; the picture needs the sign-in cookie).
- **Deleting a photo is for good, so it asks first** ("Delete photo 2 for good? This cannot be undone.") and a quick double tap sends one request. If someone else already deleted it, the list quietly catches up instead of showing an error.
- **The service report is the server's page, opened in a new tab** (`GET /jobs/:id/report`). The server writes it (no prices, no technician name, no pay; the technician's note as text), so the app does not rebuild it: a link on the job page, offered only for a finished job, with a sentence on what it contains and a note on printing or saving as a PDF from the browser. The page has no scripts (the server forbids them), so the print button is the browser's.
- **The note on the report is the technician's note, as written.** There is no way yet for the office to edit it before printing; the screens warn both sides instead (problems-and-fixes 49).


### Bills (`frontend/src/features/bills/`, plus a small backend addition)
- **A bill is made from a finished job, and opens as its own page under the Money tab** (`/money/bills/:id`), so the Money tab stays lit. A job has at most one bill; "Make the bill" is one press (a quick double tap sends one request) and says plainly that it takes the next bill number and cannot be removed.
- **One small backend addition: `GET /invoices?job_id=`.** The job page needs "this job's bill, or none". A filter on the existing list was smaller and safer than changing the job's shape everywhere (it returns an empty list, not an error, when there is none). Tests, a live check and two planted bugs cover it.
- **Recording a payment asks twice.** First how the customer paid (cash, UPI, another way: three big buttons), then a question naming the amount and the way. The server lets only the owner take a payment back, so staff are told "Only the owner can undo it" before they record one; the owner is told "You can undo it later." Taking a payment back (owner only) asks too, and says it is kept in the record of changes.
- **After a payment (or its undo):** the bill on screen is replaced at once, and the job's bill card, the lists of bills and Home's money numbers are marked out of date. If the server says "already paid" (someone else did it), the screen catches up instead of staying stuck.
- **Dates on the bill are shown in the viewer's own time zone** (as a date only). The business time zone is a server setting the API does not send, and nothing is decided from these dates (what counts as "today" always comes from the server). Near midnight, a device in a different time zone from the business could show the neighbouring day; the printed bill, which the server writes, always uses the business's own day.
- **The printable bill is the server's page,** opened in a new tab (like the service report): your details, the customer, the work, the total, paid or unpaid, the warranty, your terms; never the technician or their pay. It has no scripts, so the print button is the browser's.
- **The bill never shows or calculates a price of its own:** every amount is the exact text the server sent, formatted with Indian digit grouping.
- **No way yet to void a bill or edit one.** The server has neither; a wrong bill is an owner's conversation for now, and the "cannot be removed" sentence says so before the press.


### The Money page (`frontend/src/features/bills/MoneyPage.tsx`, plus a small backend addition)
- **Three views, kept in the address** (`/money`, `?view=bill`, `?view=paid`; anything unexpected falls back to the default): **To collect** (unpaid bills), **To bill** (finished jobs with no bill) and **Paid**. The chips show the counts from Home's own numbers, and the header says what is still owed in total (the server's exact figure, written the Indian way).
- **To bill has a "Make the bill" button on each job,** so a day's work can be billed without opening each job; the card itself opens the job (the button sits above the card's link). It is the same piece of code as the job page's button (`useMakeBill`): one press makes one bill, it opens the new bill, and "already has a bill" catches up.
- **One small backend addition: `GET /jobs?invoiced=`** (true = has a bill, false = none yet). With `status=completed&invoiced=false` it lists the finished jobs still to be billed, by the same rule Home counts, and a test makes sure the list and the count cannot disagree.
- **Search by bill number or customer** (To collect and Paid), after a short pause, trimmed, not case sensitive, with `%` and quotes treated as plain characters (the server does the matching). There is nothing to search in To bill, so the box is not shown there.
- **50 at a time with "Show more"**, like the other lists. The last list stays on screen, marked "Updating…", while another loads; an empty old list counts as loading so it is never read as "nothing here".
- **After a bill is made or paid:** the lists of bills, the list of jobs to bill and Home's numbers are marked out of date, so the page, the job and Home agree.
- **Home's "finished jobs without a bill" line now opens the To bill view;** the "unpaid bills" line opens To collect.


### Technician pay (`frontend/src/features/payouts/`, owner only; no backend change)
- **Where it lives:** `/money/payouts` (reached from a "Technician pay" button on Money, owner only, and from Home's "owed to technicians" line). Staff and technicians are steered away, and the server refuses their calls anyway (403).
- **Who is owed:** one card per technician with what is owed, how many finished jobs, a warning when jobs have no pay set (₹0.00, usually a pay rate never entered), and what has been paid so far; a switched-off technician is marked. Only a technician who is owed something opens (to pay them). Below: the receipts, newest first, 50 at a time.
- **Paying:** the technician's unpaid finished jobs, oldest first, **all ticked by default**; untick any, or Tick all / Tick none. The screen adds the ticked amounts exactly (whole paise, never floating point) and sends that total with the payment; **the server adds the same jobs itself and refuses if the totals differ**, so a screen that is out of date can never pay a wrong amount. Paying asks first ("Pay Imran Khan ₹325.50 for 2 jobs? This makes a numbered receipt. If it was a mistake, you can void the receipt.") and a quick double tap sends one request. It is all or nothing on the server: if any named job is not payable, nothing changes, and the screen shows the reason, closes the question and looks again.
- **Fixing a job's pay on the spot:** a "Change pay" button per job (the amount is checked on the screen and by the server). A job with no pay set is flagged, and a warning appears if one is still ticked.
- **The receipt:** the number (PAY-00001…), who was paid, the total, who paid and when, and each job with its frozen amount; a link to the server's printable receipt (new tab); and **Void this receipt**, which asks first, keeps the receipt in the list marked VOID, makes its jobs owed again, and cannot be done twice. A later change of a job's pay never rewrites a receipt.
- **After paying or voiding:** the lists of who is owed and receipts, the jobs, and Home's numbers are marked out of date.
- **The screen is never the source of the money:** every figure is the exact text the server sent, formatted with Indian digit grouping; the only sum the screen makes is the safety check above.


### WhatsApp reminders (`frontend/src/features/reminders/`; no backend change)
- **Nothing is sent by the app.** Each reminder card has "Open in WhatsApp", which opens WhatsApp (in a new tab) with the customer's number and the message already typed; a person presses Send there, comes back and taps "I sent it". This was the decision from the start (free click-to-send links, no paid WhatsApp business service).
- **Where:** `/more/reminders`, under the More tab (which stays lit); Home's "reminders to send" line and the More page lead there. Owner and staff only (the server refuses a technician).
- **Four views, kept in the address:** To send (due now), Coming up, Sent and Skipped. The chip shows the count of what is due, from Home's own number.
- **Each card:** the kind (visit confirmation, warranty ending, check-in after the visit, payment reminder), the customer (a link), when the visit is and when the message is due, the message exactly as it will read ("You can change it in WhatsApp before you send"), and the buttons. After WhatsApp has been opened, "I sent it" becomes the main button.
- **Mis-taps are cheap:** "I sent it" and "Skip" show a note ("Marked as sent: Mehul Shah.") with an **Undo**; a Sent or Skipped card has "Not sent after all" / "Put it back to send". If someone else handled it first, the reason is shown at the top of the page and the list catches up.
- **A customer who said STOP** is shown with a warning and only "Skip this one" (the server also creates no reminders for them). **A number WhatsApp cannot use** is shown with the server's reason, no link, and "Fix the number" (to the customer's edit page).
- **The WhatsApp link is checked before it is used** (`lib/whatsapp.ts`): only a real `https` link to the WhatsApp host with a 8 to 15 digit number and a single `text` parameter becomes a link; anything else never does.
- **STOP buttons on the reminder, and the reminder wording, come next (step 21).**

### The price list and the quote calculator (`frontend/src/features/prices/`, `features/quote/`)
- **The browser never works out a price.** The server is the single source of price maths (exact decimals, each line rounded to whole paise half-up, the total is the sum of the rounded lines, so it always adds up on the bill). The screen only checks that what is typed is a valid amount, asks the server, and shows its answer. A unit test feeds back a total that deliberately does not equal the sum of its lines and checks the screen shows the server's number; a mutation test proves that a screen that adds the lines up itself would be caught. **Proven on the real backend:** half a paisa rounds up (0.01 sq ft at ₹2.50 is ₹0.03), 850.5 sq ft is ₹2,126.25, and two lines of ₹0.03 total ₹0.06.
- **Amounts are text and whole hundredths, never floating point (`lib/decimal.ts`).** "2.50" becomes 250 hundredths for checking and is sent as exact text ("2.50"); a third decimal, a comma ("2,50"), a sign, an exponent or a ₹ sign is refused with a plain message. The limits match the server and its database (rate 0 to 1,000 with 2 decimals; area more than 0 and at most 50,000; warranty 0 to 120 months).
- **The calculator updates by itself.** Choose a service, type the area, and after a 400 ms pause the price appears: simplest during a phone call. Stale requests are cancelled; nothing is asked until every line is complete and valid; one request for five keystrokes. While the next price is worked out, the old one stays **fully readable** and says "Updating…" (see problems-and-fixes 44: dimming it failed the contrast rules).
- **Technician pay is the owner's.** The owner may pick a technician to see their pay and what the business keeps. The team list is requested only for the owner; staff are never offered the choice, never ask for it, and the screen would not show pay even if it arrived. The server refuses a staff request for it (403). Pay is shown only while a technician is actually chosen, so clearing the choice removes it at once.
- **Native drop-downs (`components/Select.tsx`)** instead of a custom list: on a phone they open the phone's own picker, which is easier to use. 44 px tall, 16 px text like every field. (A browser quirk: on macOS an arrow key on a focused drop-down opens it instead of changing it, so keyboard tests choose the option directly.)
- **Price list:** A to Z, with the price per square foot, what it treats and the warranty; staff see it read-only ("Only the owner can change prices"); the owner adds and edits. **Editing sends only what changed** and compares a rate as an amount ("2.5" and "2.50" are the same price). As soon as the new price is valid and different, the form explains: "It applies to quotes made from now on. Quotes and jobs that already exist keep the price they were made with." **Proven on the real backend:** a job made at ₹2.50 kept ₹2.50 and its ₹1,000.00 total after the rate became ₹3.00, and the change is in the audit log with the old and new price.
- **Services are switched off, not deleted** (the server keeps old jobs readable): an unticked "Sold now" hides it from the list and from new quotes; "Show services that are switched off" brings it back into view. The edit page finds switched-off services too.
- **A duplicate name shows under the name field** ("You already have a service with that name"), and the server's other reasons appear under their own fields.

### A customer's own page and editing (`frontend/src/features/customers/`)
- **One form for adding and editing (`CustomerForm`).** The same fields, rules, kind messages, server-reason mapping and duplicate-phone check, so the two screens can never drift apart. Editing adds "Save changes stays off until something changed" and leaves out the WhatsApp box (it has its own button).
- **An edit sends only what changed (`buildPatch`).** It compares what was typed with what is saved, ignoring stray spaces (the server trims too), and sends only the differences; an emptied optional field is sent as `null`, which clears it. Why: fewer fields means fewer chances to overwrite a colleague's change made while the form was open. **Proven on the real backend:** a colleague changed the address while this form was open, this person saved only the area, and the colleague's address survived.
- **Duplicate-phone warning on edit too,** but only if the phone number was changed, and a customer is never told they duplicate themselves.
- **The page loads in independent pieces.** The customer comes first; Warranties and Visits each load, fail and retry on their own, so a history problem never hides the details. History is read-only here (visits come from `GET /jobs?customer_id=`, warranties from `GET /warranties?customer_id=`); the full job and bill screens come in later steps. Visits show newest first with undated quotes on top; warranties show Active, Ending soon or Ended with the end date and the days left in plain words.
- **WhatsApp on/off is a button with a sentence, not a toggle.** It says what the state is and what pressing does ("Reminders already waiting for them will be skipped"), and afterwards confirms what happened. The server does the skipping; a real test proves a waiting reminder becomes "skipped".
- **Customer numbers in the address are checked before anything is asked of the server.** Only a plain positive whole number is accepted; `abc`, `0`, `1e5`, `007` and absurdly long numbers show "not found" without a request. A customer that does not exist and one that belongs to another business look exactly the same, because the server says 404 for both.
- **Erased customers are shown honestly.** After a privacy erasure the server keeps the jobs and bills but replaces the name ("Erased customer #7") and empties the phone. The screens recognise exactly that combination, say so, and do not offer Edit, the form or the WhatsApp button (they could not work).
- **A whole card is the tap area for a customer in the list,** with the call link raised above it so a tap on the number still calls. A browser test checks which element is under the number.
- **Shared formatting moved to `lib/format.ts`** (rupees in Indian grouping from exact text, dates written briefly or in full without time-zone shifts, "385 days left" / "ended 30 days ago").

### Customers: list, search, add (`frontend/src/features/customers/`)
- **Search is typed, debounced and cancellable.** The box waits 300 ms after the last keystroke before asking (five keystrokes, one request), the request carries a cancel signal so a slow old answer cannot overwrite a newer one, and the last results stay on screen (dimmed) while a new search loads, so the list does not flash. The search text is also kept in the address (`?q=`) so a refresh keeps it. The server does the matching (name, area, or part of a phone, case-insensitive, `%` and `_` treated as plain characters); the screen sends the text as typed.
- **Paging with "Show more", not endless scroll.** The server returns 50 at a time (`useInfiniteQuery`). A full page means there may be more; a short page is the end. Chosen over infinite scroll because it is predictable on a phone, works with keyboards and screen readers, and cannot silently load hundreds of customers. If loading more fails, the list stays and a message appears.
- **Each customer shows only what the office needs at a glance:** name, a **call link** (`tel:`), the place, and a "No WhatsApp" mark. **Private notes are never shown in the list** (tested). The call link is built only from plain digits (optionally `+`), so odd data can never become a `javascript:` or other kind of link.
- **The add form mirrors the server's rules** (name 1 to 100 characters; phone 5 to 15 digits with an optional +, spaces and dashes cleaned; area 100; address 500; notes 2000; no control characters), so mistakes are caught before sending, with friendly words. **The server remains the judge:** its field-level reasons are shown under the right field, and anything else as a message at the top; unexpected failures show a fixed sentence. Nothing typed is lost on an error.
- **Duplicate-phone warning.** Before creating, the form asks the server whether this exact number is already in the book. If so it names the existing customer and asks "Is this a different person?", with "Add anyway" or "Change the number". It matters for a diary replacement: two entries for one household would split their jobs and warranties. It compares the whole number, not part of it. Proven for real: a second test run in the same business hit the warning by itself.
- **Text-area and field sizes follow the phone rules** (44 px tall, 16 px text everywhere, from the shadcn `textarea` that was reviewed before use).
- **After saving, the list refreshes** (the cached list is marked out of date) and shows a one-time "Added …" notice, cleared from the history so a refresh does not repeat it.

### The Home overview (`frontend/src/features/overview/`)
- **One call, `GET /overview`**, already shaped for this screen (counts for today, tomorrow, overdue, unconfirmed, unbilled, unpaid, reminders, warranties, and for the owner only what is owed to technicians). No stitching of many calls, and nothing is calculated in the browser that the server could get wrong.
- **Each number is one tappable line** whose spoken name is the number and its words, then a hint ("2 overdue jobs. Still scheduled for an earlier day"). Urgent things come first (overdue, unconfirmed, unbilled, unpaid, reminders, warranties) and a line appears only if there is something to do; when there is nothing, a calm "Nothing needs chasing right now." Tones (red, amber, blue) carry meaning but never alone: every line also says what it is in words.
- **Money is formatted from the exact text the server sends, never through a floating-point number** (`format.ts`): Indian grouping (₹1,23,456.50), every digit kept, a dash (never a made-up zero) for anything that is not a number. A test uses 9007199254740993, which a float cannot hold exactly, to prove it.
- **The "owed to technicians" block is drawn only when the server sent it.** Staff get `null` from the server, and the screen draws nothing: the privacy rule is the server's, the screen just doesn't invent a value.
- **States:** a skeleton with an announced "Loading today's overview…"; an error with the fixed friendly sentence and Try again; and if a refresh fails the **old numbers stay** with a note "Could not refresh. These are the last numbers we have." A Refresh button re-asks; coming back to the app re-checks automatically (TanStack Query).
- **Links go to the existing sections** (Jobs, Money, More) for now; later steps point them at the exact filtered screens.

### Code rules as tests (`frontend/src/test/codeRules.test.ts`)
Like the backend's rule tests: decisions that must not be broken by accident are enforced by a test that reads the source. It fails if app code: uses **localStorage, sessionStorage, IndexedDB or document.cookie** (nothing sensitive in browser storage); calls the network **anywhere except the one API client**; contains a **web address** (only relative paths; the app talks to its own site); uses raw HTML, `eval` or `new Function`; writes to the **console** (it can leak customer details); and, in tests, a **hook that returns a value** (which Vitest runs as a cleanup, problems-and-fixes 37 and 41). A first check makes sure the rule is really looking at files, so it cannot pass by checking nothing. Each rule was proven by planting a violation.

### Request limits and rate limits (`app/limits.py`)
Plain middleware, no extra package. **Size:** a declared length over the limit is refused with 413 immediately; chunked bodies are counted as they arrive and stopped at the limit. FastAPI turns exceptions inside body reading into a 400, so the guard records that the limit was exceeded and answers 413 itself (problems-and-fixes entry 28). **Rate:** a sliding one-minute window per address, in memory; much lower for login. Chosen because it needs nothing new to run and fails safe; the cost is that it is per process, so several servers would need a shared store (Redis) or the proxy's own limit. Proxy headers are trusted only by explicit setting, otherwise anyone could fake an address and dodge the limit.

### Photos (`app/images.py`, `app/storage.py`, `app/photos.py`)
Every upload is decoded and **re-saved as a fresh JPEG**. This is stronger than checking the file name or type: it removes location data and anything appended to the file, and a file that is not really an image fails to decode. Pillow is configured to refuse huge images before decoding (decompression bombs). Files live under random names in a private folder (never a customer-supplied name), written exclusively with owner-only permissions, and are served only through the API after the same business and assignment checks as the job. Alternative: object storage with signed links; deferred because one small business needs neither.

### Passwords: change, reset, and a rescue command (`app/passwords.py`, `app/reset_password.py`)
Changing a password ends all other sessions (a stolen session should not survive it). The current password is checked in its own committed transaction so a wrong guess still counts toward lockout. The owner can reset staff and technician passwords but not another owner's; a locked-out owner needs an administrator running the CLI (no email or SMS exists yet, and an unverified "forgot password" is a classic account-takeover door).

### Customer erase keeps the accounts (`app/privacy.py`)
Erase means **anonymise, not delete**: invoices and payments must remain for the business's records, so the person's details are blanked rather than the rows removed. Money rows reference the anonymised customer. The audit log records only counts.

### Backup that proves itself (`scripts/backup_and_verify.py`)
pg_dump, then restore into a scratch database, then compare every table's row count and an md5 fingerprint, and compare the migration version. I proved the fingerprint can detect a one-letter change. Backups are mode 600 and git-ignored.

### Generic login errors, dummy hash, lockout
- **Why:** an attacker must not learn which phone numbers have accounts. We return one message and do equal work for unknown users. After 5 failures the account locks for 15 minutes.
- **Gotcha we hit and fixed:** the failure counter must be committed **before** the 401 is raised. Raising inside the transaction rolls the counter back and gives unlimited guesses.

### pytest + FastAPI TestClient
- **Why:** fast tests that hit the real database as the real limited role, so they prove the actual security behaviour. 32 tests pass.
- **How we avoid hollow tests:** we deliberately broke two security rules (skipping the token-version check, skipping tenant scoping) and confirmed the right tests failed.

### Docker Compose for the local database
- **Why:** a throwaway Postgres that matches production, with no changes to the Mac's own PostgreSQL. It listens only on `127.0.0.1:5436`. Passwords come from the git-ignored `backend/.env`.
- **Gotcha:** ports 5432 and 5434 were already in use on this machine, which is why 5436 was chosen.

### gitleaks as a pre-commit hook
- **Why:** blocks any commit that contains a key or password. It passed on the first commit.
- **Rule reminders:** `.env` is git-ignored, and only `.env.example` with placeholders is committed. No real customer data, ever.

### React + TypeScript, as a PWA 🔜
- **Why:** it's your strongest skill and is what the job market asks for. A PWA means technicians "install" it from the browser, with no app-store work, and the owner uses the same app on a laptop.
- **Out of scope for v1:** native apps and offline mode.

### WhatsApp click-to-send links 🔜
- **Why:** free, and a person taps send, so there's no template approval or per-message cost. Meta's official API (about ₹0.115 per utility message in India before GST, plus provider markup, as of the Dec 2026 brief, so re-check) can replace it later when volume justifies it.
- **Cost:** reminders aren't fully automatic. A person must tap.

### Not chosen yet 🔜
PDF generator, file storage for photos, hosting provider, background-job tool. We decide these when the feature that needs them is next, so we pick with real requirements.

---

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-17 | Stack: React + TS, FastAPI, PostgreSQL, Alembic | Matches job market and the AI plan |
| 2026-12-17 | Drop recurring `contracts` for v1; model one-time jobs with warranty | Friend's real workflow |
| 2026-12-17 | Tenant safety at the database level (RLS + composite keys) | A forgotten `WHERE` must not leak data |
| 2026-12-17 | Docker for the test database, port 5436 | Keep the Mac's own Postgres untouched |
| 2026-12-17 | Phone number as the login id, globally unique | Login must find the business from it |
| 2026-12-17 | First version: signed JWT in a cookie, re-checked in the DB each request | Quick to build, but logout couldn't cancel a copied cookie |
| 2026-12-20 | Replies are **not handled automatically**: two manual buttons record "customer confirmed" and "customer said STOP". They send nothing | The free option cannot receive replies. A person reads each reply and stays in control. The paid API could later set these from a webhook |
| 2026-12-20 | Confirming skips the job's pending reminder; moving the visit clears the confirmation and asks again | No need to ask someone who said yes; a new date was never confirmed |
| 2026-12-20 | STOP is one tap on the reminder and covers every job and reminder of that customer | Make honouring a STOP as easy as possible |
| 2026-12-18 | WhatsApp reminders are **free click-to-send links** (`wa.me`), not the paid API | Free, no approvals, a person checks every message. The paid API can come later without a redesign |
| 2026-12-18 | Reminders are created by the action that causes them, in the same transaction, with **no scheduler** | Nothing to run or monitor; a reminder cannot exist for a change that didn't save. It shows once its due date arrives |
| 2026-12-18 | A unique index: one reminder of each kind per job; rescheduling updates it | Nothing is created or sent twice |
| 2026-12-18 | Rescheduling after a reminder was sent makes it pending again | The customer must hear the new date |
| 2026-12-18 | Customers can opt out (`whatsapp_opt_out`); it skips pending reminders and prevents new ones | Respect STOP; a real business must |
| 2026-12-18 | Reminder wording is owner-editable with a fixed set of blanks, filled in one pass, never evaluated | Gujarati/Hindi wording by the owner, with no way to run code or break the link |
| 2026-12-18 | Defaults chosen by Claude pending the customer's input: day-before confirmation, warranty reminder 30 days before, English wording | Easy to change in the app; revisit with the customer |
| 2026-12-18 | Technician pay is a fixed amount per job, different for each technician (customer confirmed) | Already built as `users.job_cut`, copied onto each job |
| 2026-12-18 | GST deferred: the customer is not registered yet but will be | Avoids building tax lines now; the bill and invoice can be extended later |
| 2026-12-18 | Payout receipts with permanent history; a mistaken payout is **voided**, not deleted or edited | Real bookkeeping: nothing silently disappears. Replaces the earlier undo-by-job-list endpoint, which had never been released |
| 2026-12-18 | Receipt items are frozen in `payout_items`; the app role cannot delete payouts | A receipt must never change after the fact |
| 2026-12-18 | Time limits everywhere: connect 5 s, query 15 s, request 30 s, a clean 503 for database errors, a 504 for slow ones | A frozen database hung the first request for over a minute; found by an experiment, fixed, and re-verified |
| 2026-12-18 | The request time limit stops *waiting* instead of cancelling the work | Worker threads can't be cancelled while blocked on the database |
| 2026-12-18 | A script renders sample bills from fake data, and a headless-browser screenshot is saved in the README | The bill can be seen without a login, and the README gets its screenshot |
| 2026-12-17 | Payouts: mark jobs paid out (`technician_paid_at`) rather than a payouts table; owner-only; all-or-nothing with row locks in id order | Simple and correct for one business. A payouts table can be added if receipts are wanted |
| 2026-12-17 | An optional `expected_total` on a payout | Refuses a payout made from an out-of-date screen |
| 2026-12-17 | The owner can correct the pay on one unpaid completed job | A technician whose pay was never set (0) would otherwise be owed nothing, silently |
| 2026-12-17 | The bill is a print-ready web page first; a PDF file comes later | Correct content today. PDFs need bundled fonts and text shaping for Gujarati and Hindi, which deserves its own step |
| 2026-12-17 | Jinja2 with autoescape for the bill, plus a strict `default-src 'none'` content policy | Customer text is untrusted. Escaping is the first defence and the policy is the second |
| 2026-12-17 | Invoice numbers come from a counter on the business row, bumped in the invoice's own transaction | Race-safe (the row lock) and gap-free (a rollback undoes the increment), with no extra table |
| 2026-12-17 | One invoice per job, amount copied from the job; payment is one atomic update; only the owner can undo | A bill can't change after the fact, and corrections are deliberate and audited |
| 2026-12-17 | Business details live on the business (`name` column plus a `settings` document), edited through `/business` with no id in the URL | Nothing to tamper with; the owner sets them once |
| 2026-12-17 | Jobs: a quote becomes a job that copies rate, warranty, and technician pay; status `quoted` becomes `scheduled` becomes `completed` (or `cancelled`) | A later price change must never rewrite a past job or bill |
| 2026-12-17 | Separate technician endpoints (`/my/jobs`) with their own response shape, not the office one with fields hidden | A forgotten field can't leak: the safe shape has no money fields at all |
| 2026-12-17 | "Today" uses the business time zone (`business_timezone`, default Asia/Kolkata) and `tzdata` is a dependency | Servers run on UTC. Without it warranties start a day early overnight |
| 2026-12-17 | Completion is one atomic `UPDATE ... WHERE status = 'scheduled'` | Safe against double-taps and parallel requests, with no locks to manage |
| 2026-12-17 | Job pricing lives in one function (`price_lines`) used by the calculator and by job creation | A job can never disagree with the quote the owner saw |
| 2026-12-17 | Database CHECKs for job consistency (migration 0004) | A scheduled job always has a date and technician; completed means a completion time |
| 2026-12-17 | Prices are data: a price list the owner edits (rate per sq ft per service), a calculator endpoint, and a pay amount per technician | Prices fluctuate and technicians are paid differently; the owner should not need a calculator |
| 2026-12-17 | Money is `Decimal`, sent as text, rounded half-up per line, total = sum of rounded lines | No floating-point error, and a bill always adds up |
| 2026-12-17 | Technician pay = fixed amount per job, per technician (`users.job_cut`), copied onto jobs later | Matches the customer's earlier answer; **assumption to confirm** |
| 2026-12-17 | Services are switched off, never deleted | Old jobs keep pointing at them |
| 2026-12-17 | Customers: search with `ILIKE` on name, area, and phone; no delete endpoint; owner and staff only | Simple and fast enough for one business. Deletion needs a privacy design. Technicians see only their own jobs' customers later |
| 2026-12-17 | `PATCH` uses one fixed SQL statement with a `CASE` per field instead of building the `SET` list | Keeps the "no SQL built from strings" rule with no exceptions |
| 2026-12-17 | All data-changing endpoints use `TenantDb` (commit before response) | Fixes a real "saved before it was saved" bug |
| 2026-12-17 | No self-signup in v1. Admin creates the owner; owner adds team members via `POST /users` | Matches the brief's scope and avoids a public account-creation door |
| 2026-12-17 | Team members can be deactivated and reactivated, not deleted | Keeps history (jobs, audit log) and a person can come back. Their phone number stays reserved |
| 2026-12-17 | Commit the OpenAPI spec and an endpoint table, generated by `python -m app.export_openapi`, guarded by tests | Track API changes in git; docs can't drift from code |
| 2026-12-17 | **Replaced with server-side sessions** (hashed token in `sessions` table); removed PyJWT, `SECRET_KEY`, and `users.token_version` | Real logout, matches 2026 guidance, less to configure. Migration 0002 |
| 2026-12-21 | The jobs list is views over the server's filters; one edit screen schedules a quote or changes a job; a lock closes the moment a button is pressed | No new backend; one set of rules; a double tap cannot send twice |
| 2026-12-21 | The technician's Today page shows each visit complete on its card (address, call button, work, notes), with a button into the visit; no maps link yet | At the door the technician needs one screen; a map link would add a web address the rules forbid |
| 2026-12-22 | Photos are shrunk on the phone (2000 px, JPEG) before upload, and uploads get a 60-second limit; the server re-checks everything | Phone photos are huge and the connection is slow; the server's 8 MB limit and re-encoding stay the real protection |
| 2026-12-22 | The photo area is one shared piece taking a "source" from the technician or the office; the service report is the server's own page opened in a new tab, not rebuilt in the app | No two copies to keep in step; the server already guarantees what the report leaves out |
| 2026-12-22 | Bills open as their own page under Money; recording a payment asks first (staff cannot undo it); the list of bills can be filtered by job | The Money tab stays lit; a mistaken payment by staff could not be repaired by them; a job needs to find its own bill |
| 2026-12-22 | CI ignores ONE pip-audit advisory (GHSA-rr9w-vmjp-9cg9, Pillow ImageMath) with the reason written beside it, and a test fails if ImageMath is ever used | No fixed Pillow exists; the weakness is unreachable from our code; the guard keeps that true; remove the ignore when a fix ships |
| 2026-12-22 | Money is one page with three views (to collect, to bill, paid); the jobs list can be filtered by whether a job has a bill; the browser tests can run on another port (E2E_PORT) | One place for the money work; the list and Home's count share a rule; a test must never mean stopping another project's server |
| 2026-12-22 | Technician pay is its own owner-only area under Money; the screen sends its total as a safety check and the server re-adds it | A stale screen can never pay a wrong amount; staff never see what technicians are paid |
| 2026-12-23 | A test walks every endpoint in the API's own description and checks login, same-origin and no-secrets-in-answers | Per-area tests list endpoints by hand; this covers one added tomorrow without anyone remembering |
| 2026-12-23 | The Content-Security-Policy in the deployment guide is the one proven against the built app in a real browser, not a recommendation | A policy that breaks the app gets switched off, which is worse than none |
| 2026-12-23 | Zod's runtime code generation is switched off (loaded first, with a rule) | A strict policy forbids `eval`, and the probe is reported on every page load; the cost is a few microseconds per form check |
| 2026-12-23 | Every API answer is `no-store` and JSON answers carry `default-src 'none'`; HSTS in production; no `Server` header | Answers hold personal data; nothing in a JSON answer should ever be run, loaded or framed |
| 2026-12-23 | All remaining work that cannot be done in code is one checklist (`docs/before-going-live.md`) | It was scattered over four files; it needs one owner and one order |
| 2026-12-23 | Every screen except sign-in, Home and a technician's Today is its own downloaded piece, and the libraries are one separate file | The start-up file fell from 699 kB to 46 kB, and an update downloads only what changed (the libraries' file name stays the same). Measured: React's DOM library alone is 201 kB, so the start-up cost is mostly the framework and cannot be split further |
| 2026-12-23 | The build gives the service worker the list of every piece, and it saves them all at install | Pieces not named in the start page would otherwise be missing when a screen is opened for the first time offline |
| 2026-12-23 | One boundary around every screen turns a failed download or a broken screen into a plain message and a button, with the menu still working | Before this, any failure was a blank white page |
| 2026-12-23 | After moving to another screen, focus goes to its heading | A screen reader says nothing about a new screen otherwise, and a keyboard user would have to tab through the whole menu again |
| 2026-12-23 | The sticky total on the phone calculator is a visual repeat, hidden from screen readers | The Price box is the announced one; saying the total twice would be noise |
| 2026-12-23 | The "open the address in Maps" link is deferred | Nobody has asked for it; a reliable one needs a web address in the app code (a code rule forbids that) or a link type iPhones ignore. Revisit if the customer asks |
| 2026-12-23 | The app is installable (manifest, icons, install button) and opens offline, but the service worker keeps **only the app's own files**, never any data | A lost or shared phone must not hold a copy of the business, and a stale price or bill must never be shown as current. Offline data (and a queue of saves) is a different, much bigger decision, deliberately not made |
| 2026-12-23 | The service worker is a short hand-written file, tested by running it, with no PWA library | No new dependency or build tool to trust; everything it does can be read in one sitting |
| 2026-12-23 | A new version waits until the person taps "Update now" | Reloading under someone half-way through a form would lose their typing |
| 2026-12-23 | Requests and saves fail at once when offline (`networkMode: 'always'`) | The library's default holds a save back and fires it by itself when the signal returns, which could record a payment minutes later |
| 2026-12-23 | Icons are made by a script (`scripts/make-icons.mjs`) from one SVG, using the Chrome already used for tests | One source, repeatable, nothing extra to install |
| 2026-12-23 | The activity log is one owner-only page with filters kept in the address; each entry is a sentence the screen builds from the action and its small facts, with a link to what it was about | An owner reads sentences, not codes. Unknown kinds fall back to plain words so nothing is ever hidden |
| 2026-12-23 | A test reads the backend source to check every kind of log entry is in the screen's list | The two sides cannot drift apart without a test failing |
| 2026-12-23 | "Download their data" is a file made on the device from the server's data and never shown or kept on the screen; the file name is `customer-<id>-data.json` | The file holds personal details; the app should not be a second place they live |
| 2026-12-23 | Erasing needs the exact word ERASE typed (the server also needs it), lists what will happen first, and then re-reads everything in the app | An irreversible act gets a second, deliberate step; and no screen may keep showing the old name |
| 2026-12-23 | Business details are one page under More: the owner edits, staff read; only changed fields are sent, an emptied detail is sent as `null` | A colleague's change made meanwhile is not overwritten; `null` is how the server clears a detail |
| 2026-12-23 | The details are read when a bill or report is opened, not copied into it, so a change shows on older bills too (the screen says so); the API description was wrong ("from now on") and was corrected | A bill that does not match the business's current phone or UPI id would send customers to the wrong number; the customer's own bill never needs to be frozen for this. If a business ever needs old bills to stay as issued, that is a new decision |
| 2026-12-22 | Team management is owner-only and one person gets one page (pay, password, access), found in the team list the server already sends; no backend change | Simple to follow on a phone; each risky action sits in its own box with its own question |
| 2026-12-22 | The owner chooses a new person's first password and tells it to them; the app offers "Suggest a password" (12 letters and digits that cannot be mistaken for each other) and never keeps or re-shows it | There is no email or SMS to send a link by; this is how a small business works. Nothing secret is stored in the browser |
| 2026-12-22 | Switching access off and setting a new password both ask a second question that says what will happen; setting pay and switching on do not | The first two sign someone out of every phone at once; the others are undone in one step |
| 2026-12-22 | Passwords for others are checked on the screen for the plain rules (10 characters, at least 4 different, not containing their phone number); the server decides the rest (common passwords) | The person hears the obvious problems at once, and the server stays the only judge |
| 2026-12-22 | A rule in the code-rules test: no `Math.random` in app code | Anything secret must use the browser's secure random numbers; the rule keeps it that way |
| 2026-12-22 | Warranty lookup is one page under More (not a new tab), with the filter chips named in the owner's words (Running, Ending soon, Ended) and each mapped to the server's own filter | The bottom bar stays at five tabs; the screen never decides what "ending soon" means, so it always agrees with Home's count |
| 2026-12-22 | The search and the view live in the address (`?view=&q=`), and Home's warranty line opens the page already on "Ending soon" | A refresh or a shared link shows the same list; the number on Home leads to exactly what it counts |
| 2026-12-22 | No backend change for the lookup: `GET /warranties` already had search, filters and paging | Only the screen was missing |
| 2026-12-22 | Reminder replies are recorded from the reminder card itself ("The customer confirmed", "The customer said STOP"); STOP asks twice, confirming asks once and is undone on the job | STOP changes how a person is treated for good, so it gets a second look; "confirmed" is the common case and has an undo on the job page |
| 2026-12-22 | Wording and timing is one page, the owner saves, staff read; only changed fields are sent; "built-in wording" sends `null`, never an empty message | An empty string would silently become an empty message; `null` means "use the default" and keeps working if the defaults are improved |
| 2026-12-22 | The page shows the server's own preview of each message and never builds one itself | One place decides how a message reads; the screen cannot disagree with what is actually sent |
| 2026-12-22 | WhatsApp reminders: the app opens WhatsApp with the message typed and a person sends it; every WhatsApp link from the server is checked (https, the WhatsApp host, 8 to 15 digits, only `text`) before it becomes a link | No paid messaging service; a bad or tampered link can never send someone to another site |
| 2026-12-24 | Photo files can live in a private bucket on any S3-compatible service (`STORAGE_BACKEND=s3`), the disk stays the default; only `app/storage.py` changed | A serverless host has no disk that lasts. The S3 interface is a standard, so the provider can change later. Keys, no-overwrite and private access are the same for both |
| 2026-12-24 | `DB_POOLER_MODE`: through a connection pooler the query time limit is set inside each transaction and prepared statements are off | A pooler refuses start-up options and shares connections; nothing may stay on one. The default path is unchanged |
| 2026-12-24 | One Vercel project: the web app plus the API as a serverless function under `/api`; a small wrapper removes `/api` before the backend sees the path | The login cookie and the foreign-site check need one address. The wrapper is the same job the dev proxy does |
| 2026-12-24 | `vercel.json` repeats the Content-Security-Policy proven in `e2e-pwa/csp.spec.ts`, and a test reads both and fails if they differ | The policy was proven for one exact text; a copy that drifts is no longer proven |
| 2026-12-24 | Photos go to Backblaze B2 (S3-compatible, free 10 GB, no card), not Cloudflare R2 | R2 asked for a payment card; the rule was not to enter one. Only two settings differ, so the code did not change |
| 2026-12-24 | Deleting a photo in the cloud deletes every stored version and "hidden" marker by id | A bucket that keeps versions (B2 does by default) only hides a file on a plain delete, so an erased customer's photos would still exist |
| 2026-12-24 | The "never overwrite" write condition is a setting (`S3_CONDITIONAL_WRITE`), on by default, off for B2 | B2 drops the connection on the header. Random 128-bit keys and a new key per upload keep files from colliding without it |
| 2026-12-24 | An opt-in test (`RUN_LIVE_STORAGE_TEST=1`) runs against the real bucket, including asking the service whether the bucket is private | A fake bucket cannot show what the real service refuses or keeps. It is skipped in CI so nothing touches a real bucket by accident |
| 2026-12-25 | The root `requirements.txt` for Vercel is a plain, fully pinned list generated from what the backend installs (`backend/scripts/vercel_requirements.py`), guarded by a test | Vercel's reader could not follow `-r`/`-c` lines. One generator and one test keep it in step with the backend's real needs |
| 2026-12-25 | The server-made printable pages (bill, receipt, report) get a plain "Back" link to their own app screen, not a button that runs script | An installed app has no browser back button, and these pages are served under a no-script policy that we do not loosen |
| 2026-12-25 | Notifications are standard web push (VAPID) through the `pywebpush` library; the encryption is not written by us | Cryptography is the wrong thing to invent. The library is small and maintained, and its output is verified by a test that decrypts it with the device's own key |
| 2026-12-25 | A message goes into an outbox and is sent only after the database commit; a failure never fails the request | A technician must never be told about a job that is not saved, and a push service being down must never stop a job being saved. Push is best effort; the job is in the app either way |
| 2026-12-25 | A lock screen message is always generic ("New job assigned", open the app), never a customer name, phone, address or amount | Anyone holding the phone can read it |
| 2026-12-25 | Only https addresses of known push services (Google, Apple, Mozilla, Microsoft) are accepted, and checked again at send time | The device supplies the address the server will call; otherwise it is a way to make the server reach its own network |
| 2026-12-25 | `push_subscriptions` is per business (row-level security forced, unique per business and address), and a device moves to whoever turned it on last in the same business | A phone is shared between people; a different business must never see or touch it |
| 2026-12-25 | Signing out first switches this phone's notifications off, with a time limit, and never blocks signing out | The next person on a shared phone must not get the previous person's messages |
| 2026-12-25 | First slice: only "a job was assigned to you", to technicians. Owners can turn it on and test it, and the screen says office messages come later | The smallest useful step that builds every piece (table, sender, outbox, screen, service worker) the later ones need |
| 2026-12-25 | The service worker shows a notification for EVERY push, even an odd one, and a tap can only open an address inside the app | A phone that gets pushes with nothing shown loses the permission (notably on iPhone); a message must never be able to send a tap to another site |

## Bugs we hit and what they taught

Short version. The full stories (what we saw, why, how we fixed it, what stops it returning) are in [problems-and-fixes.md](problems-and-fixes.md).

| Problem | Cause | Lesson |
|---|---|---|
| Tests crashed on import | Mac's default Python 3.9 doesn't support `str \| None` | Pin and document the Python version |
| Alembic couldn't find `app` | Python path not set | Add `prepend_sys_path` |
| Migration failed on `%I` | Driver treats `%` as a placeholder | Send raw SQL through a plain cursor |
| `app_user` could read Alembic's table | Blanket `GRANT ... ON ALL TABLES` | Grant least privilege, then revoke extras |
| Port 5433 clash | Something else bound it | Check ports before choosing one |
| Author email wrong on first commit | Work email in git config | Check `git config user.email` per repo |
| The API said "201 Created" before the data was saved | FastAPI runs the clean-up of a `yield` dependency (where we commit) **after** sending the response. The test client waits for it, so unit tests passed. Found because one real-server check failed about 1 run in 3 | Use `Depends(..., scope="function")` (our `TenantDb`) so the commit happens first. Test against a real server. A flaky check is a bug report, not noise |
| A hidden NUL character in a name or phone caused a 500 error | Postgres text can't hold NUL, and nothing checked for it. Found by the end-to-end probe, not by the unit tests | Validate at the door (`SafeText`), keep a safety net, and probe with hostile input |
| Test client showed a "connection reset" that looked like a crash | The probe reused a connection the server had closed after an earlier 500 | Reproduce in isolation before blaming the server. It was not a separate bug |
| Reactivating someone could have revived old sessions | Deactivate relied on the `is_active` check alone | Delete the sessions too, and test it |
| Swagger "Try it out" login would have been refused | CSRF check didn't allow the API's own address as `Origin` | Test the real browser flow, not just the test client |
