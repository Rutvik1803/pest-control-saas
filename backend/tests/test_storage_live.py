"""OPT-IN check against a REAL photo bucket. Skipped unless you switch it on, so normal runs and CI never touch a bucket.

    cd backend
    set -a; source ~/photos.env; set +a          # the bucket's settings (S3_BUCKET, S3_ENDPOINT_URL, keys...)
    RUN_LIVE_STORAGE_TEST=1 .venv/bin/python -m pytest tests/test_storage_live.py -q

It writes only under made-up business ids and deletes everything it made. Use a bucket meant for testing, or the real one
while it is still empty. The fake-bucket tests (test_storage_cloud.py) check our own logic; this checks the real service:
that it refuses to overwrite, that a stranger cannot read a photo, and that the whole app works with it.
"""
import json
import os
import time
import urllib.error
import urllib.request
from io import BytesIO

import pytest
from PIL import Image

from app import storage
from app.config import settings
from tests.shop import TODAY

pytestmark = pytest.mark.skipif(not os.environ.get("RUN_LIVE_STORAGE_TEST"), reason="opt-in: needs a real bucket, see the top of this file")
FAKE_BUSINESS = 999_999_999


@pytest.fixture
def live(monkeypatch):
    assert settings.s3_bucket and settings.s3_access_key_id and settings.s3_secret_access_key, "load the bucket settings first"
    monkeypatch.setattr(settings, "storage_backend", "s3")
    storage._s3.cache_clear()
    yield
    storage._s3.cache_clear()


def leftovers(prefix: str) -> list[str]:
    """Every stored copy under this prefix: current files, old versions and 'hidden' markers (a normal listing misses the last two)."""
    reply = storage._s3().list_object_versions(Bucket=settings.s3_bucket, Prefix=prefix)
    return [item["Key"] for item in reply.get("Versions", []) + reply.get("DeleteMarkers", [])]


def test_the_real_bucket_keeps_the_same_rules_as_the_disk_folder(live):
    key = storage.new_key(FAKE_BUSINESS)
    try:
        storage.write(key, b"first")
        assert storage.read(key) == b"first"

        if settings.s3_conditional_write:
            with pytest.raises(FileExistsError):
                storage.write(key, b"second")
            assert storage.read(key) == b"first", "the service replaced an existing file: 'never overwrite' is not honoured"
        else:  # a service that cannot refuse (Backblaze B2): make a second version on purpose, to prove delete removes ALL of them
            storage.write(key, b"second")
            assert storage.read(key) == b"second" and len(leftovers(f"{FAKE_BUSINESS}/")) >= 2

        missing = storage.new_key(FAKE_BUSINESS)
        with pytest.raises(FileNotFoundError):
            storage.read(missing)
        storage.delete(missing)  # deleting what is not there is fine

        storage.delete(key)
        with pytest.raises(FileNotFoundError):
            storage.read(key)
        storage.delete(key)  # and twice is fine
    finally:
        storage.delete(key)
    assert leftovers(f"{FAKE_BUSINESS}/") == []


def test_a_stranger_cannot_read_a_photo_and_the_bucket_is_private(live):
    key = storage.new_key(FAKE_BUSINESS)
    host = settings.s3_endpoint_url.split("//", 1)[1]
    try:
        storage.write(key, b"private bytes")
        for url in (f"https://{host}/{settings.s3_bucket}/{key}", f"https://{settings.s3_bucket}.{host}/{key}"):
            try:
                with urllib.request.urlopen(url, timeout=20) as reply:
                    pytest.fail(f"a visitor with no key got the file ({reply.status}) from {url.split('/')[2]}")
            except urllib.error.HTTPError as refused:
                assert refused.code in (400, 401, 403, 404), refused.code  # anything but the file
    finally:
        storage.delete(key)


def test_the_bucket_type_is_private_according_to_the_service(live):
    """Asks the service itself (Backblaze's own API) how the bucket is set, so a switch to public would be noticed."""
    import base64

    token = base64.b64encode(f"{settings.s3_access_key_id}:{settings.s3_secret_access_key.get_secret_value()}".encode()).decode()
    request = urllib.request.Request("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", headers={"Authorization": f"Basic {token}"})
    with urllib.request.urlopen(request, timeout=30) as reply:
        auth = json.load(reply)
    api = auth["apiInfo"]["storageApi"]
    body = json.dumps({"accountId": auth["accountId"], "bucketId": api["bucketId"]}).encode()
    listing = urllib.request.Request(api["apiUrl"] + "/b2api/v3/b2_list_buckets", data=body, headers={"Authorization": auth["authorizationToken"]})
    with urllib.request.urlopen(listing, timeout=30) as reply:
        [bucket] = json.load(reply)["buckets"]
    assert bucket["bucketName"] == settings.s3_bucket and bucket["bucketType"] == "allPrivate"


def test_a_photo_sized_file_is_quick_enough(live):
    key = storage.new_key(FAKE_BUSINESS)
    data = os.urandom(2_000_000)  # the phone shrinks photos, so 2 MB is a generous size
    try:
        started = time.time()
        storage.write(key, data)
        wrote = time.time() - started
        started = time.time()
        assert storage.read(key) == data
        read = time.time() - started
        print(f"\n2 MB write {wrote:.1f}s, read {read:.1f}s")
        assert wrote < 20 and read < 20
    finally:
        storage.delete(key)


@pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")
def test_the_whole_app_works_with_the_real_bucket(shop, live):
    buffer = BytesIO()
    Image.new("RGB", (80, 60), (200, 30, 30)).save(buffer, format="JPEG")
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    try:
        added = tech["client"].post(f"/my/jobs/{job['id']}/photos", files={"file": ("p.jpg", buffer.getvalue(), "image/jpeg")})
        assert added.status_code == 201, added.text
        assert len(leftovers(f"{shop.business}/")) == 1
        seen = shop.boss.get(added.json()["url"])
        assert seen.status_code == 200 and Image.open(BytesIO(seen.content)).size == (80, 60)
        assert shop.boss.delete(added.json()["url"]).status_code == 204
        assert leftovers(f"{shop.business}/") == []

        again = tech["client"].post(f"/my/jobs/{job['id']}/photos", files={"file": ("p.jpg", buffer.getvalue(), "image/jpeg")})
        assert again.status_code == 201
        assert shop.boss.post(f"/customers/{shop.customer}/erase", json={"confirm": "ERASE"}).status_code == 200
        assert leftovers(f"{shop.business}/") == []  # erasing a customer removes their photos from the real bucket too
    finally:
        for key in leftovers(f"{shop.business}/"):
            storage.delete(key)
