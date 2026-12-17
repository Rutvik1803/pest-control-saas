# Pest Control App

A multi-tenant web app for small pest control businesses: customers, quotes, scheduled jobs, technician mobile view, bills with warranty, and reminders.

**Stack:** React + TypeScript (PWA), FastAPI, PostgreSQL.

Status and next task: see [PROGRESS.md](PROGRESS.md). Design notes: [docs/](docs/).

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

Stop it with `docker compose --env-file backend/.env stop db`. Your data stays in a Docker volume.

## Rules
- No real customer data, keys, or secrets in this repo. Use fake data only.
- Security plan: [docs/security.md](docs/security.md)
