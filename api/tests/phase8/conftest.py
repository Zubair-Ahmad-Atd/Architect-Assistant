"""Phase 8 test setup: reuses the Phase 2 fixtures (test database, logged-in clients).

Jobs go to their own Redis queue (naqsha-test-layout), so a worker you left running on the
"layout" queue never picks up a test job.
"""
import os
import tempfile

os.environ.setdefault("STORAGE_DIR", tempfile.mkdtemp(prefix="naqsha-test-storage-"))
os.environ["SOIL_READER"] = "text"
os.environ["BRIEF_READER"] = "text"
os.environ["LAYOUT_QUEUE"] = "naqsha-test-layout"

try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402

import pytest  # noqa: E402

from .helpers import golden_results  # noqa: E402


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture(scope="session")
def golden():
    """All 20 golden plots through the generator, once per test run (about 10 minutes)."""
    return golden_results()
