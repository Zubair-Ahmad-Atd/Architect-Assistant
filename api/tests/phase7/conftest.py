"""Phase 7 test setup: reuses the Phase 2 fixtures (test database, logged-in clients)."""
import os
import tempfile

os.environ.setdefault("STORAGE_DIR", tempfile.mkdtemp(prefix="naqsha-test-storage-"))
os.environ["SOIL_READER"] = "text"
os.environ["BRIEF_READER"] = "text"

try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402

import pytest  # noqa: E402


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture
def project(client):
    return client.post("/api/projects", json={"name": "Phase 7 structure"}).json()["id"]
