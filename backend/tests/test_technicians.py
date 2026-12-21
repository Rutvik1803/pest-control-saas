"""The office's list of technicians to give jobs to: names only, never pay, never another business's people."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import PASSWORD
from tests.shop import Shop

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def names(response):
    assert response.status_code == 200, response.text
    return [t["name"] for t in response.json()]


def test_the_owner_and_staff_see_the_active_technicians_a_to_z_as_id_and_name_only(shop):
    # Created in an order that is neither A to Z nor Z to A, so only real alphabetical sorting gives the expected list.
    shop.boss.post("/users", json={"name": "Mehul", "phone": "9000000010", "password": PASSWORD, "role": "technician", "job_cut": "600.00"})
    shop.boss.post("/users", json={"name": "Zubin", "phone": "9000000011", "password": PASSWORD, "role": "technician", "job_cut": "700.00"})
    shop.boss.post("/users", json={"name": "Anil", "phone": "9000000012", "password": PASSWORD, "role": "technician", "job_cut": "450.00"})
    staff = shop.staff()
    for client in (shop.boss, staff):
        r = client.get("/technicians")
        assert [t["name"] for t in r.json()] == ["Anil", "Mehul", "Zubin"]
        assert all(set(t) == {"id", "name"} for t in r.json())          # exactly these two fields: no phone, no pay
        assert "450" not in r.text and "700" not in r.text and "9000000011" not in r.text


def test_only_technicians_are_listed_not_the_owner_or_staff(shop):
    tech = shop.technician()
    shop.staff()                                                         # a staff member exists in the business too
    listed = [t["id"] for t in shop.boss.get("/technicians").json()]
    assert listed == [tech["id"]]                                        # not the owner, not the staff member


def test_a_technician_who_was_deactivated_disappears_and_comes_back_when_reactivated(shop):
    tech = shop.technician()
    assert len(shop.boss.get("/technicians").json()) == 1
    assert shop.boss.post(f"/users/{tech['id']}/deactivate").status_code == 200
    assert shop.boss.get("/technicians").json() == []
    assert shop.boss.post(f"/users/{tech['id']}/reactivate").status_code == 200
    assert len(shop.boss.get("/technicians").json()) == 1


def test_another_businesss_technicians_are_never_listed(world, shop):
    mine = shop.technician()
    other = Shop(world)
    theirs = other.technician()
    assert [t["id"] for t in shop.boss.get("/technicians").json()] == [mine["id"]]
    assert [t["id"] for t in other.boss.get("/technicians").json()] == [theirs["id"]]


def test_a_technician_cannot_use_it_and_nobody_signed_out_can_either(shop):
    tech = shop.technician()
    assert tech["client"].get("/technicians").status_code == 403
    assert TestClient(app).get("/technicians").status_code == 401


def test_the_pay_stays_off_the_office_list_but_is_still_available_to_the_owner_on_the_team_list(shop):
    shop.technician("612.50")
    assert "612.50" not in shop.staff().get("/technicians").text
    assert shop.staff().get("/users").status_code == 403                 # staff still cannot open the full team list
    assert "612.50" in shop.boss.get("/users").text                     # the owner's list is unchanged


def test_extra_query_text_changes_nothing_and_does_not_crash(shop):
    shop.technician()
    r = shop.boss.get("/technicians", params={"role": "owner", "q": "'; DROP TABLE users; --", "limit": "-1"})
    assert r.status_code == 200 and len(r.json()) == 1
