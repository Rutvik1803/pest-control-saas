import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.helpers import World, dsn
from tests.shop import Shop


@pytest.fixture
def owner():
    """A connection as the table owner (bypasses row-level security). Used to set up and inspect."""
    with psycopg.connect(dsn(settings.migration_database_url), autocommit=True) as conn:
        yield conn


@pytest.fixture
def world(owner):
    w = World(owner)
    try:
        yield w
    finally:
        w.cleanup()


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def shop(world):
    return Shop(world)
