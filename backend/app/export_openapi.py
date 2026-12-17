"""Write the API spec and the readable endpoint list into docs/.

    python -m app.export_openapi

Run this after adding or changing an endpoint and commit the result. A test fails if the saved
files are out of date, so the docs can never quietly drift from the code. Run it in development
mode (the default): production uses a different cookie name, which would change the spec.
"""
import json
from pathlib import Path

from app.main import app

DOCS = Path(__file__).resolve().parents[2] / "docs"
SPEC_FILE = DOCS / "openapi.json"
TABLE_FILE = DOCS / "api-endpoints.md"

METHODS = ("get", "post", "put", "patch", "delete")


def render_table(spec: dict) -> str:
    rows = []
    for path, item in sorted(spec["paths"].items()):
        for method in METHODS:
            op = item.get(method)
            if op is None:
                continue
            login = "yes" if op.get("security") else "no"
            codes = ", ".join(sorted(op["responses"]))
            rows.append(
                f"| {method.upper()} | `{path}` | {op.get('summary', '')} | {login} | "
                f"{', '.join(op.get('tags', []))} | {codes} |"
            )
    return (
        "# API endpoints\n\n"
        "> Generated from the code. Do not edit by hand.\n"
        "> Update with `cd backend && python -m app.export_openapi`. A test fails if this file is out of date.\n\n"
        f"Version {spec['info']['version']}. Full spec: [openapi.json](openapi.json). "
        "Try it live at http://127.0.0.1:8000/docs while the server runs in development.\n\n"
        "| Method | Path | What it does | Login needed | Area | Responses |\n"
        "|---|---|---|---|---|---|\n" + "\n".join(rows) + "\n"
    )


def build() -> tuple[str, str]:
    """Returns (openapi.json text, api-endpoints.md text) for the current code."""
    spec = app.openapi()
    return json.dumps(spec, indent=2, sort_keys=True) + "\n", render_table(spec)


def main() -> None:
    spec_text, table_text = build()
    SPEC_FILE.write_text(spec_text)
    TABLE_FILE.write_text(table_text)
    print(f"Wrote {SPEC_FILE.relative_to(DOCS.parent)} and {TABLE_FILE.relative_to(DOCS.parent)}")


if __name__ == "__main__":
    main()
