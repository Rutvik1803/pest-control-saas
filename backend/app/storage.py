"""Where photo files live. A private folder on disk, addressed only by a random key.

* The key is made here (`<business id>/<32 random hex>.jpg`), never from the uploader's file name, so a name like
  `../../etc/passwd` has no effect.
* Every key is checked against a strict pattern and then against the real path, so no key can point outside the folder.
* Files are created readable only by the app's own user.
* Nothing serves this folder directly. Photos only leave through the app, after a login and an access check.
To use object storage (S3 and similar) later, only this file changes.
"""
import os
import re
import secrets
from pathlib import Path

from app.config import settings

_KEY = re.compile(r"^[0-9]{1,20}/[0-9a-f]{32}\.jpg$")


def _root() -> Path:
    return Path(settings.upload_dir).resolve()


def _path(key: str) -> Path:
    if not _KEY.match(key):
        raise ValueError("Invalid storage key.")
    path = (_root() / key).resolve()
    if _root() not in path.parents:  # belt and braces: even a pattern-matching key must stay inside the folder
        raise ValueError("Invalid storage key.")
    return path


def new_key(business_id: int) -> str:
    return f"{business_id}/{secrets.token_hex(16)}.jpg"


def write(key: str, data: bytes) -> None:
    path = _path(key)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)  # O_EXCL: never overwrite an existing file
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)


def read(key: str) -> bytes:
    return _path(key).read_bytes()


def delete(key: str) -> None:
    try:
        _path(key).unlink()
    except FileNotFoundError:
        pass
