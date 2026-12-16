"""End-of-phase check 2c: adding a future floor raises the loads (and never lowers any)."""
import pytest

from .helpers import cases, run_case

CASES = cases()


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_future_floor_raises_loads(case):
    now = run_case(case, future_floor=False)
    later = run_case(case, future_floor=True)
    a = {c["id"]: c for c in now["columns"]}
    b = {c["id"]: c for c in later["columns"]}
    assert set(a) <= set(b)
    assert later["totals"]["base_kips"] > now["totals"]["base_kips"] * 1.15
    for cid, c in a.items():
        assert b[cid]["pu_kips"] >= c["pu_kips"] - 0.05, cid
        assert b[cid]["service_kips"] >= c["service_kips"] - 0.05, cid
        assert b[cid]["footing"]["side_ft"] >= c["footing"]["side_ft"], cid
    # columns that reach the top floor carry strictly more
    top = max(len(c["levels"]) for c in now["columns"])
    for cid, c in a.items():
        if len(c["levels"]) == top:
            assert b[cid]["pu_kips"] > c["pu_kips"] + 5, cid
    assert len(later["inputs"]["floors"]) == len(now["inputs"]["floors"]) + 1
    assert any(f["code"] == "future_floor" for f in later["flags"])


def test_later_floor_shows_load_without_it():
    case = next(c for c in CASES if c["future_floor"])
    r = run_case(case)
    for c in r["columns"]:
        assert c["pu_kips_without_later"] < c["pu_kips"]
    assert r["totals"]["base_kips_without_later"] < r["totals"]["base_kips"]
