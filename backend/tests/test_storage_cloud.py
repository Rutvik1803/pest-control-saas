"""Photo files in a private cloud bucket (STORAGE_BACKEND=s3) behave exactly like the disk folder.

A stand-in for the bucket (below) lives in memory and raises the same errors the real service would. The one test that
needs a real bucket is a separate manual check (docs/free-deployment.md), because it needs real keys.
"""
import re
from io import BytesIO

import pytest
from botocore.exceptions import ClientError
from PIL import Image

from app import storage
from app.config import Settings, settings
from tests.shop import TODAY

KEY = "7/" + "ab" * 16 + ".jpg"


class FakeBucket:
    """Just the calls the app makes. Records every call so tests can see exactly what was asked of the service. It keeps
    versions the way Backblaze B2 does by default: writing again adds a version, and a plain delete only adds a 'hidden' marker."""

    def __init__(self, versions_supported: bool = True):
        self.versions: dict[tuple[str, str], list[tuple[str, bytes | None]]] = {}  # newest last; data None = a delete marker
        self.calls: list[tuple[str, dict]] = []
        self.fail_with: ClientError | None = None
        self.versions_supported = versions_supported
        self._n = 0

    @property
    def objects(self) -> dict[tuple[str, str], bytes]:
        """What a normal listing would show: files whose newest version is real data."""
        return {where: v[-1][1] for where, v in self.versions.items() if v and v[-1][1] is not None}

    @staticmethod
    def _error(code: str, op: str) -> ClientError:
        return ClientError({"Error": {"Code": code, "Message": "x"}}, op)

    def _begin(self, name: str, kw: dict) -> None:
        self.calls.append((name, kw))
        if self.fail_with:
            raise self.fail_with

    def put_object(self, **kw):
        self._begin("put_object", kw)
        where = (kw["Bucket"], kw["Key"])
        if kw.get("IfNoneMatch") == "*" and where in self.objects:
            raise self._error("PreconditionFailed", "PutObject")
        self._n += 1
        self.versions.setdefault(where, []).append((f"v{self._n}", kw["Body"]))
        return {}

    def get_object(self, **kw):
        self._begin("get_object", kw)
        where = (kw["Bucket"], kw["Key"])
        if where not in self.objects:
            raise self._error("NoSuchKey", "GetObject")
        return {"Body": BytesIO(self.objects[where])}

    def delete_object(self, **kw):
        self._begin("delete_object", kw)
        where = (kw["Bucket"], kw["Key"])
        if "VersionId" in kw:  # deleting one stored version for good
            kept = [v for v in self.versions.get(where, []) if v[0] != kw["VersionId"]]
            if kept:
                self.versions[where] = kept
            else:
                self.versions.pop(where, None)
        elif not self.versions_supported:
            self.versions.pop(where, None)  # a service with no versions: gone
        elif where in self.versions:
            self._n += 1
            self.versions[where].append((f"m{self._n}", None))  # only hidden: every old copy stays stored
        return {}

    def list_object_versions(self, **kw):
        self._begin("list_object_versions", kw)
        if not self.versions_supported:
            raise self._error("NotImplemented", "ListObjectVersions")
        found = [(key, vid, data) for (name, key), items in self.versions.items() if name == kw["Bucket"] and key.startswith(kw["Prefix"]) for vid, data in items]
        return {"Versions": [{"Key": k, "VersionId": v} for k, v, d in found if d is not None],
                "DeleteMarkers": [{"Key": k, "VersionId": v} for k, v, d in found if d is None]}


@pytest.fixture
def bucket(monkeypatch):
    fake = FakeBucket()
    monkeypatch.setattr(settings, "storage_backend", "s3")
    monkeypatch.setattr(settings, "s3_bucket", "test-bucket")
    monkeypatch.setattr(storage, "_s3", lambda: fake)
    return fake


# --- the contract is the same as the disk folder's ---------------------------------------------------------------------------

def test_a_file_can_be_written_read_and_deleted(bucket):
    storage.write(KEY, b"hello")
    assert storage.read(KEY) == b"hello"
    assert bucket.objects == {("test-bucket", KEY): b"hello"}
    storage.delete(KEY)
    assert bucket.objects == {} and bucket.versions == {}  # gone for good, not just hidden


def test_the_service_is_asked_for_exactly_this_and_never_for_public_access(bucket):
    """No ACL, no public flag, no presigned link: the object is private and only the app (with its key) can fetch it."""
    storage.write(KEY, b"x")
    storage.read(KEY)
    storage.delete(KEY)
    names = [name for name, _ in bucket.calls]
    assert names == ["put_object", "get_object", "list_object_versions", "delete_object"]
    put = bucket.calls[0][1]
    assert set(put) == {"Bucket", "Key", "Body", "ContentType", "IfNoneMatch"} and put["IfNoneMatch"] == "*"
    assert put["ContentType"] == "image/jpeg" and put["Bucket"] == "test-bucket"
    for _, kw in bucket.calls:
        assert not ({"ACL", "GrantRead", "GrantFullControl"} & set(kw))


@pytest.mark.parametrize("bad", ["../x.jpg", "1/../../x.jpg", "/etc/passwd", "1/abc.jpg", "1/" + "g" * 32 + ".jpg",
                                 "a/" + "0" * 32 + ".jpg", "1/" + "0" * 32 + ".jpg/../x", "", "1/" + "0" * 32 + ".jpg\n"])
def test_a_bad_key_is_refused_before_the_service_is_even_asked(bucket, bad):
    for call in (lambda: storage.read(bad), lambda: storage.write(bad, b"x"), lambda: storage.delete(bad)):
        with pytest.raises(ValueError):
            call()
    assert bucket.calls == []


def test_a_file_is_never_overwritten(bucket):
    storage.write(KEY, b"first")
    with pytest.raises(FileExistsError):
        storage.write(KEY, b"second")
    assert storage.read(KEY) == b"first"


def test_a_missing_file_is_a_file_not_found_and_deleting_it_is_fine(bucket):
    with pytest.raises(FileNotFoundError):
        storage.read(KEY)
    storage.delete(KEY)  # no error


def test_other_errors_are_not_mistaken_for_a_missing_file(bucket):
    """A wrong key or an outage must stay an error. Calling it 'file missing' would hide the problem and answer 404."""
    for code in ("AccessDenied", "InternalError", "SlowDown"):
        bucket.fail_with = FakeBucket._error(code, "Op")
        with pytest.raises(ClientError):
            storage.read(KEY)
        with pytest.raises(ClientError):
            storage.write(KEY, b"x")
        with pytest.raises(ClientError):
            storage.delete(KEY)


def test_new_keys_look_the_same_for_both_backends(bucket):
    key = storage.new_key(12)
    assert re.fullmatch(r"12/[0-9a-f]{32}\.jpg", key) and key != storage.new_key(12)


# --- deleting for good, and the write condition ---------------------------------------------------------------------------------

def test_a_delete_removes_every_old_version_and_marker_not_just_hides_the_file(bucket, monkeypatch):
    """On a bucket that keeps versions (Backblaze B2 by default) a plain delete only hides the file."""
    monkeypatch.setattr(settings, "s3_conditional_write", False)  # lets the same key be written twice, to make two versions
    storage.write(KEY, b"one")
    storage.write(KEY, b"two")
    bucket.delete_object(Bucket="test-bucket", Key=KEY)  # someone hid it the plain way: 2 versions + 1 marker remain stored
    assert len(bucket.versions[("test-bucket", KEY)]) == 3 and bucket.objects == {}
    bucket.calls.clear()
    storage.delete(KEY)
    assert bucket.versions == {}
    deletes = [kw for name, kw in bucket.calls if name == "delete_object"]
    assert len(deletes) == 3 and all(kw["Key"] == KEY and kw["VersionId"] for kw in deletes)


def test_deleting_one_file_never_touches_another(bucket):
    other = "7/" + "cd" * 16 + ".jpg"
    storage.write(KEY, b"mine")
    storage.write(other, b"theirs")
    storage.delete(KEY)
    assert bucket.objects == {("test-bucket", other): b"theirs"}


def test_a_service_with_no_versions_gets_a_plain_delete(monkeypatch):
    fake = FakeBucket(versions_supported=False)
    monkeypatch.setattr(settings, "storage_backend", "s3")
    monkeypatch.setattr(settings, "s3_bucket", "test-bucket")
    monkeypatch.setattr(storage, "_s3", lambda: fake)
    storage.write(KEY, b"x")
    storage.delete(KEY)
    assert fake.versions == {}
    assert [name for name, _ in fake.calls] == ["put_object", "list_object_versions", "delete_object"]
    assert "VersionId" not in fake.calls[-1][1]


def test_the_never_overwrite_header_can_be_switched_off_for_a_service_that_refuses_it(bucket, monkeypatch):
    monkeypatch.setattr(settings, "s3_conditional_write", False)
    storage.write(KEY, b"x")
    put = bucket.calls[0][1]
    assert set(put) == {"Bucket", "Key", "Body", "ContentType"} and "IfNoneMatch" not in put


# --- settings ----------------------------------------------------------------------------------------------------------------

def test_the_cloud_backend_refuses_to_start_without_its_settings():
    with pytest.raises(ValueError) as problem:
        Settings(storage_backend="s3", s3_bucket="b", _env_file=None)
    assert "S3_ACCESS_KEY_ID" in str(problem.value) and "S3_SECRET_ACCESS_KEY" in str(problem.value)
    assert Settings(storage_backend="disk", _env_file=None).storage_backend == "disk"                # the default needs nothing


def test_the_secret_key_never_appears_when_settings_are_printed_or_in_an_error():
    secret = "SUPER-SECRET-VALUE-123"
    ok = Settings(storage_backend="s3", s3_bucket="b", s3_access_key_id="id", s3_secret_access_key=secret, _env_file=None)
    assert secret not in repr(ok) and secret not in str(ok) and secret not in ok.model_dump_json()
    with pytest.raises(ValueError) as problem:
        Settings(storage_backend="s3", s3_access_key_id="id", s3_secret_access_key=secret, _env_file=None)  # bucket missing
    assert secret not in str(problem.value)


# --- through the whole app ---------------------------------------------------------------------------------------------------

pytestmark_db = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def make_jpeg():
    buffer = BytesIO()
    Image.new("RGB", (80, 60), (200, 30, 30)).save(buffer, format="JPEG")
    return buffer.getvalue()


def add_photo(shop, tech, job):
    response = tech["client"].post(f"/my/jobs/{job['id']}/photos", files={"file": ("p.jpg", make_jpeg(), "image/jpeg")})
    assert response.status_code == 201, response.text
    return response.json()


@pytestmark_db
def test_a_photo_goes_to_the_bucket_comes_back_through_the_app_and_is_deleted_from_it(shop, bucket):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = add_photo(shop, tech, job)
    [(name, key)] = list(bucket.objects)
    assert name == "test-bucket" and re.fullmatch(rf"{shop.business}/[0-9a-f]{{32}}\.jpg", key)
    download = shop.boss.get(photo["url"])
    assert download.status_code == 200 and Image.open(BytesIO(download.content)).size == (80, 60)
    assert download.headers["cache-control"] == "private, no-store"
    assert shop.boss.delete(photo["url"]).status_code == 204
    assert bucket.objects == {} and bucket.versions == {}


@pytestmark_db
def test_a_photo_the_bucket_has_lost_answers_404_not_a_crash(shop, bucket):
    tech = shop.technician()
    photo = add_photo(shop, tech, shop.job(tech=tech, day=TODAY()))
    bucket.versions.clear()
    response = shop.boss.get(photo["url"])
    assert response.status_code == 404 and response.json()["detail"] == "The photo file is missing."


@pytestmark_db
def test_when_the_bucket_is_down_the_upload_fails_and_no_row_is_left_pointing_at_nothing(shop, bucket, world):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    bucket.fail_with = FakeBucket._error("InternalError", "PutObject")
    with pytest.raises(ClientError):  # the test client re-raises what the server turns into a plain 500
        add_photo(shop, tech, job)
    assert shop.boss.get(f"/jobs/{job['id']}/photos").json() == []
    bucket.fail_with = None
    assert bucket.objects == {}
    add_photo(shop, tech, job)  # and it works again once the bucket is back


@pytestmark_db
def test_erasing_a_customer_removes_their_photos_from_the_bucket_too(shop, bucket):
    tech = shop.technician()
    add_photo(shop, tech, shop.job(tech=tech, day=TODAY()))
    other = shop.job(tech=tech, day=TODAY())
    add_photo(shop, tech, other)
    assert len(bucket.objects) == 2
    response = shop.boss.post(f"/customers/{shop.customer}/erase", json={"confirm": "ERASE"})
    assert response.status_code == 200, response.text
    assert bucket.objects == {} and bucket.versions == {}  # not merely hidden: an erased customer's photos are not kept
