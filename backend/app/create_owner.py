"""Create a business and its first owner login.

    python -m app.create_owner

Run by an administrator, never exposed over the web. It connects as the table owner
(MIGRATION_DATABASE_URL), so it can create the first user before anyone can log in.
The password is typed at a hidden prompt and never appears in the shell history.
"""
import sys
from getpass import getpass

import psycopg

from app.config import settings
from app.security import MIN_PASSWORD_LENGTH, hash_password, password_problem


def main() -> int:
    if not settings.migration_database_url:
        print("MIGRATION_DATABASE_URL is not set in backend/.env")
        return 1

    business_name = input("Business name: ").strip()
    owner_name = input("Owner name: ").strip()
    phone = input("Owner phone (this is the login id): ").strip()
    password = getpass(f"Password (at least {MIN_PASSWORD_LENGTH} characters): ")
    if not (business_name and owner_name and phone):
        print("Business name, owner name, and phone are all required.")
        return 1
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
        return 1
    issue = password_problem(password, phone=phone)
    if issue:
        print(issue)
        return 1
    if password != getpass("Type the password again: "):
        print("Passwords did not match.")
        return 1

    dsn = settings.migration_database_url.replace("postgresql+psycopg", "postgresql", 1)
    with psycopg.connect(dsn) as conn:  # one transaction: both rows are saved, or neither
        business_id = conn.execute(
            "INSERT INTO businesses (name) VALUES (%s) RETURNING id", (business_name,)
        ).fetchone()[0]
        conn.execute(
            "INSERT INTO users (business_id, name, phone, password_hash, role) VALUES (%s, %s, %s, %s, 'owner')",
            (business_id, owner_name, phone, hash_password(password)),
        )
    print(f"Created business #{business_id} with owner {owner_name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
