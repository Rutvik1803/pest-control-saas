"""Make (and later remove) a throwaway business with one owner, for browser tests against the real backend.

    python scripts/test_account.py create          # prints {"business_id", "phone", "password"} as JSON
    python scripts/test_account.py add-user <business_id> <role>   # another login in that business (staff, technician)
    python scripts/test_account.py delete <id>     # removes everything that business owns, prints rows left

Safety: refuses to run unless the database is on this machine, and never in production. The password is random
and exists only in the test run's memory; nothing here is ever a real account.
"""
import json
import secrets
import sys
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import psycopg  # noqa: E402

from app.config import settings  # noqa: E402
from app.security import hash_password  # noqa: E402
from tests.helpers import World, dsn  # noqa: E402


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[1] not in ("create", "delete", "add-user"):
        print(__doc__)
        return 2
    url = settings.migration_database_url
    host = urlparse(dsn(url)).hostname if url else None
    if settings.environment == "production" or host not in ("127.0.0.1", "localhost"):
        print("Refusing to run: this script only works against a local, non-production database.", file=sys.stderr)
        return 1
    with psycopg.connect(dsn(url), autocommit=True) as conn:
        if argv[1] == "create":
            password = secrets.token_hex(12)
            phone = "7" + "".join(str(secrets.randbelow(10)) for _ in range(9))
            business = conn.execute("INSERT INTO businesses (name) VALUES ('browser-test-temp') RETURNING id").fetchone()[0]
            conn.execute(
                "INSERT INTO users (business_id, name, phone, password_hash, role) VALUES (%s, 'Browser Test Owner', %s, %s, 'owner')",
                (business, phone, hash_password(password)),
            )
            print(json.dumps({"business_id": business, "phone": phone, "password": password}))
            return 0
        if argv[1] == "add-user":
            if len(argv) < 4 or argv[3] not in ("staff", "technician"):
                print("usage: add-user <business_id> staff|technician", file=sys.stderr)
                return 2
            password = secrets.token_hex(12)
            phone = "7" + "".join(str(secrets.randbelow(10)) for _ in range(9))
            conn.execute(
                "INSERT INTO users (business_id, name, phone, password_hash, role) VALUES (%s, %s, %s, %s, %s)",
                (int(argv[2]), f"Browser Test {argv[3].title()}", phone, hash_password(password), argv[3]),
            )
            print(json.dumps({"business_id": int(argv[2]), "phone": phone, "password": password}))
            return 0
        world = World(conn)
        world.business_ids = [int(argv[2])]
        world.cleanup()
        left = conn.execute("SELECT (SELECT count(*) FROM businesses WHERE id = %s) + (SELECT count(*) FROM users WHERE business_id = %s)",
                            (int(argv[2]), int(argv[2]))).fetchone()[0]
        print(json.dumps({"rows_left": left}))
        return 0 if left == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
