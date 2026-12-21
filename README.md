# Pest Control App

A multi-tenant web app for small pest control businesses: customers, quotes, scheduled jobs, technician mobile view, bills with warranty, and reminders.

**Stack:** React + TypeScript (PWA), FastAPI, PostgreSQL.

Status and next task: see [PROGRESS.md](PROGRESS.md).

**Docs:** [CI](docs/ci.md) · [Deployment](docs/deployment.md) · [API endpoints](docs/api-endpoints.md) · [System design](docs/system-design.md) · [Tech decisions](docs/tech-decisions.md) · [Problems and fixes](docs/problems-and-fixes.md) · [Security plan](docs/security.md) · [Friend's workflow](docs/friend-answers.md)

## Run the backend locally

Needs **Python 3.10 or newer**. The Mac's default `python3` is 3.9 and will fail. We use 3.13.

```bash
cd backend
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
pytest
uvicorn app.main:app --reload
```

Then open http://127.0.0.1:8000/health. You should see `{"status":"ok"}`.

## Run the frontend locally

Needs **Node 24** (the test tools need 22.12+; Node 20 is end of life). With nvm, `cd frontend && nvm use` reads `frontend/.nvmrc`. The app is in `frontend/` (React + TypeScript + Vite).

```bash
cd frontend
npm install        # install scripts are switched off on purpose (see frontend/.npmrc)
npm run dev        # http://localhost:5173
npm run check      # lint + typecheck + API types + unit tests + build (run before every commit)
npm test           # unit and component tests (Vitest)
npm run e2e        # real-browser tests at phone, small-phone, tablet and desktop sizes (Playwright, uses installed Chrome, fake API)
npm run e2e:real   # real browser + REAL backend + local test database; starts both servers, makes throwaway accounts, removes them
npm run api:types  # regenerate API types after the backend changes (docs/openapi.json)
npm run api:check  # fails if they are out of date
```

To use the real API in development, also start the backend (`uvicorn app.main:app` in `backend/`); the app reaches it through `/api`.

## What a bill looks like

![A sample bill, made-up data](docs/images/sample-bill.png)

Made-up data only. Render your own with `python scripts/sample_bill.py` (in `backend/`), then open `backend/sample-output/bill-paid.html` and try Print, then Save as PDF. A real bill is at `GET /invoices/{id}/bill` after logging in.

## Testing and security checks

```bash
cd backend && source .venv/bin/activate
pytest                                   # 738 tests (needs the Docker database up)
                                         # tip: on a laptop, run long test runs as `caffeinate -i pytest` so it cannot sleep mid-run
python scripts/e2e_check.py              # 334 real-server and attack-style checks, uses temporary data
pip install pip-audit bandit             # one-time
pip-audit -r requirements.txt            # known-vulnerable dependencies
bandit -q -r app                         # insecure code patterns (no output = clean)
python scripts/backup_and_verify.py      # backup + restore into a scratch database + compare (see docs/deployment.md)
python -m app.reset_password             # administrator command: reset a locked-out owner's password
```

## API docs (Swagger)

With the server running in development, open **http://127.0.0.1:8000/docs** to try every endpoint in the browser. Call `POST /auth/login` first. Your browser keeps the cookie, so the other endpoints then work.

Tracked in git, so API changes show up in diffs:
- [docs/api-endpoints.md](docs/api-endpoints.md): readable list of every endpoint
- [docs/openapi.json](docs/openapi.json): the full machine-readable spec

After adding or changing an endpoint, run `cd backend && python -m app.export_openapi` and commit the result. A test fails if you forget. Every endpoint also needs a `summary=` and `tags=`.

## Local database (Docker)

Needs Docker. Passwords live in `backend/.env` (git-ignored). See `backend/.env.example` for the variables.

```bash
# from the project root
docker compose --env-file backend/.env up -d db     # start Postgres on 127.0.0.1:5436
cd backend && source .venv/bin/activate
alembic upgrade head                                 # create the tables (runs as the owner role)
# one-time: give the limited app role its password (read it from .env, never commit it)
docker exec -i pestcontrol-db psql -U pest_owner -d pestcontrol -c "ALTER ROLE app_user LOGIN PASSWORD '<DB_APP_PASSWORD>'"
pytest                                               # includes the tenant-isolation tests
```

Create the first business and owner login (asks for a hidden password):

```bash
python -m app.create_owner
```

Stop it with `docker compose --env-file backend/.env stop db`. Your data stays in a Docker volume.

## Rules
- No real customer data, keys, or secrets in this repo. Use fake data only.
- Security plan: [docs/security.md](docs/security.md)
