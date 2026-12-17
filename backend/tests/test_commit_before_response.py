"""A response must never be sent before the change it reports has been saved.

FastAPI's TestClient waits for all clean-up to finish, so it can't see this problem. This test runs
a REAL server and checks the database the instant the response arrives. Before the fix, the API said
"201 Created" and the row appeared a moment later, and sometimes (if the commit failed) never.
"""
import threading
import time

import httpx
import pytest
import uvicorn

from app.config import settings
from app.main import app
from tests.helpers import PASSWORD, random_phone

pytestmark = pytest.mark.skipif(
    not (settings.database_url and settings.migration_database_url),
    reason="database is not configured (see backend/.env.example)",
)

PORT = 8767


@pytest.fixture
def live_server():
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=PORT, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    assert server.started, "test server did not start"
    yield f"http://127.0.0.1:{PORT}"
    server.should_exit = True
    thread.join(timeout=10)


def test_a_saved_change_is_already_in_the_database_when_the_response_arrives(live_server, world, owner):
    business = world.business()
    boss = world.user(business)
    with httpx.Client(base_url=live_server, timeout=20) as client:
        assert client.post("/auth/login", json={"phone": boss["phone"], "password": PASSWORD}).status_code == 200

        missing = []
        for i in range(40):
            response = client.post("/customers", json={"name": f"Race {i}", "phone": random_phone()})
            assert response.status_code == 201
            found = owner.execute("SELECT count(*) FROM customers WHERE id = %s", (response.json()["id"],)).fetchone()[0]
            if found != 1:
                missing.append(i)
        assert missing == [], f"responses were sent before the data was saved (requests {missing})"

        # The same rule for a change that must take effect at once: switching someone off.
        member = client.post("/users", json={"name": "T", "phone": random_phone(), "password": "a-long-password",
                                             "role": "technician"}).json()["id"]
        for _ in range(20):
            assert client.post(f"/users/{member}/deactivate").status_code == 200
            active = owner.execute("SELECT is_active FROM users WHERE id = %s", (member,)).fetchone()[0]
            assert active is False, "deactivate answered before it was saved"
            assert client.post(f"/users/{member}/reactivate").status_code == 200
