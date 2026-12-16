"""Phase 6 test setup: reuses the Phase 2 fixtures (test database, logged-in clients), puts
uploads in a temporary folder, and makes sure no test ever calls a real LLM."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="naqsha-test-storage-")
os.environ["STORAGE_DIR"] = _TMP
os.environ["SOIL_READER"] = "text"
os.environ["BRIEF_READER"] = "text"           # the default; tests switch to "llm" with a mock only
os.environ.pop("ANTHROPIC_API_KEY", None)
os.environ["BRIEF_READS_PER_MIN"] = "1000"     # the rate-limit test lowers it

try:  # tests/ has no __init__.py, so pytest knows the Phase 2 folder as "phase2"
    from phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402
except ImportError:  # tests/ is a package on this machine
    from tests.phase2.conftest import _clean, app, db, make_client, user_client  # noqa: F401,E402

import pytest  # noqa: E402

from app.brief.settings import get_phase6_settings  # noqa: E402
from app.storage.settings import get_phase4_settings  # noqa: E402

get_phase4_settings.cache_clear()
get_phase6_settings.cache_clear()


@pytest.fixture(autouse=True)
def _fresh_settings():
    get_phase6_settings.cache_clear()
    yield
    get_phase6_settings.cache_clear()


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture
def project(client):
    return client.post("/api/projects", json={"name": "Phase 6 brief"}).json()["id"]


@pytest.fixture
def plot240(client, project):
    """A 240 sq yd plot (36 x 60 ft, road in front): the rules allow 3 floors."""
    from .helpers import save_plot
    save_plot(client, project, 36, 60)
    return project


@pytest.fixture
def plot400(client, project):
    """A 400 sq yd plot (50 x 72 ft): the rules allow 2 floors."""
    from .helpers import save_plot
    save_plot(client, project, 50, 72)
    return project


@pytest.fixture
def llm_mode(monkeypatch):
    """Switch to BRIEF_READER=llm with a fake key. Tests must also replace the call."""
    monkeypatch.setenv("BRIEF_READER", "llm")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-TEST-" + "k" * 40)
    get_phase6_settings.cache_clear()
    yield "sk-ant-TEST-" + "k" * 40
