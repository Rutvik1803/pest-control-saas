"""A ready-made business for tests: an owner, a customer, two services, and technicians, all created through the API."""
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.timeutil import today_local
from tests.helpers import PASSWORD, logged_in, random_phone

TOMORROW = lambda: (today_local() + timedelta(days=1)).isoformat()  # noqa: E731
TODAY = lambda: today_local().isoformat()  # noqa: E731


def add_months(day: date, months: int) -> date:
    """Calendar month arithmetic, the way a person counts a warranty (31 Jan + 1 month = 28/29 Feb)."""
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    for last in (31, 30, 29, 28):
        try:
            return date(year, month, min(day.day, last))
        except ValueError:
            continue
    raise AssertionError


class Shop:
    """One business with an owner, a customer, two services, and technicians, all created through the API."""

    def __init__(self, world):
        self.world = world
        self.boss, self.owner_user, self.business = logged_in(world)
        self.customer = self.boss.post("/customers", json={
            "name": "Mehul Shah", "phone": "9876543210", "address": "12 Shyamal Society", "area": "Satellite",
            "notes": "PRIVATE: owner's note about the customer"}).json()["id"]
        self.drilling = self.service("Drilling", "2.50", 24)
        self.gel = self.service("Gel", "0.80", 0)

    def service(self, name, rate, warranty):
        r = self.boss.post("/services", json={"name": name, "pest_type": "cockroach", "rate_per_sqft": rate,
                                              "warranty_months": warranty})
        assert r.status_code == 201, r.text
        return r.json()["id"]

    @property
    def today(self):
        return TODAY()

    def technician(self, cut="500.00"):
        phone = random_phone()
        r = self.boss.post("/users", json={"name": f"Tech {phone[-3:]}", "phone": phone, "password": PASSWORD,
                                           "role": "technician", "job_cut": cut})
        assert r.status_code == 201, r.text
        client = TestClient(app)
        assert client.post("/auth/login", json={"phone": phone, "password": PASSWORD}).status_code == 200
        return {"id": r.json()["id"], "client": client}

    def staff(self):
        client, _, _ = logged_in(self.world, self.business, role="staff")
        return client

    def job(self, tech=None, day=None, lines=None, client=None, **extra):
        body = {"customer_id": self.customer,
                "lines": lines or [{"service_id": self.drilling, "area_sqft": "1200"}], **extra}
        if tech is not None:
            body["technician_id"] = tech["id"] if isinstance(tech, dict) else tech
        if day is not None:
            body["scheduled_date"] = day
        r = (client or self.boss).post("/jobs", json=body)
        assert r.status_code == 201, r.text
        return r.json()

    def completed_job(self, tech=None, **extra):
        """A job that the technician has finished, so it can be invoiced. Returns the job as the owner sees it."""
        tech = tech or self.technician()
        job = self.job(tech=tech, day=TODAY(), **extra)
        assert tech["client"].post(f"/my/jobs/{job['id']}/complete", json={}).status_code == 200
        return self.boss.get(f"/jobs/{job['id']}").json()
