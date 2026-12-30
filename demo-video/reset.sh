#!/bin/bash
# Starts the demo from clean: removes the demo business (local database only) and makes a fresh one. The backend must be running on port 8000.
set -e
cd "$(dirname "$0")/../backend"
ID=$(.venv/bin/python - <<'PY' 2>/dev/null
import psycopg
from app.config import settings
from tests.helpers import dsn
with psycopg.connect(dsn(settings.migration_database_url)) as c:
    row = c.execute("SELECT business_id FROM users WHERE phone = '9000011001'").fetchone()
    print(row[0] if row else "")
PY
)
if [ -n "$ID" ]; then .venv/bin/python scripts/test_account.py delete "$ID" 2>/dev/null; fi
.venv/bin/python ../demo-video/seed_demo.py 2>/dev/null
