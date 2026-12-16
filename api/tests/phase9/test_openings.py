"""Step 1: doors from how people move, windows from side scores and sun, high windows on
tight sides, a ramp when needed. Runs on the 4 sample plans (no solver, a few seconds)."""
import pytest
from shapely.geometry import box

from app.layout.openings import (build_drawing, columns_in_rooms, reach_check, required_opening, shared_wall,
                                 swing_box)
from app.rules.engine import check_plan

from .helpers import ELDERLY, built, load, one_floor, plan_files, rect_site

NAMES = [p.stem for p in plan_files()]


def test_there_are_five_sample_plans():
    assert len(NAMES) == 5


@pytest.mark.parametrize("name", NAMES)
def test_every_room_reachable_from_the_main_door(name):
    plan, dr, _ = built(name)
    ok, missed = reach_check(plan, dr)
    assert ok, missed
    mains = [d for d in dr["doors"] if d["kind"] == "main"]
    assert len(mains) == 1
    ground = min(f["level"] for f in plan["floors"])
    assert mains[0]["level"] == ground
    # Door problems must not happen; a stair or store short of window area is only a note.
    assert not any("door" in n.lower() for n in dr["notes"]), dr["notes"]
    assert len(dr["notes"]) == len(set(dr["notes"])), dr["notes"]


@pytest.mark.parametrize("name", NAMES)
def test_doors_sit_on_shared_walls_clear_of_columns(name):
    plan, dr, _ = built(name)
    rooms = {r["id"]: r for f in plan["floors"] for r in f["rooms"]}
    for d in dr["doors"]:
        if not d["points"] or d["from"] == "outside":
            continue
        sw = shared_wall(rooms[d["from"]], rooms[d["to"]])
        assert sw is not None and sw[0] == d["axis"] and abs(sw[1] - d["line"]) < 1e-6
        assert sw[2] - 1e-6 <= d["at_ft"] and d["at_ft"] + d["width_ft"] <= sw[3] + 1e-6
        for c in dr["columns"]:
            across, along = (c["x_ft"], c["y_ft"]) if d["axis"] == "x" else (c["y_ft"], c["x_ft"])
            if abs(across - d["line"]) <= 0.4:
                assert along <= d["at_ft"] - 0.4 + 1e-6 or along >= d["at_ft"] + d["width_ft"] + 0.4 - 1e-6, (d, c)


@pytest.mark.parametrize("name", NAMES)
def test_doors_swing_into_the_room_they_serve_and_never_clash(name):
    plan, dr, _ = built(name)
    rooms = {r["id"]: r for f in plan["floors"] for r in f["rooms"]}
    leaves = [d for d in dr["doors"] if d["kind"] in ("door", "main")]
    for d in leaves:
        assert d["swing_into"] == d["to"]
        sb = swing_box(d)
        into = rooms[d["to"]]
        assert box(into["x_ft"], into["y_ft"], into["x_ft"] + into["width_ft"],
                   into["y_ft"] + into["length_ft"]).buffer(1e-6).covers(sb)
    for i, a in enumerate(leaves):
        for b in leaves[:i]:
            if a["level"] == b["level"]:
                assert swing_box(a).intersection(swing_box(b)).area <= 0.05


@pytest.mark.parametrize("name", NAMES)
def test_bath_opens_from_its_bedroom_and_stair_lobby_is_an_arch(name):
    plan, dr, _ = built(name)
    rooms = {r["id"]: r for f in plan["floors"] for r in f["rooms"]}
    into = {d["to"]: d for d in dr["doors"]}
    for rid, r in rooms.items():
        if r["type"] in ("bath", "bath_wc") and "(bedroom" in (r.get("name") or "").lower():
            assert rooms[into[rid]["from"]]["type"] == "bedroom", r
    for d in dr["doors"]:
        pair = {rooms.get(d["from"], {}).get("type"), rooms.get(d["to"], {}).get("type")}
        if pair == {"stair", "passage"}:
            assert d["kind"] == "arch"


@pytest.mark.parametrize("name", NAMES)
def test_windows_meet_the_rules_and_plan_window_area_is_the_drawn_one(name):
    plan, dr, site = built(name)
    rep = check_plan(plan, site).to_dict()
    assert rep["passed"], rep["failed_rules"]
    got = {}
    for w in dr["windows"]:
        got[w["room"]] = got.get(w["room"], 0) + w["area_sqft"]
        assert abs(w["area_sqft"] - w["width_ft"] * (w["head_ft"] - w["sill_ft"])) < 0.02
    for f in plan["floors"]:
        for r in f["rooms"]:
            assert abs(r["window_sqft"] - got.get(r["id"], 0)) < 0.02
            need = required_opening(r)
            if need > 0 and r["type"] != "stair":
                assert r["window_sqft"] >= need - 1e-6, r


@pytest.mark.parametrize("name", NAMES)
def test_same_plan_same_drawing(name):
    a = built(name)[1]
    b = built(name)[1]
    assert a == b


@pytest.mark.parametrize("name", NAMES)
def test_no_locked_column_inside_a_room(name):
    plan, dr, _ = built(name)
    assert columns_in_rooms(plan, plan["grid"]) == []


# --------------------------------------------------------------------------- windows by side
def _win(rooms, site):
    plan, dr = build_drawing(one_floor(rooms), site)
    return plan, dr


def test_wide_open_side_gets_a_normal_window():
    # 30 ft wide plot, room 10 ft in from the left plot line
    plan, dr = _win([("bed", "bedroom", 10, 10, 12, 12), ("hall", "passage", 22, 10, 4, 12)], rect_site(30, 40))
    ws = [w for w in dr["windows"] if w["room"] == "bed"]
    assert ws and all(w["kind"] == "window" and w["sill_ft"] == 3.0 for w in ws)


def test_tight_side_gets_a_high_window():
    # the bedroom's only outside walls are 2 ft from the side plot lines -> high windows
    site = rect_site(16, 40)
    plan, dr = _win([("bed", "bedroom", 2, 10, 12, 12), ("a", "passage", 2, 5, 12, 5), ("b", "passage", 2, 22, 12, 8)], site)
    ws = [w for w in dr["windows"] if w["room"] == "bed"]
    assert ws and all(w["kind"] == "high" and w["sill_ft"] == 6.0 for w in ws), ws
    assert all("only 2 ft open" in w["why"] for w in ws)


def test_wall_on_the_plot_line_gets_no_opening():
    site = rect_site(12, 40)
    plan, dr = _win([("bed", "bedroom", 0, 10, 12, 12), ("a", "passage", 0, 5, 12, 5), ("b", "passage", 0, 22, 12, 8)], site)
    assert [w for w in dr["windows"] if w["room"] == "bed"] == []
    assert any("bed" in n and "not enough outside wall" in n for n in dr["notes"])


def test_bedroom_facing_a_mosque_gets_a_high_window():
    site = rect_site(30, 40, tags={3: {"tag": "mosque"}})              # left side = mosque
    plan, dr = _win([("bed", "bedroom", 6, 10, 12, 12), ("a", "passage", 6, 5, 12, 5), ("b", "passage", 6, 22, 12, 8),
                     ("c", "passage", 18, 10, 12, 12)], site)
    ws = [w for w in dr["windows"] if w["room"] == "bed"]
    assert ws and all(w["kind"] == "high" and w["tag"] == "mosque" for w in ws)


def test_window_goes_on_the_sunnier_side_first():
    # bedroom in the top-left corner: one wall faces north (top), one faces west (left).
    # Karachi sun scores: north 8, west 2 -> the first window is on the north wall.
    site = rect_site(40, 40, tags={1: {"tag": "open"}, 2: {"tag": "open"}, 3: {"tag": "open"}})
    plan, dr = _win([("bed", "bedroom", 6, 22, 12, 12), ("a", "passage", 18, 22, 4, 12), ("b", "passage", 6, 18, 16, 4)], site)
    ws = [w for w in dr["windows"] if w["room"] == "bed"]
    assert ws[0]["side"] == "top" and ws[0]["faces"] == "N"


def test_toilet_gets_a_ventilator():
    plan, dr = _win([("wc", "bath_wc", 6, 10, 5, 8), ("a", "passage", 11, 10, 4, 8)], rect_site(30, 40))
    ws = [w for w in dr["windows"] if w["room"] == "wc"]
    assert len(ws) == 1 and ws[0]["kind"] == "vent" and ws[0]["area_sqft"] >= 2


# --------------------------------------------------------------------------- ramp
def test_no_ramp_unless_the_brief_asks():
    assert built(NAMES[0])[1]["ramp"] is None


@pytest.mark.parametrize("name", ["240-40x54-G+1-corner-f", "400-40x90-G+1-c"])
def test_ramp_fits_at_1_in_12_on_bigger_plots(name):
    plan, dr, site = built(name, ELDERLY)
    r = dr["ramp"]
    assert r["needed"] and r["fits"]
    assert r["run_ft"] == r["rise_ft"] * 12
    x0, y0, x1, y1 = r["run"]
    assert max(x1 - x0, y1 - y0) == pytest.approx(r["run_ft"]) and min(x1 - x0, y1 - y0) == pytest.approx(4)
    ground = min(plan["floors"], key=lambda f: f["level"])
    for rm in ground["rooms"]:
        if rm["type"] != "porch":
            rb = box(rm["x_ft"], rm["y_ft"], rm["x_ft"] + rm["width_ft"], rm["y_ft"] + rm["length_ft"])
            assert rb.intersection(box(*r["run"])).area < 1e-6
            assert rb.intersection(box(*r["landing"])).area < 1e-6


def test_ramp_that_does_not_fit_is_reported():
    plan, dr, _ = built("120-20x54-G+1-a", {"household": {"disabled": True}})
    assert dr["ramp"]["needed"] and not dr["ramp"]["fits"]
    assert any("does not fit" in n for n in dr["notes"])


def test_hand_drawn_plan_without_lobby_still_gets_a_main_door_and_grid():
    site = rect_site(30, 50)
    plan, dr = build_drawing(one_floor([("liv", "living", 5, 5, 14, 14), ("bed", "bedroom", 5, 19, 12, 12),
                                        ("pas", "passage", 19, 5, 4, 26), ("wc", "bath_wc", 17, 19, 2, 1)][:3]), site)
    main = [d for d in dr["doors"] if d["kind"] == "main"]
    assert len(main) == 1 and main[0]["to"] in ("liv", "pas")
    assert plan.get("grid") and dr["columns"]
    assert reach_check(plan, dr)[0]
    assert load(NAMES[0])  # the sample files load
