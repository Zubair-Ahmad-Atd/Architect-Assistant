"""Phase 5 test setup: reuses the Phase 2 fixtures (test database, logged-in clients)."""
try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401

import pytest


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture
def project(client):
    return client.post("/api/projects", json={"name": "Phase 5 plan"}).json()["id"]
