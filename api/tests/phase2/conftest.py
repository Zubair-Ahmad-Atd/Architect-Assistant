"""Phase 2 test setup.

Uses a separate database, <your db name>_test (e.g. naqsha_test), made automatically on the
first run, so tests never touch your real projects. Tables are created fresh each run and
emptied before every test. Redis must be running (rate-limit keys are cleared per test).
"""
import os
from pathlib import Path

import pytest
from dotenv import dotenv_values
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

# ---------------------------------------------------------------- env, before the app is imported
_env = dotenv_values(Path(__file__).resolve().parents[2] / ".env")
_main_url = os.environ.get("DATABASE_URL") or _env.get("DATABASE_URL")
if not _main_url:
    raise RuntimeError("DATABASE_URL is missing from api/.env")
_u = make_url(_main_url)
TEST_DB_URL = os.environ.get("TEST_DATABASE_URL") or _u.set(database=f"{_u.database}_test").render_as_string(hide_password=False)

os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ.setdefault("AUTH_SECRET", "test-secret-" + "x" * 32)
os.environ["COOKIE_SECURE"] = "true"
os.environ["CORS_ORIGINS"] = "http://localhost:3000"
os.environ["REGISTER_LIMIT_IP"] = "10000"

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402

from app.accounts.db import Base, get_async_session  # noqa: E402
from app.accounts.settings import get_settings  # noqa: E402
from app.wiring import add_phase2  # noqa: E402
import app.accounts.models  # noqa: E402,F401  (registers tables)

try:
    import app.projects.models  # noqa: F401
except ImportError:  # step 1 only
    pass

from .helpers import login, register  # noqa: E402


def _sync_url(url: str) -> str:
    return make_url(url).set(drivername="postgresql+psycopg").render_as_string(hide_password=False)


def _create_test_db() -> None:
    url = make_url(_sync_url(TEST_DB_URL))
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", poolclass=NullPool)
    with admin.connect() as c:
        if not c.scalar(text("select 1 from pg_database where datname = :n"), {"n": url.database}):
            c.execute(text(f'create database "{url.database}"'))
    admin.dispose()


@pytest.fixture(scope="session")
def db():
    """Sync engine on the test database, for checking what was stored."""
    _create_test_db()
    eng = create_engine(_sync_url(TEST_DB_URL), poolclass=NullPool)
    with eng.begin() as c:
        c.execute(text("create extension if not exists postgis"))
    Base.metadata.drop_all(eng)
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture(scope="session")
def app(db) -> FastAPI:
    application = FastAPI()
    add_phase2(application)

    # NullPool: each TestClient runs its own event loop, so connections are not reused across loops.
    test_engine = create_async_engine(get_settings().async_database_url, poolclass=NullPool)
    sessions = async_sessionmaker(test_engine, expire_on_commit=False)

    async def _session():
        async with sessions() as s:
            yield s

    application.dependency_overrides[get_async_session] = _session
    return application


@pytest.fixture(autouse=True)
def _clean(db):
    names = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
    with db.begin() as c:
        c.execute(text(f"truncate {names} cascade"))
    try:
        import redis
        r = redis.Redis.from_url(get_settings().redis_url)
        for k in r.scan_iter("rl:*"):
            r.delete(k)
    except Exception:
        pass
    yield


@pytest.fixture
def make_client(app):
    """make_client() -> a TestClient with its own cookie jar (one per browser/user)."""
    clients = []

    def _make() -> TestClient:
        c = TestClient(app, base_url="https://testserver")  # https so the Secure cookie is sent back
        c.__enter__()
        clients.append(c)
        return c

    yield _make
    for c in clients:
        c.__exit__(None, None, None)



@pytest.fixture
def user_client(make_client):
    """make a new, logged-in user. Returns (client, email)."""
    def _make():
        c = make_client()
        email = register(c)
        assert login(c, email).status_code == 204
        return c, email
    return _make
