"""Where photo files live: a private folder on disk, or a private bucket in the cloud. Either way a photo is
addressed only by a random key, and the rest of the app calls only new_key, write, read and delete.

* The key is made here (`<business id>/<32 random hex>.jpg`), never from the uploader's file name, so a name like
  `../../etc/passwd` has no effect.
* Every key is checked against a strict pattern first, for both backends. On disk it is then checked against the real
  path, so no key can point outside the folder.
* Files are never overwritten, and never served directly. Photos only leave through the app, after a login and an
  access check. A cloud bucket must be PRIVATE (no public access, no public links) for that to stay true.
* Disk files are created readable only by the app's own user. The cloud key given to the app should work on this one
  bucket only.

`STORAGE_BACKEND` picks the place: "disk" (the default; local work and tests) or "s3" (any S3-compatible service, for
example Cloudflare R2; needed wherever the disk does not last, such as a serverless host).
"""
import os
import re
import secrets
from functools import lru_cache
from pathlib import Path

from app.config import settings

_KEY = re.compile(r"^[0-9]{1,20}/[0-9a-f]{32}\.jpg$")


def _root() -> Path:
    return Path(settings.upload_dir).resolve()


def _check(key: str) -> None:
    if not _KEY.fullmatch(key):  # fullmatch: a plain match lets "...jpg\n" through, because $ also matches before a final newline
        raise ValueError("Invalid storage key.")


def _path(key: str) -> Path:
    _check(key)
    path = (_root() / key).resolve()
    if _root() not in path.parents:  # belt and braces: even a pattern-matching key must stay inside the folder
        raise ValueError("Invalid storage key.")
    return path


def new_key(business_id: int) -> str:
    return f"{business_id}/{secrets.token_hex(16)}.jpg"


@lru_cache
def _s3():
    """One cloud client for the whole process. Imported here so the disk backend never needs the library."""
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url or None,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key.get_secret_value() if settings.s3_secret_access_key else None,
        region_name=settings.s3_region,
        # Short limits so a slow storage service becomes a quick, clean error and not a hung request.
        config=Config(signature_version="s3v4", connect_timeout=5, read_timeout=20, retries={"max_attempts": 3, "mode": "standard"}),
    )


def _is_s3_error(error: Exception, *codes: str) -> bool:
    from botocore.exceptions import ClientError

    return isinstance(error, ClientError) and str(error.response.get("Error", {}).get("Code")) in codes


def _delete_every_version(key: str) -> None:
    """Remove the file for good. A plain delete on a bucket that keeps versions (Backblaze B2 does by default) only hides it:
    the old copies stay stored, and an erased customer's photos would still exist. So every stored version and every
    "hidden" marker of this key is deleted by its own id. A key that is not there is not an error."""
    client, bucket = _s3(), settings.s3_bucket
    try:
        reply = client.list_object_versions(Bucket=bucket, Prefix=key)
    except Exception as error:
        if _is_s3_error(error, "NotImplemented", "501"):  # a service with no versions at all: a plain delete is complete
            client.delete_object(Bucket=bucket, Key=key)
            return
        raise
    for item in reply.get("Versions", []) + reply.get("DeleteMarkers", []):
        if item["Key"] == key:  # the key has a fixed length, so nothing else can match the prefix; checked anyway
            client.delete_object(Bucket=bucket, Key=key, VersionId=item["VersionId"])


def write(key: str, data: bytes) -> None:
    if settings.storage_backend == "s3":
        _check(key)
        extra = {"IfNoneMatch": "*"} if settings.s3_conditional_write else {}
        try:
            # IfNoneMatch="*" asks the service to refuse the write if the key already exists (never overwrite). Some services
            # (Backblaze B2) do not know the header and drop the connection, so it can be switched off (S3_CONDITIONAL_WRITE=false);
            # the 128 random bits in every key, and a new key for every upload, are then what keeps files from colliding.
            _s3().put_object(Bucket=settings.s3_bucket, Key=key, Body=data, ContentType="image/jpeg", **extra)
        except Exception as error:
            if _is_s3_error(error, "PreconditionFailed", "412"):
                raise FileExistsError(key) from None
            raise
        return
    path = _path(key)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)  # O_EXCL: never overwrite an existing file
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)


def read(key: str) -> bytes:
    if settings.storage_backend == "s3":
        _check(key)
        try:
            return _s3().get_object(Bucket=settings.s3_bucket, Key=key)["Body"].read()
        except Exception as error:
            if _is_s3_error(error, "NoSuchKey", "404", "NotFound"):
                raise FileNotFoundError(key) from None
            raise
    return _path(key).read_bytes()


def delete(key: str) -> None:
    if settings.storage_backend == "s3":
        _check(key)
        _delete_every_version(key)
        return
    try:
        _path(key).unlink()
    except FileNotFoundError:
        pass
