"""Set a new password for any user, for the person running the server (for example a locked-out owner).

    python -m app.reset_password

It connects as the table owner (MIGRATION_DATABASE_URL), asks for the phone number and a new password at a hidden
prompt, and also ends all of that person's logins and clears any lockout. The change is recorded in the audit log.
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
    phone = input("Phone number of the user: ").strip()
    password = getpass(f"New password (at least {MIN_PASSWORD_LENGTH} characters): ")
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"The password must be at least {MIN_PASSWORD_LENGTH} characters.")
        return 1
    issue = password_problem(password, phone=phone)
    if issue:
        print(issue)
        return 1
    if password != getpass("Type the password again: "):
        print("Passwords did not match.")
        return 1

    dsn = settings.migration_database_url.replace("postgresql+psycopg", "postgresql", 1)
    with psycopg.connect(dsn) as conn:  # one transaction: all of it happens, or none
        row = conn.execute(
            "UPDATE users SET password_hash = %s, password_changed_at = now(), failed_login_count = 0, locked_until = NULL "
            "WHERE phone = %s RETURNING id, business_id", (hash_password(password), phone)).fetchone()
        if row is None:
            print("No user has that phone number.")
            return 1
        conn.execute("DELETE FROM sessions WHERE user_id = %s", (row[0],))
        conn.execute("INSERT INTO audit_log (business_id, user_id, action, entity, entity_id) VALUES (%s, NULL, 'password_reset_by_admin', 'user', %s)",
                     (row[1], row[0]))
    print("Password set. All of that person's logins were ended and any lockout cleared.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
