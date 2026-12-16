"""Check at the end of Phase 5: every rule has one passing and one failing test case.

For every rule the checker can test (engine.is_checked), there is a plan that passes it with
no flag at all, and a plan that fails it and nothing else. test_every_checked_rule_has_cases
makes sure a rule added to the pack later cannot slip through without its own two cases.
"""
import copy

import pytest

from app.rules.engine import check_plan, check_project, is_checked

from .helpers import good_layout, good_project, move, pack, plan_room, rect_site, room, setbacks_for, size_for


def area_in_band(rule):
    """A plot size (sq yd) whose band lookup lands on exactly this rule."""
    p = pack()
    lo, hi = rule["plot_band"]
    prefix = rule["id"].rsplit(".", 1)[0] + "." if rule["id"].count(".") >= 2 else rule["id"]
    tries = [(lo + hi) // 2, lo + 1, hi] if hi is not None else [lo + 1, lo * 1.25, lo + 1000]
    for a in tries:
        a = round(a)
        if a > 0 and (p.band(prefix, a) or {}).get("id") == rule["id"]:
            return a
    raise AssertionError(f"no plot size reaches {rule['id']}")


def run(case):
    if case[0] == "project":
        return check_project(case[1])
    return check_plan(case[1], case[2])


# --------------------------------------------------------------------------- case makers
def band_cases(rule):
    rid, v = rule["id"], float(rule["value"])
    a = area_in_band(rule)
    base = good_project(a)
    fail = copy.deepcopy(base)
    also: set[str] = set()
    if rid.startswith(("setback.front.", "setback.rear.", "setback.side.")):
        plan, site = good_layout(a)
        role = rid.split(".")[1]
        dx, dy, who = {"front": (0, -1, "a"), "rear": (0, 1, "b"), "side": (1, 0, "b")}[role]
        return ("plan", plan, site), ("plan", move(plan, who, dx, dy), site), also
    if rid.startswith("coverage."):
        cap = v / 100 * a * 9
        fail["footprint_sqft"] = round(cap + 5, 2)
        fail["floors"][0]["covered_area_sqft"] = round(cap + 5, 2)
    elif rid.startswith("far."):
        per = round(v * a * 9 / 2 + 60, 2)       # two floors, each a bit over half the FAR (the 100 sq ft porch is not counted)
        fail["floors"] = [dict(copy.deepcopy(base["floors"][0]), covered_area_sqft=per),
                          {"level": 1, "floor_height_ft": 10, "clear_height_ft": 9.5, "covered_area_sqft": per, "rooms": []}]
    elif rid.startswith("height.house_max_storeys."):
        n = int(v) + 1
        upper = round((pack().band("height.house_max.", a)["value"] - 9.5) / (n - 1) - 0.01, 2)
        base["floors"][0]["floor_height_ft"] = 9.5
        fail = copy.deepcopy(base)
        fail["floors"] += [{"level": i, "floor_height_ft": upper, "clear_height_ft": 7.5,
                            "covered_area_sqft": 100, "rooms": []} for i in range(1, n)]
    elif rid.startswith("height.house_max."):
        h = (v + 1) / 2
        fail["floors"] = [dict(copy.deepcopy(base["floors"][0]), floor_height_ft=min(h, 30)),
                          {"level": 1, "floor_height_ft": min(h, 30), "clear_height_ft": 9.5,
                           "covered_area_sqft": 100, "rooms": []}]
        if h > 30:   # category H: 72 ft cannot be passed in 2 storeys of at most 30 ft each
            fail["floors"].append({"level": 2, "floor_height_ft": 30, "clear_height_ft": 9.5,
                                   "covered_area_sqft": 100, "rooms": []})
            also.add(pack().band("height.house_max_storeys.", a)["id"])
    elif rid.startswith("parking."):
        fail["parking_spaces"] = 0
    elif rid.startswith("setback.chamfer."):
        raise AssertionError("chamfer has its own cases")
    else:
        raise AssertionError(f"no band case for {rid}")
    return ("project", base), ("project", fail), also


def room_case(r_pass, r_fail, clear_pass=9.5, clear_fail=None):
    base = good_project(150, rooms=[r_pass], clear=clear_pass)
    fail = good_project(150, rooms=[r_fail], clear=clear_fail or clear_pass)
    if clear_fail:
        fail["floors"][0]["floor_height_ft"] = 10
    return ("project", base), ("project", fail), set()


def chamfer_case(road):
    a = 240
    w, d = size_for(a)
    site = rect_site(w, d, front_road=road, right_road=30)
    c = pack().get({30: "setback.chamfer.road_30_59ft", 60: "setback.chamfer.road_60_109ft",
                    120: "setback.chamfer.road_110ft_plus"}[road])["value"]
    front = setbacks_for(a)["front"]
    plan, _ = good_layout(a, site=site)
    plan["floors"][0]["rooms"][0] = plan_room("a", w - (c - front) - 10, front)   # just clear of the cut
    return ("plan", plan, site), ("plan", move(plan, "a", dx=1), site), set()


def nala_case():
    w, d = size_for(240)
    site = rect_site(w, d, rear_tag="nala")
    plan, _ = good_layout(240, site=site)
    plan = move(plan, "b", dy=-5)                     # rear 5 + nala 5 = 10 ft
    return ("plan", plan, site), ("plan", move(plan, "b", dy=2), site), set()


def odd_plot_case():
    # 120-199 band, not a rectangle: the 3 ft front setback becomes at least 5 ft
    site = {"plot": {"mode": "corners", "corners": [{"x_ft": 0, "y_ft": 0}, {"x_ft": 26, "y_ft": 0},
                                                    {"x_ft": 24, "y_ft": 50}, {"x_ft": 0, "y_ft": 50}]},
            "edges": [{"tag": "road", "road_width_ft": 30, "is_front": True}, {}, {}, {}]}
    plan = {"floors": [{"level": 0, "rooms": [plan_room("a", 2, 5)]}],
            "stair": {"width_ft": 4, "riser_in": 6.5, "tread_in": 10}}
    return ("plan", plan, site), ("plan", move(plan, "a", dy=-1), site), set()


def stair_case(key, good, bad):
    base = good_project(150)
    fail = copy.deepcopy(base)
    fail["stair"][key] = bad
    return ("project", base), ("project", fail), set()


def plot_width_case():
    return ("project", good_project(150, width=20)), ("project", good_project(150, width=19)), set()


SPECIAL = {
    "plot.min_width": plot_width_case,
    "setback.nala.extra": nala_case,
    "setback.non_rectangular_min": odd_plot_case,
    "setback.chamfer.road_30_59ft": lambda: chamfer_case(30),
    "setback.chamfer.road_60_109ft": lambda: chamfer_case(60),
    "setback.chamfer.road_110ft_plus": lambda: chamfer_case(120),
    "room.habitable.min_area": lambda: room_case(room("bedroom", 10, 10, 10), room("bedroom", 9, 11, 10)),
    "room.habitable.min_width": lambda: room_case(room("bedroom", 8, 13, 11), room("bedroom", 7.5, 16, 12)),
    "room.kitchen.min_area": lambda: room_case(room("kitchen", 6, 8.5, 8), room("kitchen", 6.5, 7, 8)),
    "room.kitchen.min_width": lambda: room_case(room("kitchen", 6, 12, 11), room("kitchen", 5.5, 12, 11)),
    "room.wc.min_area": lambda: room_case(room("wc", 3.5, 4.3, 2), room("wc", 3.6, 4, 2)),
    "room.wc.min_width": lambda: room_case(room("wc", 3.5, 6, 2), room("wc", 3, 6, 2)),
    "room.shower.min_area": lambda: room_case(room("bath", 3.75, 4, 2), room("bath", 3.6, 4, 2)),
    "room.shower.min_width": lambda: room_case(room("bath", 3.5, 6, 2), room("bath", 3, 6, 2)),
    "room.bath_wc_combined.min_area": lambda: room_case(room("bath_wc", 5, 7, 2), room("bath_wc", 5, 6.8, 2)),
    "room.bath_wc_combined.min_width": lambda: room_case(room("bath_wc", 4.5, 9, 2), room("bath_wc", 4, 10, 2)),
    "room.habitable.min_clear_height": lambda: room_case(room("bedroom", 10, 12, 15), room("bedroom", 10, 12, 15), 9.5, 9.25),
    "room.kitchen.min_clear_height": lambda: room_case(room("kitchen", 8, 8, 10), room("kitchen", 8, 8, 10), 8, 7.75),
    "room.bath_wc.min_clear_height": lambda: room_case(room("bath_wc", 5, 8, 3), room("bath_wc", 5, 8, 3), 8, 7.75),
    "room.garage_porch.min_clear_height": lambda: room_case(room("porch", 10, 10, 0), room("porch", 10, 10, 0), 7.5, 7.25),
    "room.passage.min_clear_height": lambda: room_case(room("passage", 4, 10, 0), room("passage", 4, 10, 0), 7.5, 7.25),
    "vent.habitable.opening_min": lambda: room_case(room("bedroom", 10, 12, 12), room("bedroom", 10, 12, 11.9)),
    "vent.kitchen.permanent_opening_min": lambda: room_case(room("kitchen", 8, 10, 12), room("kitchen", 8, 10, 11.9)),
    "vent.wc_bath.opening_min": lambda: room_case(room("wc", 4, 5, 2), room("wc", 4, 5, 1.9)),
    "vent.other_room.opening_min": lambda: room_case(room("store", 5, 6, 2.25), room("store", 5, 6, 2.2)),
    "vent.garage.opening_min": lambda: room_case(room("garage", 10, 18, 9), room("garage", 10, 18, 8.9)),
    "stair.house.riser_max": lambda: stair_case("riser_in", 7, 7.25),
    "stair.house.tread_min": lambda: stair_case("tread_in", 9, 8.75),
    "stair.house.min_width": lambda: stair_case("width_ft", 3, 2.75),
}


def cases_for(rid):
    if rid in SPECIAL:
        return SPECIAL[rid]()
    rule = pack().get(rid)
    if rule.get("plot_band"):
        return band_cases(rule)
    raise AssertionError(f"{rid} is checked but has no test case")


CHECKED = sorted(r for r in pack().ids if is_checked(r))


def test_every_checked_rule_has_cases():
    assert len(CHECKED) >= 50
    for rid in CHECKED:
        cases_for(rid)                      # raises if a rule has no case


@pytest.mark.parametrize("rid", CHECKED)
def test_rule_passes(rid):
    ok, _, _ = cases_for(rid)
    rep = run(ok)
    assert rep.passed, [r.message() for r in rep.fails]
    mine = [r for r in rep.rows if r.rule_id == rid]
    assert mine, f"{rid} was not checked at all on its passing case"
    assert all(r.status == "pass" for r in mine)


@pytest.mark.parametrize("rid", CHECKED)
def test_rule_fails(rid):
    _, bad, also = cases_for(rid)
    rep = run(bad)
    assert set(rep.failed_rule_ids()) == {rid} | also, [r.message() for r in rep.fails]
    row = next(r for r in rep.fails if r.rule_id == rid).to_dict()
    assert row["measured"] is not None and row["limit"] is not None
    assert row["clause"], "a flag must give its clause"
    assert row["element"]["label"]
    assert ("assumed limit" in row["message"]) == row["assumed"]
