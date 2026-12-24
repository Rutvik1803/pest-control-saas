"""DB_POOLER_MODE=true: the app works through a connection pooler in transaction mode (serverless hosts such as Neon's
"-pooler" address). There a connection is shared between visitors, so nothing may be set on the connection itself."""
import pytest
from sqlalchemy import text

from app.config import settings
from app.db import get_engine, make_engine
from tests.shop import Shop

pytestmark = pytest.mark.skipif(not (settings.database_url and settings.migration_database_url), reason="database is not configured")


def engine(**kw):
    return make_engine(settings.database_url, connect_timeout=5, statement_timeout_ms=kw.pop("ms", 700), **kw)


def test_the_time_limit_is_set_inside_every_transaction():
    e = engine(pooler_mode=True)
    for _ in range(3):  # several transactions on the same pooled connection
        with e.begin() as conn:
            assert conn.execute(text("SHOW statement_timeout")).scalar() == "700ms"
    with e.connect() as conn:  # the other way a transaction starts: the first statement on a plain connection
        assert conn.execute(text("SHOW statement_timeout")).scalar() == "700ms"
    e.dispose()


def test_nothing_stays_on_the_shared_connection_afterwards():
    """If the limit stuck to the connection it would leak to whoever gets that connection next."""
    e = engine(pooler_mode=True, ms=700)
    with e.begin() as conn:
        conn.execute(text("SELECT 1"))
    raw = e.raw_connection()  # the same connection, outside our transaction hook
    try:
        with raw.cursor() as cur:
            cur.execute("SHOW statement_timeout")
            assert cur.fetchone()[0] in ("0", "0ms")
    finally:
        raw.close()
    e.dispose()


def test_a_slow_query_is_still_cancelled():
    e = engine(pooler_mode=True, ms=300)
    with pytest.raises(Exception) as problem:
        with e.begin() as conn:
            conn.execute(text("SELECT pg_sleep(3)"))
    assert "statement timeout" in str(problem.value).lower()
    e.dispose()


def test_no_start_up_options_and_no_prepared_statements_in_pooler_mode():
    pooled = engine(pooler_mode=True)
    p = pooled.raw_connection()
    try:
        assert "statement_timeout" not in (p.driver_connection.info.options or "")           # a pooler refuses start-up options
        assert p.driver_connection.prepare_threshold is None                                  # prepared statements live on one connection
    finally:
        p.close()
        pooled.dispose()


@pytest.mark.skipif("-pooler" in (settings.database_url or ""),
                    reason="a pooled address refuses the plain mode's start-up option (Neon: 'unsupported startup parameter in options'), which is the very reason pooler mode exists")
def test_the_default_mode_is_unchanged():
    plain = engine()
    q = plain.raw_connection()
    try:
        assert "statement_timeout=700" in q.driver_connection.info.options                    # the default behaviour is unchanged
        assert q.driver_connection.prepare_threshold == 5
    finally:
        q.close()
        plain.dispose()


@pytest.fixture
def pooler_app(monkeypatch):
    """The whole app, with its own connection pool made in pooler mode."""
    get_engine.cache_clear()
    monkeypatch.setattr(settings, "db_pooler_mode", True)
    yield
    get_engine.cache_clear()


def test_the_app_works_and_one_business_still_cannot_see_another_in_pooler_mode(pooler_app, world):
    one, two = Shop(world), Shop(world)
    assert get_engine().dialect.name == "postgresql"
    assert one.boss.get(f"/customers/{one.customer}").status_code == 200
    assert one.boss.get(f"/customers/{two.customer}").status_code == 404
    assert two.boss.get(f"/customers/{one.customer}").status_code == 404
    assert [c["id"] for c in one.boss.get("/customers").json()] == [one.customer]
    tech = one.technician()
    job = one.job(tech=tech, day=one.today)
    assert tech["client"].get("/my/jobs").status_code == 200 and two.boss.get(f"/jobs/{job['id']}").status_code == 404
