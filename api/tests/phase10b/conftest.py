"""Phase 10B test setup (same as Phase 9): reuses the Phase 2 fixtures (test database, logged-in clients).

The 4 sample plans in tests/golden/plans/ are Phase 8 options saved as JSON, so these tests do
not run the 30 s solver. Only test_api.py needs PostgreSQL (and Redis for logins).
"""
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
