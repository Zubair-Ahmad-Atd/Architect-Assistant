"""Phase 10: the 3D fixtures in web/lib/phase10/fixtures are what the server would store today.

No database needed. If this fails after a change to doors, windows or the structure, make the
fixtures again (uv run python tests/phase10/make_3d_fixtures.py) and copy them to web.
"""
from __future__ import annotations

import json

import pytest

from .make_3d_fixtures import OUT, PLANS, all_fixtures, dumps

FIX = all_fixtures()


def rounded(v):
    """Compare to 3 decimals, so a different shapely/Python build cannot fail the test."""
    if isinstance(v, float):
        return round(v, 3) + 0.0
    if isinstance(v, list):
        return [rounded(x) for x in v]
    if isinstance(v, dict):
        return {k: rounded(x) for k, x in v.items()}
    return v


def test_one_fixture_per_golden_plan():
    assert sorted(FIX) == sorted(p.stem for p in PLANS.glob("*.json"))
    assert len(FIX) >= 5


@pytest.mark.parametrize("name", sorted(FIX))
def test_fixture_has_what_3d_needs(name):
    d = FIX[name]
    assert d["plan"]["floors"] and d["drawing"]["doors"] and d["drawing"]["windows"]
    assert d["drawing"]["columns"], "columns come from the locked grid"
    assert d["structure"]["slab"]["thick_in"] >= 5
    for f in d["plan"]["floors"]:
        assert 0 < f["clear_height_ft"] <= f["floor_height_ft"]
    for w in d["drawing"]["windows"]:
        assert 0 <= w["sill_ft"] < w["head_ft"] <= 8
    assert len(d["expect2d"]["floors"]) == len(d["plan"]["floors"])
    assert d["site"]["corners"]


def test_floor_heights_and_ramp_vary():
    heights = {f["floor_height_ft"] for d in FIX.values() for f in d["plan"]["floors"]}
    assert len(heights) >= 3
    assert any((d["drawing"].get("ramp") or {}).get("fits") for d in FIX.values())
    assert any(d["services"].get("solar_kw") for d in FIX.values())


@pytest.mark.parametrize("name", sorted(FIX))
def test_fixture_files_up_to_date(name):
    path = OUT / f"{name}.json"
    if not path.exists():
        pytest.skip(f"{path} not found (the web folder is not next to api)")
    assert rounded(json.loads(path.read_text(encoding="utf-8"))) == rounded(json.loads(dumps(FIX[name]))), \
        "out of date: run  uv run python tests/phase10/make_3d_fixtures.py"
