"""Phase 8 fix found by the Phase 9 end-to-end run: the real worker (`rq worker ...`) imports only
app.layout.tasks, and saving a job failed with "could not find table 'users'". This starts a
fresh Python that imports what the worker imports and saves nothing, only sorts the tables the
way SQLAlchemy does before a save."""
import subprocess
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[2]

CODE = """
import app.layout.tasks, app.layout.worker
from app.accounts.db import Base
names = [t.name for t in Base.metadata.sorted_tables]
assert "users" in names and "jobs" in names and names.index("users") < names.index("jobs"), names
print("ok")
"""


def test_worker_process_knows_every_table():
    r = subprocess.run([sys.executable, "-c", CODE], cwd=API, capture_output=True, text=True, timeout=120,
                       env={**__import__("os").environ, "PYTHONPATH": str(API)})
    assert r.returncode == 0 and "ok" in r.stdout, r.stderr[-2000:]
