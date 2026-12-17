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

## Where we stopped
- His answers (including follow-ups) are in `docs/friend-answers.md`.
- The business is **one-time jobs with a 2-3 year warranty**, not recurring contracts.
- **Schema is live and tested** (2026-12-17). It is the first Alembic migration: `backend/migrations/sql/0001_initial_schema.sql` (moved from `docs/`). Local Postgres runs in Docker (`pestcontrol-db`, `127.0.0.1:5436`). Rollback and re-apply both work.
- **14 tests pass**, including 12 database security tests: business A can't read, insert, update or delete business B's rows, jobs can't link across businesses, `audit_log` is append-only, `app_user` is not privileged, and a guardrail test fails if a future business table lacks row-level security.
- Bugs found and fixed while testing: Python 3.9 too old (use 3.13), Alembic couldn't find `app`, `%I` in SQL was read as a placeholder by the driver, `app_user` could touch `alembic_version`.
- Not covered yet: `users` and `businesses` have no row-level security by design, so they need app-level tests when login is built.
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
1. Make a first git commit (the gitleaks hook runs for the first time).
2. Login: password hashing, secure cookie, lockout, and the tests for `users`.
3. Deploy "hello world".

## After that
1. Repo setup: FastAPI + Alembic, first migration from the schema, run it on a local database.
2. Deploy a "hello world" end to end.

## After that
1. First database schema and Alembic migration, adjusted using his answers.
2. Repo setup, then a deployed "hello world".
