"""Back up the database and PROVE the backup restores. A backup that has never been restored is only a hope.

    python scripts/backup_and_verify.py                 # dump, restore into a scratch database, compare, clean up
    python scripts/backup_and_verify.py --keep 14       # also delete dumps older than the newest 14

What it does, in order:
  1. dumps the database (pg_dump, custom format) to backend/backups/ with owner-only permissions,
  2. restores that dump into a throwaway database (pestcontrol_restore_check),
  3. compares every important table: the row count AND a fingerprint of every row, and the migration version,
  4. drops the throwaway database,
  5. archives the photo folder (if there is one) and checks the archive lists every file,
  6. prints OK or FAIL (exit code 0 or 1).
It works against the Docker database from docker-compose.yml. For a managed database use the provider's own backups
and run the same restore-and-compare idea against a scratch copy (see docs/deployment.md).

The files it writes contain real customer data. Keep them private, encrypt them before copying them off this machine,
and never commit them (the backups folder is git-ignored).
"""
import argparse
import os
import subprocess
import sys
import tarfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import settings  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]
BACKUPS = BACKEND / "backups"
SCRATCH = "pestcontrol_restore_check"
TABLES = ["businesses", "users", "customers", "services", "jobs", "job_items", "job_photos", "invoices",
          "payouts", "payout_items", "reminders", "audit_log"]


def docker(container, *args, stdin=None, stdout=None):
    """Run a command inside the database container. Arguments are a list: nothing goes through a shell."""
    command = ["docker", "exec"] + (["-i"] if stdin else []) + [container, *args]
    return subprocess.run(command, stdin=stdin, stdout=stdout if stdout else subprocess.PIPE, stderr=subprocess.PIPE, check=True)


def query(container, user, database, sql) -> str:
    return docker(container, "psql", "-U", user, "-d", database, "-At", "-c", sql).stdout.decode().strip()


def fingerprint(container, user, database) -> dict:
    """For each table: how many rows, and one hash over every row's contents (so a single changed value is noticed)."""
    result = {}
    for table in TABLES:
        result[table] = query(container, user, database,
                              f"SELECT count(*) || ' rows, ' || COALESCE(md5(string_agg(t::text, ',' ORDER BY t.id)), 'empty') FROM {table} t")
    result["migration"] = query(container, user, database, "SELECT version_num FROM alembic_version")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--container", default="pestcontrol-db")
    parser.add_argument("--user", default="pest_owner")
    parser.add_argument("--database", default="pestcontrol")
    parser.add_argument("--keep", type=int, default=0, help="keep only the newest N dumps (0 = keep all)")
    args = parser.parse_args()

    BACKUPS.mkdir(mode=0o700, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    dump = BACKUPS / f"pestcontrol-{stamp}.dump"
    ok = True

    print(f"1. Dumping {args.database} to {dump.name} ...")
    fd = os.open(dump, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as handle:
        docker(args.container, "pg_dump", "-U", args.user, "-Fc", "-d", args.database, stdout=handle)
    size = dump.stat().st_size
    print(f"   {size:,} bytes")
    if size == 0:
        print("FAIL: the dump is empty")
        return 1

    print(f"2. Restoring into a scratch database ({SCRATCH}) ...")
    query(args.container, args.user, "postgres", f"DROP DATABASE IF EXISTS {SCRATCH}")
    query(args.container, args.user, "postgres", f"CREATE DATABASE {SCRATCH}")
    try:
        with open(dump, "rb") as handle:
            docker(args.container, "pg_restore", "-U", args.user, "-d", SCRATCH, "--no-owner", "--no-privileges", stdin=handle)
        print("3. Comparing every important table (row count and a fingerprint of all rows) ...")
        source, restored = fingerprint(args.container, args.user, args.database), fingerprint(args.container, args.user, SCRATCH)
        for name in [*TABLES, "migration"]:
            same = source[name] == restored[name]
            ok = ok and same
            print(f"   {'same' if same else 'DIFFERENT'}  {name:<14} {source[name]}" + ("" if same else f"   !=  {restored[name]}"))
    finally:
        query(args.container, args.user, "postgres", f"DROP DATABASE IF EXISTS {SCRATCH}")
        print("4. Scratch database removed.")

    uploads = Path(settings.upload_dir)
    uploads = uploads if uploads.is_absolute() else BACKEND / uploads
    files = [p for p in uploads.rglob("*") if p.is_file()] if uploads.exists() else []
    archive = BACKUPS / f"uploads-{stamp}.tar.gz"
    print(f"5. Archiving photos ({len(files)} files) ...")
    with tarfile.open(archive, "w:gz") as tar:
        for path in files:
            tar.add(path, arcname=str(path.relative_to(uploads)))
    os.chmod(archive, 0o600)
    with tarfile.open(archive) as tar:
        listed = len([m for m in tar.getmembers() if m.isfile()])
    same = listed == len(files)
    ok = ok and same
    print(f"   {'same' if same else 'DIFFERENT'}  photo files: {len(files)} on disk, {listed} in the archive")

    if args.keep > 0:
        for pattern in ("pestcontrol-*.dump", "uploads-*.tar.gz"):
            for old in sorted(BACKUPS.glob(pattern))[:-args.keep]:
                old.unlink()
                print(f"   removed old backup {old.name}")

    print("\nRESULT: OK. The backup restores and matches." if ok else "\nRESULT: FAIL. Do not rely on this backup.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
