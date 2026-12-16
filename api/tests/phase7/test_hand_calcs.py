"""End-of-phase check 1: column loads within 10% of the hand calculations on 10 cases
with 2 to 4 storeys. The hand calculations are in tests/golden/structure/HAND-CALCS.md and
hand_calcs.json (they need the engineer's review; put the engineer's numbers in the JSON)."""
import pytest

from .helpers import cases, hand, run_case

CASES = cases()
HAND = hand()["cases"]


def test_ten_cases_with_2_to_4_storeys():
    assert len(CASES) == 10
    storeys = [len(c["plan"]["floors"]) + (1 if c["future_floor"] else 0) for c in CASES]
    assert min(storeys) == 2 and max(storeys) == 4
    assert {2, 3, 4} <= set(storeys)
    assert set(HAND) == {c["name"] for c in CASES}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_column_loads_within_10_percent(case):
    r = run_case(case)
    mine = {c["id"]: c["pu_kips"] for c in r["columns"]}
    expected = HAND[case["name"]]["columns"]
    assert set(mine) == set(expected), "the app found different columns from the hand calculation"
    for cid, e in expected.items():
        assert mine[cid] == pytest.approx(e["pu_kips"], rel=0.10), f"column {cid}"


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_grid_same_as_hand(case):
    r = run_case(case)
    assert [g["at_ft"] for g in r["grid"]["x_lines"]] == case["hand_grid"]["x"]
    assert [g["at_ft"] for g in r["grid"]["y_lines"]] == case["hand_grid"]["y"]
