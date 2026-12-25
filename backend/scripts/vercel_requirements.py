"""Writes ../requirements.txt, the list Vercel installs for the API, from what the backend really needs.

Vercel's reader could not follow `-r backend/requirements-prod.txt` and `-c backend/constraints.txt` lines, so the file at
the top of the project is plain: every package the running server needs (the direct ones in requirements-prod.txt and
everything they pull in), each pinned to the exact version the tests ran against. No includes, no extras, no comments.

    cd backend && .venv/bin/python scripts/vercel_requirements.py          # rewrite ../requirements.txt

tests/test_vercel_config.py fails if the file is out of step with this, so a changed dependency cannot be forgotten.
Run it in the venv the tests use (that is where the pinned versions are installed).
"""
from importlib.metadata import distribution
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

BACKEND = Path(__file__).resolve().parents[1]
OUTPUT = BACKEND.parent / "requirements.txt"


def direct_requirements() -> list[Requirement]:
    lines = []
    for raw in (BACKEND / "requirements-prod.txt").read_text().splitlines():
        line = raw.split("#", 1)[0].strip()
        if line:
            lines.append(Requirement(line))
    return lines


def closure() -> dict[str, str]:
    """{package name: installed version} for everything the server needs, following each package's own requirements."""
    found: dict[str, str] = {}
    seen: set[tuple[str, frozenset[str]]] = set()
    todo = [(canonicalize_name(r.name), frozenset(r.extras)) for r in direct_requirements()]
    while todo:
        name, extras = todo.pop()
        if (name, extras) in seen:
            continue
        seen.add((name, extras))
        dist = distribution(name)
        found[name] = dist.version
        for text in dist.requires or []:
            req = Requirement(text)
            if req.marker is not None and not any(req.marker.evaluate({"extra": e}) for e in (extras | {""})):
                continue
            todo.append((canonicalize_name(req.name), frozenset(req.extras)))
    return dict(sorted(found.items()))


def render() -> str:
    return "".join(f"{name}=={version}\n" for name, version in closure().items())


if __name__ == "__main__":
    OUTPUT.write_text(render())
    print(f"wrote {OUTPUT} ({len(closure())} packages)")
