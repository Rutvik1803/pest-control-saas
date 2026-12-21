"""Photos on jobs: safe handling of uploaded files, private storage, and who may see what."""
import re
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import storage
from app.config import settings
from app.images import BadImage, process
from app.main import app
from tests.shop import Shop, TODAY, TOMORROW

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


@pytest.fixture(autouse=True)
def private_folder(tmp_path, monkeypatch):
    """Every test stores photos in its own throwaway folder."""
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "uploads"))
    return tmp_path / "uploads"


def make_image(fmt="JPEG", size=(80, 60), color=(200, 30, 30), mode="RGB", **save):
    buffer = BytesIO()
    Image.new(mode, size, color).save(buffer, format=fmt, **save)
    return buffer.getvalue()


def upload(client, job_id, data, path="jobs", name="photo.jpg", content_type="image/jpeg", **kw):
    return client.post(f"/{path}/{job_id}/photos", files={"file": (name, data, content_type)}, **kw)


def mine(tech, job_id, data, **kw):
    return upload(tech["client"], job_id, data, path="my/jobs", **kw)


def stored_files(folder: Path):
    return sorted(p for p in folder.rglob("*") if p.is_file()) if folder.exists() else []


# --- uploading and the file we keep ---------------------------------------------------------------------------------------------

def test_a_technician_adds_a_photo_to_their_own_job_and_everyone_allowed_can_see_it(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    response = mine(tech, job["id"], make_image())
    assert response.status_code == 201
    photo = response.json()
    assert photo["job_id"] == job["id"] and (photo["width"], photo["height"]) == (80, 60) and photo["url"] == f"/photos/{photo['id']}"
    assert photo["uploaded_by_name"] and photo["size_bytes"] > 0
    [file] = stored_files(private_folder)
    assert re.fullmatch(r"\d+/[0-9a-f]{32}\.jpg", str(file.relative_to(private_folder)))            # a random name, never the uploader's
    assert [p["id"] for p in shop.boss.get(f"/jobs/{job['id']}/photos").json()] == [photo["id"]]
    assert [p["id"] for p in tech["client"].get(f"/my/jobs/{job['id']}/photos").json()] == [photo["id"]]
    download = shop.boss.get(photo["url"])
    assert download.status_code == 200 and download.headers["content-type"] == "image/jpeg"
    assert Image.open(BytesIO(download.content)).size == (80, 60)


def test_the_office_can_add_photos_to_any_scheduled_or_completed_job_and_technicians_can_after_completion(shop):
    tech = shop.technician()
    scheduled = shop.job(tech=tech, day=TOMORROW())
    completed = shop.completed_job(tech=tech)
    assert upload(shop.boss, scheduled["id"], make_image()).status_code == 201
    assert upload(shop.staff(), completed["id"], make_image()).status_code == 201
    assert mine(tech, completed["id"], make_image()).status_code == 201                              # an "after" photo


@pytest.mark.parametrize("make", ["quoted", "cancelled"])
def test_photos_cannot_go_on_a_quoted_or_cancelled_job(shop, make):
    job = shop.job() if make == "quoted" else shop.job(tech=shop.technician(), day=TOMORROW())
    if make == "cancelled":
        shop.boss.post(f"/jobs/{job['id']}/cancel")
    response = upload(shop.boss, job["id"], make_image())
    assert response.status_code == 409 and "scheduled or completed" in response.json()["detail"]


def test_what_we_keep_is_a_fresh_jpeg_whatever_was_sent(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    for fmt, mode, color in (("PNG", "RGBA", (10, 200, 10, 0)), ("WEBP", "RGB", (0, 0, 255)), ("PNG", "RGB", (5, 5, 5)), ("JPEG", "RGB", (9, 9, 9))):
        response = mine(tech, job["id"], make_image(fmt, mode=mode, color=color), name=f"x.{fmt.lower()}", content_type=f"image/{fmt.lower()}")
        assert response.status_code == 201, (fmt, response.text)
        assert Image.open(BytesIO(shop.boss.get(response.json()["url"]).content)).format == "JPEG"


def test_hidden_data_is_removed_and_the_rotation_is_applied(shop):
    """Phones put GPS and descriptions in EXIF and rotate with a flag. We keep the picture, not the secrets."""
    image = Image.new("RGB", (40, 20), (200, 30, 30))
    exif = image.getexif()
    exif[0x010E] = "SECRET-DESCRIPTION-GPS-HOME-ADDRESS"
    exif[0x0131] = "SECRET-SOFTWARE"
    exif[0x0112] = 6                                                      # "rotate 90 degrees"
    buffer = BytesIO()
    image.save(buffer, format="JPEG", exif=exif)
    original = buffer.getvalue()
    assert b"SECRET-DESCRIPTION" in original                              # the input really contains it
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    saved = shop.boss.get(mine(tech, job["id"], original).json()["url"]).content
    assert b"SECRET" not in saved and len(Image.open(BytesIO(saved)).getexif()) == 0
    assert Image.open(BytesIO(saved)).size == (20, 40)                    # rotated for real: 40x20 became 20x40


def test_a_big_photo_is_scaled_down_to_a_sensible_size(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image(size=(3000, 1500))).json()
    assert (photo["width"], photo["height"]) == (2000, 1000)


def test_something_hidden_after_the_image_does_not_survive(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    sneaky = make_image() + b"<script>alert('stored xss')</script>PK\x03\x04hidden archive"
    assert mine(tech, job["id"], sneaky).status_code == 201
    [file] = stored_files(private_folder)
    assert b"<script>" not in file.read_bytes() and b"hidden archive" not in file.read_bytes()


# --- files that are not photos -------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("name, content_type, data", [
    ("empty.jpg", "image/jpeg", b""),
    ("notes.jpg", "image/jpeg", b"this is just text pretending to be a photo"),
    ("page.jpg", "image/jpeg", b"<html><script>alert(1)</script></html>"),
    ("logo.jpg", "image/jpeg", b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    ("doc.jpg", "image/jpeg", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"),
    ("archive.jpg", "image/jpeg", b"PK\x03\x04" + b"\x00" * 100),
    ("anim.jpg", "image/jpeg", None),                      # a GIF: an image, but not an allowed kind
    ("cut.jpg", "image/jpeg", "TRUNCATED"),                # a real JPEG cut off halfway
    ("noise.jpg", "image/jpeg", bytes(range(256)) * 40),
    ("bomb.png", "image/png", "BOMB"),                     # tiny file, enormous picture
])
def test_files_that_are_not_valid_photos_are_refused_and_nothing_is_stored(shop, private_folder, name, content_type, data):
    if data is None:
        data = make_image("GIF")
    elif data == "TRUNCATED":
        whole = make_image(size=(400, 400))
        data = whole[: len(whole) // 2]
    elif data == "BOMB":
        data = make_image("PNG", size=(7000, 7000))        # 49 million pixels: over our limit, yet only a few KB
        assert len(data) < 1_000_000
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    response = mine(tech, job["id"], data, name=name, content_type=content_type)
    assert response.status_code == 422, response.text
    assert stored_files(private_folder) == [] and shop.boss.get(f"/jobs/{job['id']}/photos").json() == []


def test_the_claimed_type_and_file_name_do_not_matter_only_the_content(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert mine(tech, job["id"], make_image("PNG"), name="holiday.exe", content_type="application/octet-stream").status_code == 201
    assert mine(tech, job["id"], b"not a photo", name="real.jpg", content_type="image/jpeg").status_code == 422


def test_a_dangerous_file_name_has_no_effect(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    for name in ("../../../etc/passwd.jpg", "..\\..\\windows\\system32\\x.jpg", "/absolute/path.jpg", "a\u0000b.jpg", "x" * 500 + ".jpg"):
        assert mine(tech, job["id"], make_image(), name=name).status_code in (201, 422)
    for file in stored_files(private_folder):
        assert private_folder in file.resolve().parents and re.fullmatch(r"[0-9a-f]{32}\.jpg", file.name)
    assert not (private_folder.parent / "etc").exists()


def test_the_wrong_kind_of_request_is_refused(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    assert tech["client"].post(f"/my/jobs/{job['id']}/photos", json={"file": "x"}).status_code == 422
    assert tech["client"].post(f"/my/jobs/{job['id']}/photos", files={"wrong_field": ("a.jpg", make_image(), "image/jpeg")}).status_code == 422
    assert tech["client"].post(f"/my/jobs/{job['id']}/photos").status_code == 422


def test_the_size_limit_and_the_per_job_limit(shop, monkeypatch):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    monkeypatch.setattr(settings, "max_photo_bytes", 1000)
    too_big = mine(tech, job["id"], make_image(size=(300, 300), color=(1, 2, 3)) + b"\x00" * 2000)
    assert too_big.status_code in (413, 422)
    monkeypatch.setattr(settings, "max_photo_bytes", 8_000_000)
    monkeypatch.setattr(settings, "max_photos_per_job", 2)
    assert [mine(tech, job["id"], make_image()).status_code for _ in range(3)] == [201, 201, 409]
    assert len(shop.boss.get(f"/jobs/{job['id']}/photos").json()) == 2


def test_the_image_function_directly():
    jpeg, width, height = process(make_image("PNG", size=(30, 10)))
    assert (width, height) == (30, 10) and jpeg[:2] == b"\xff\xd8"
    for bad in (b"", b"abc", make_image("GIF")):
        with pytest.raises(BadImage):
            process(bad)


# --- who may see what --------------------------------------------------------------------------------------------------------------------

def test_a_technician_cannot_touch_jobs_that_are_not_theirs(shop):
    a, b = shop.technician(), shop.technician()
    theirs = shop.job(tech=b, day=TODAY())
    photo = upload(shop.boss, theirs["id"], make_image()).json()
    assert mine(a, theirs["id"], make_image()).status_code == 404
    assert a["client"].get(f"/my/jobs/{theirs['id']}/photos").status_code == 404
    assert a["client"].get(photo["url"]).status_code == 404                                     # and cannot download it either
    assert b["client"].get(photo["url"]).status_code == 200


def test_a_job_or_photo_in_another_business_looks_exactly_like_one_that_does_not_exist(shop, world):
    rival = Shop(world)
    job = shop.job(tech=shop.technician(), day=TODAY())
    photo = upload(shop.boss, job["id"], make_image()).json()
    missing_job = upload(rival.boss, 999999999, make_image())
    for probe in (upload(rival.boss, job["id"], make_image()), rival.boss.get(f"/jobs/{job['id']}/photos")):
        assert probe.status_code == 404 and probe.json() == {"detail": "Job not found."}
    assert missing_job.status_code == 404
    for probe in (rival.boss.get(photo["url"]), rival.boss.delete(photo["url"])):
        assert probe.status_code == 404 and probe.json() == {"detail": "Photo not found."}
    assert shop.boss.get(photo["url"]).status_code == 200                                        # untouched
    tech_rival = rival.technician()
    assert tech_rival["client"].get(photo["url"]).status_code == 404


def test_technicians_cannot_use_the_office_photo_endpoints_or_delete(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    assert upload(tech["client"], job["id"], make_image()).status_code == 403
    assert tech["client"].get(f"/jobs/{job['id']}/photos").status_code == 403
    assert tech["client"].delete(photo["url"]).status_code == 403
    assert shop.technician()["client"].post(f"/my/jobs/{job['id']}/photos", files={"file": ("a.jpg", make_image(), "image/jpeg")}).status_code == 404
    office = shop.boss
    assert office.post(f"/my/jobs/{job['id']}/photos", files={"file": ("a.jpg", make_image(), "image/jpeg")}).status_code == 403
    assert office.get(f"/my/jobs/{job['id']}/photos").status_code == 403


def test_a_photo_always_needs_a_login():
    anonymous = TestClient(app)
    assert anonymous.get("/photos/1").status_code == 401 and anonymous.delete("/photos/1").status_code == 401
    assert anonymous.get("/jobs/1/photos").status_code == 401 and anonymous.get("/my/jobs/1/photos").status_code == 401
    assert anonymous.post("/jobs/1/photos", files={"file": ("a.jpg", make_image(), "image/jpeg")}).status_code == 401
    assert anonymous.post("/my/jobs/1/photos", files={"file": ("a.jpg", make_image(), "image/jpeg")}).status_code == 401


def test_a_deactivated_technician_loses_access_at_once(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    shop.boss.post(f"/users/{tech['id']}/deactivate")
    assert tech["client"].get(photo["url"]).status_code == 401


def test_the_download_is_sent_safely(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    headers = shop.boss.get(mine(tech, job["id"], make_image()).json()["url"]).headers
    assert headers["cache-control"] == "private, no-store" and headers["x-content-type-options"] == "nosniff"
    assert headers["content-disposition"].startswith("inline; filename=\"photo-") and "sandbox" in headers["content-security-policy"]


# --- deleting, and the record ------------------------------------------------------------------------------------------------------------

def test_deleting_removes_the_row_and_the_file_for_good(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    assert len(stored_files(private_folder)) == 1
    assert shop.staff().delete(photo["url"]).status_code == 204
    assert stored_files(private_folder) == [] and shop.boss.get(photo["url"]).status_code == 404
    assert shop.boss.delete(photo["url"]).status_code == 404 and shop.boss.get(f"/jobs/{job['id']}/photos").json() == []


def test_a_photo_whose_file_has_gone_missing_is_a_clean_404(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    stored_files(private_folder)[0].unlink()
    assert shop.boss.get(photo["url"]).status_code == 404


def test_every_upload_and_delete_is_recorded_without_the_file(shop, owner):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    shop.boss.delete(photo["url"])
    rows = owner.execute("SELECT action, entity, entity_id, detail FROM audit_log WHERE business_id = %s AND entity = 'photo' ORDER BY id", (shop.business,)).fetchall()
    assert rows == [("photo_added", "photo", photo["id"], {"job": job["id"]}), ("photo_deleted", "photo", photo["id"], {"job": job["id"]})]


def test_changes_from_a_foreign_origin_are_refused(shop):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    photo = mine(tech, job["id"], make_image()).json()
    evil = {"Origin": "https://evil.example"}
    assert mine(tech, job["id"], make_image(), headers=evil).status_code == 403
    assert upload(shop.boss, job["id"], make_image(), headers=evil).status_code == 403
    assert shop.boss.delete(photo["url"], headers=evil).status_code == 403
    assert shop.boss.get(photo["url"]).status_code == 200


@pytest.mark.parametrize("bad", ["abc", "0", "-1", "99999999999999999999"])
def test_bad_ids_are_rejected_cleanly(shop, bad):
    assert shop.boss.get(f"/photos/{bad}").status_code == 422 and shop.boss.delete(f"/photos/{bad}").status_code == 422
    assert shop.boss.get(f"/jobs/{bad}/photos").status_code == 422


def test_two_uploads_of_the_same_picture_get_different_unguessable_names(shop, private_folder):
    tech = shop.technician()
    job = shop.job(tech=tech, day=TODAY())
    same = make_image()
    mine(tech, job["id"], same)
    mine(tech, job["id"], same)
    names = {p.name for p in stored_files(private_folder)}
    assert len(names) == 2


def test_a_storage_key_can_never_point_outside_the_folder(private_folder):
    for bad in ("../x.jpg", "1/../../x.jpg", "/etc/passwd", "1/abc.jpg", "1/" + "g" * 32 + ".jpg", "a/" + "0" * 32 + ".jpg", "1/" + "0" * 32 + ".jpg/../x"):
        with pytest.raises(ValueError):
            storage.read(bad)
        with pytest.raises(ValueError):
            storage.write(bad, b"x")
    key = storage.new_key(7)
    storage.write(key, b"hello")
    assert storage.read(key) == b"hello"
    with pytest.raises(FileExistsError):
        storage.write(key, b"overwrite")                                                            # never overwrites an existing file


def test_row_level_security_alone_still_protects_photo_rows(shop, world):
    from sqlalchemy import text

    from app.db import get_engine

    rival = Shop(world)
    upload(shop.boss, shop.job(tech=shop.technician(), day=TODAY())["id"], make_image())
    upload(rival.boss, rival.job(tech=rival.technician(), day=TODAY())["id"], make_image())
    with get_engine().begin() as conn:
        conn.execute(text("SELECT set_config('app.business_id', :b, true)"), {"b": str(shop.business)})
        assert conn.execute(text("SELECT count(*) FROM job_photos")).scalar_one() == 1
