"""Rules about how the code is written, checked automatically so they cannot quietly erode."""
import re
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

# An f-string, % formatting, or .format() inside a SQL call means values might be glued into the query.
BUILT_SQL = re.compile(r"""(text|execute|exec_driver_sql)\(\s*(f["']|["'][^"']*["']\s*(%|\.format))""")


def test_no_sql_is_built_with_string_formatting():
    """All values go in as bound parameters (:name). That is what prevents SQL injection."""
    offenders = []
    for path in APP.rglob("*.py"):
        for number, line in enumerate(path.read_text().splitlines(), start=1):
            if BUILT_SQL.search(line):
                offenders.append(f"{path.relative_to(APP.parent)}:{number}: {line.strip()}")
    assert offenders == [], "Use bound parameters, not string formatting:\n" + "\n".join(offenders)


def test_endpoints_use_tenantdb_so_changes_are_saved_before_the_response():
    """Depends(tenant_db) on its own commits AFTER the response is sent. Use TenantDb instead."""
    offenders = []
    for path in APP.rglob("*.py"):
        for number, line in enumerate(path.read_text().splitlines(), start=1):
            if re.search(r"Depends\(\s*tenant_db\s*\)", line):
                offenders.append(f"{path.relative_to(APP.parent)}:{number}: {line.strip()}")
    assert offenders == [], "Use TenantDb (see app/auth.py):\n" + "\n".join(offenders)
