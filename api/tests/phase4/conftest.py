"""Phase 4 test setup: reuses the Phase 2 fixtures (test database, logged-in clients) and puts
uploads in a temporary folder, so tests never touch your real storage folder."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="naqsha-test-storage-")
os.environ["STORAGE_DIR"] = _TMP
os.environ["SOIL_READER"] = "text"            # tests never call a real LLM

try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402

import pytest  # noqa: E402

from app.storage.settings import get_phase4_settings  # noqa: E402

get_phase4_settings.cache_clear()


@pytest.fixture
def storage_dir():
    return _TMP


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture
def project(client):
    return client.post("/api/projects", json={"name": "Phase 4 plot"}).json()["id"]
