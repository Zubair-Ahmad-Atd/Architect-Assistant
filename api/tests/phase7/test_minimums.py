"""End-of-phase check 2a: no size below the minimum (10 cases and 60 made-up houses)."""
import math

import pytest

from app.rules.plan import Plan
from app.structure import constants as K
from app.structure.compute import run_structure

from .helpers import cases, random_plan, run_case

RESULTS = [(c["name"], run_case(c)) for c in cases()] + \
          [(f"random-{s}", run_structure(Plan.model_validate(random_plan(s)), {"bearing_tsf": 1.0},
                                         {"overhead_tank_gal": 500, "solar_kw": 3}, future_floor=s % 3 == 0))
           for s in range(60)]
IDS = [n for n, _ in RESULTS]


@pytest.mark.parametrize("name,r", RESULTS, ids=IDS)
def test_no_size_below_minimum(name, r):
    for c in r["columns"]:
        s = c["size"]
        assert min(s["b_in"], s["h_in"]) >= K.COLUMN_MIN_IN[0] and s["b_in"] * s["h_in"] >= 9 * 12, c["id"]
        assert s["capacity_kips"] >= s["design_kips"] or not s["ok"], c["id"]
        f = c["footing"]
        assert f["side_ft"] >= K.FOOTING_MIN_FT and f["thick_in"] >= K.FOOTING_MIN_THICK_IN, c["id"]
        assert f["side_ft"] ** 2 * r["inputs"]["allowable_psf"] >= K.FOOTING_EXTRA * c["service_kips"] * 1000 * 0.999
    for b in r["beams"]:
        assert b["width_in"] >= K.BEAM_MIN_IN[0] and b["depth_in"] >= K.BEAM_MIN_IN[1]
        assert b["depth_in"] >= math.ceil(b["span_ft"] * 12 / 12 - 1e-9), b      # span / 12
    assert r["slab"]["thick_in"] >= K.SLAB_MIN_IN


@pytest.mark.parametrize("name,r", RESULTS, ids=IDS)
def test_every_answer_has_the_notice_and_quake_wind_flags(name, r):
    assert r["notice"] == K.NOTICE
    codes = {f["code"] for f in r["flags"]}
    assert {"earthquake", "wind"} <= codes
