"""Any-use layout tests. Pure solver tests: no database, no Redis."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: solves real buildings (about 30-60 s each)")
