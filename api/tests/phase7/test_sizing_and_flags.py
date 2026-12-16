"""Step 3: the sizing formulas, checked by hand, and the foundation and engineer flags."""
import pytest

from app.rules.plan import Plan
from app.structure.compute import run_structure
from app.structure.sizing import beam_for, column_capacity_kips, presumed_bearing, size_column, size_footing

from .helpers import grid_plan

PLAN = Plan.model_validate(grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 2))


def test_column_capacity_by_hand():
    # 0.65 x 0.80 x [0.85 x 3 ksi x (108 - 1.08) + 60 x 1.08] = 0.52 x 337.4 = 175.5 kips
    assert column_capacity_kips(9, 12, 3000, 60000) == pytest.approx(175.5, abs=0.1)


def test_column_grows_with_load_and_kind():
    assert (size_column(50, "interior", 3000, 60000)["b_in"], size_column(50, "interior", 3000, 60000)["h_in"]) == (9, 12)
    big = size_column(300, "interior", 3000, 60000)
    assert big["b_in"] * big["h_in"] > 108 and big["capacity_kips"] >= 330
    # the same load needs more for a corner column (bending allowance 1.5)
    assert size_column(150, "corner", 3000, 60000)["capacity_kips"] > size_column(150, "interior", 3000, 60000)["capacity_kips"]


def test_beam_depth_is_span_over_12():
    assert beam_for(10) == (9, 12)       # 10 in, but at least 12
    assert beam_for(14) == (9, 14)
    assert beam_for(16) == (9, 16)
    assert beam_for(20) == (12, 20)      # deeper than 18 in -> 12 in wide


def test_footing_area_by_hand():
    # 50 kips service, 1.5 tsf = 3000 psf: 1.10 x 50,000 / 3000 = 18.3 sq ft -> 4.5 ft square
    f = size_footing(50, 70, 9, 12, 3000, 3000, 60000)
    assert f["side_ft"] == 4.5 and f["thick_in"] >= 12


def test_presumed_bearing():
    assert presumed_bearing({"bearing_tsf": 2.0, "source": "report"}) == (2.0, "soil report", False)
    tsf, src, presumed = presumed_bearing({"soil_type": "clay"})
    assert tsf == 0.5 and presumed and "no soil test" in src
    assert presumed_bearing(None)[2] is True


def codes(r):
    return {f["code"]: f for f in r["flags"]}


def test_high_water_table_flags_basement():
    r = run_structure(PLAN, {"bearing_tsf": 1.5, "water_table_ft": 8}, {})
    assert codes(r)["basement_water"]["severity"] == "warning"
    with_base = Plan.model_validate({"floors": [{"level": -1, "rooms": [{**PLAN.floors[0].model_dump()["rooms"][0], "id": "basement"}]},
                                                *[f.model_dump() for f in PLAN.floors]]} | {"plan_version": 1})
    r2 = run_structure(with_base, {"bearing_tsf": 1.5, "water_table_ft": 8}, {})
    assert codes(r2)["basement_water"]["severity"] == "engineer"
    low = run_structure(PLAN, {"bearing_tsf": 1.5, "water_table_ft": 30}, {})
    assert "basement_water" not in codes(low)


def test_water_at_footing_halves_bearing():
    dry = run_structure(PLAN, {"bearing_tsf": 2.0, "water_table_ft": 20}, {})
    wet = run_structure(PLAN, {"bearing_tsf": 2.0, "water_table_ft": 4}, {})
    assert wet["inputs"]["allowable_psf"] == dry["inputs"]["allowable_psf"] / 2
    assert "footing_in_water" in codes(wet)
    assert max(c["footing"]["side_ft"] for c in wet["columns"]) > max(c["footing"]["side_ft"] for c in dry["columns"])


def test_earthquake_and_wind_flagged_not_designed():
    r = run_structure(PLAN, {"bearing_tsf": 1.5}, {}, seismic_zone="2B")
    c = codes(r)
    assert "2B" in c["earthquake"]["text"] and "NOT designed" in c["earthquake"]["text"]
    assert "NOT designed" in c["wind"]["text"]
    assert c["earthquake"]["severity"] == c["wind"]["severity"] == "engineer"


def test_tank_solar_generator_add_load():
    base = run_structure(PLAN, {"bearing_tsf": 1.5}, {})["totals"]["base_kips"]
    tank = run_structure(PLAN, {"bearing_tsf": 1.5}, {"overhead_tank_gal": 1000})["totals"]["base_kips"]
    # 1000 gal x 10 lb x 1.15 x 1.2 = 13.8 kips
    assert tank - base == pytest.approx(13.8, abs=0.3)
    solar = run_structure(PLAN, {"bearing_tsf": 1.5}, {"solar_kw": 4})["totals"]["base_kips"]
    assert solar - base == pytest.approx(4 * 350 * 1.2 / 1000, abs=0.3)
    gen = run_structure(PLAN, {"bearing_tsf": 1.5}, {"generator_kva": 10}, generator_on_roof=True)["totals"]["base_kips"]
    assert gen - base == pytest.approx(1000 * 1.2 / 1000, abs=0.3)
    ground_gen = run_structure(PLAN, {"bearing_tsf": 1.5}, {"generator_kva": 10})
    assert ground_gen["totals"]["base_kips"] == base and "generator_pad" in codes(ground_gen)


def test_soft_storey_flag_for_porch():
    p = grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 2, types={(0, 0): "porch"})
    r = run_structure(Plan.model_validate(p), {"bearing_tsf": 1.5}, {})
    assert "soft_storey" in codes(r)


def test_weak_soil_suggests_raft():
    r = run_structure(Plan.model_validate(grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 3)), {"soil_type": "clay"}, {})
    assert r["foundation"]["type"] == "raft" and "raft" in codes(r)


def test_schedules_cover_every_member():
    r = run_structure(PLAN, {"bearing_tsf": 1.5}, {})
    assert sum(len(s["columns"]) for s in r["column_schedule"]) == len(r["columns"])
    assert sum(s["count"] for s in r["beam_schedule"]) == len(r["beams"])
    assert all(c["mark"].startswith("C") for c in r["columns"])
