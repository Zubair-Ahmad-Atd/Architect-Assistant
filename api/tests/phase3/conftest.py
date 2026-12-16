"""Phase 3 test setup: reuses the Phase 2 fixtures (test database, logged-in clients).

The geometry and score tests need no database. The API tests need Postgres and Redis, the
same as Phase 2.
"""
try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401


import pytest  # noqa: E402


@pytest.fixture
def user_client_once(user_client):
    """One logged-in client (for Hypothesis tests that run many examples in one test)."""
    client, _ = user_client()
    return client
