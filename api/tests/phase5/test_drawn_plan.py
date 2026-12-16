"""Drawn plans: flags point at the exact wall. This is the demo as a test: move a wall into
the setback and it fails with its clause; move it back and it passes."""
import pytest

from app.rules.engine import check_plan

from .helpers import good_layout, move, plan_room, rect_site


def fails(plan, site):
    return check_plan(plan, site).to_dict()


def test_demo_wall_into_front_setback():
    plan, site = good_layout(240)                 # 30 x 72, front 5 ft (assumed), rear 5 ft
    ok = fails(plan, site)
    assert ok["passed"]
    bad = fails(move(plan, "a", dy=-2), site)     # bottom wall now 3 ft from the road side
    assert bad["failed_rules"] == ["setback.front.200_399"]
    flag = bad["results"][0]
    assert flag["status"] == "fail"
    assert flag["element"]["kind"] == "wall"
    assert flag["element"]["room"] == "a" and flag["element"]["wall"] == "bottom"
    assert flag["element"]["points"] == [[0.0, 3.0], [10.0, 3.0]]
    assert flag["measured"] == 3 and flag["limit"] == 5
    assert "bottom wall" in flag["message"] and "at least 5 ft" in flag["message"]
    # and back again
    assert fails(move(move(plan, "a", dy=-2), "a", dy=2), site)["passed"]


def test_demo_120_has_real_clause():
    plan, site = good_layout(120)                 # 120 sq yd: front 3 ft from KBTPR 25-2.1
    bad = fails(move(plan, "a", dy=-1), site)
    flag = bad["results"][0]
    assert flag["rule_id"] == "setback.front.120_199"
    assert flag["clause"] == "25-2.1" and flag["page"] == 274
    assert "KBTPR 2002 clause 25-2.1, page 274" in flag["message"]


def test_room_past_the_property_line_is_negative():
    plan, site = good_layout(150)                 # side setback 0
    bad = fails(move(plan, "b", dx=2), site)
    flag = bad["results"][0]
    assert flag["rule_id"] == "setback.side.upto_199" and flag["measured"] == -2
    assert flag["element"]["wall"] == "right"


def test_upper_floor_wall_also_checked():
    plan, site = good_layout(240)
    plan["floors"].append({"level": 1, "rooms": [plan_room("up", 0, 3)]})   # first floor juts 2 ft forward
    bad = fails(plan, site)
    assert bad["failed_rules"] == ["setback.front.200_399"]
    assert bad["results"][0]["element"]["floor"] == 1


def test_basement_rooms_not_in_setbacks_or_storeys():
    plan, site = good_layout(240)
    plan["floors"].insert(0, {"level": -1, "rooms": [plan_room("bs", 0, 0, 30, 70, rtype="store", window=200)]})
    rep = fails(plan, site)
    assert rep["passed"], rep["failed_rules"]
    assert rep["summary"]["storeys"] == 1 and rep["summary"]["basement"] is True


def test_coverage_uses_the_union_of_rooms():
    plan, site = good_layout(240)               # 30 x 72 = 2160 sq ft, 65% = 1404
    plan["floors"][0]["rooms"].append(plan_room("big", 0, 15, 30, 45, rtype="lounge", window=200))
    rep = fails(plan, site)
    assert rep["failed_rules"] == ["coverage.footprint_max.200_399"]
    # room b (20-30, 57-67) overlaps the lounge by 10 x 3 ft, counted once
    assert rep["summary"]["footprint_sqft"] == pytest.approx(30 * 45 + 100 + 100 - 30)


def test_room_rules_point_at_the_room():
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"].append(plan_room("k", 12, 20, 5.5, 12, rtype="kitchen", window=12))
    rep = fails(plan, site)
    assert rep["failed_rules"] == ["room.kitchen.min_width"]
    el = rep["results"][0]["element"]
    assert el == {"kind": "room", "label": "Kitchen (ground floor)", "floor": 0, "room": "k"}


def test_room_clear_height_override():
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"][0]["clear_height_ft"] = 9
    assert fails(plan, site)["failed_rules"] == ["room.habitable.min_clear_height"]


def test_l_shaped_plot_inner_corner():
    site = {"plot": {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 45, "y_ft": 0}, {"x_ft": 45, "y_ft": 36}, {"x_ft": 30, "y_ft": 36},
        {"x_ft": 30, "y_ft": 54}, {"x_ft": 0, "y_ft": 54}]},
        "edges": [{"tag": "road", "road_width_ft": 40, "is_front": True}, {}, {}, {}, {}, {}]}
    plan = {"floors": [{"level": 0, "rooms": [plan_room("a", 0, 5), plan_room("b", 32, 20, 10, 10)]}],
            "stair": {"width_ft": 4, "riser_in": 6.5, "tread_in": 10}}
    assert fails(plan, site)["passed"]
    bad = fails(move(plan, "b", dy=8), site)          # into the cut-out at the back right
    assert bad["passed"] is False
    assert any(r["element"].get("room") == "b" for r in bad["results"] if r["status"] == "fail")


def test_no_stair_is_listed_not_failed():
    plan, site = good_layout(240)
    plan.pop("stair")
    rep = fails(plan, site)
    assert rep["passed"]
    assert {"stair.house.riser_max", "stair.house.min_width"} <= {n["rule_id"] for n in rep["not_checked"]}


def test_side_with_nothing_facing_it_passes():
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"] = [plan_room("a", 0, 5)]
    rep = fails(plan, site)
    assert rep["passed"]


def test_bad_plans_are_refused():
    from pydantic import ValidationError
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"].append(dict(plan["floors"][0]["rooms"][0]))     # same id twice
    with pytest.raises(ValidationError):
        check_plan(plan, site)
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"][0]["width_ft"] = float("nan")
    with pytest.raises(ValidationError):
        check_plan(plan, site)
    plan, site = good_layout(240)
    plan["floors"][0]["rooms"][0]["id"] = "../x"
    with pytest.raises(ValidationError):
        check_plan(plan, site)


def test_corner_plot_project_v1_says_corner_not_checked():
    from app.rules.engine import check_project
    from .helpers import good_project
    p = good_project(240)
    p["plot"]["corner"] = True
    rep = check_project(p).to_dict()
    assert any(n["rule_id"] == "setback.chamfer.*" for n in rep["not_checked"])
