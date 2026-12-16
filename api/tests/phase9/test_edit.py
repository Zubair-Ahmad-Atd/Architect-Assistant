"""Step 2: move a wall or a door; columns stay locked; touched rooms re-solved and re-checked.
The roadmap check "re-check after an edit finishes in under 2 seconds" is test_recheck_under_2s
(here, without the database) and test_api.py::test_edit_round_trip_under_2s (through the API)."""
import time

import pytest

from app.layout.edit import EditError, EditIn, apply_edit
from app.layout.openings import columns_in_rooms, rect

from .helpers import built, plan_files

NAMES = [p.stem for p in plan_files()]


def E(**kw):
    return EditIn.model_validate({"edit": kw}).edit


def room(plan, rid):
    return next(r for f in plan["floors"] for r in f["rooms"] if r["id"] == rid)


def interior_walls(plan, level):
    """(room id, side, line) of walls shared with another room on that floor."""
    from app.layout.openings import shared_wall
    f = next(f for f in plan["floors"] if f["level"] == level)
    out = []
    for a in f["rooms"]:
        for b in f["rooms"]:
            if a is b:
                continue
            sw = shared_wall(a, b)
            if not sw:
                continue
            x0, y0, x1, y1 = rect(a)
            side = {("x", x1): "right", ("x", x0): "left", ("y", y1): "top", ("y", y0): "bottom"}.get((sw[0], sw[1]))
            if side:
                out.append((a["id"], side, sw[1]))
    return out


def try_moves(plan, dr, site, level, deltas=(1.0, -1.0, 0.5, -0.5, 1.5, -1.5)):
    """Yield successful single-wall edits (for timing)."""
    for rid, side, line in interior_walls(plan, level):
        for d in deltas:
            try:
                yield apply_edit(plan, dr, site, E(op="move_wall", level=level, room_id=rid, side=side, to_ft=line + d))
                break
            except EditError:
                continue


def test_move_shared_wall_moves_both_rooms_and_snaps_to_3_inches():
    plan, dr, site = built("120-20x54-G+1-a")
    lounge, stair = room(plan, "L0-4"), room(plan, "L0-stair")
    top = lounge["y_ft"] + lounge["length_ft"]
    out = apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-4", side="top", to_ft=top + 1.1))
    p = out["plan"]
    assert room(p, "L0-4")["length_ft"] == pytest.approx(lounge["length_ft"] + 1.0)      # 1.1 snapped to 1.0
    assert room(p, "L0-stair")["y_ft"] == pytest.approx(stair["y_ft"] + 1.0)
    assert room(p, "L0-stair")["length_ft"] == pytest.approx(stair["length_ft"] - 1.0)
    assert set(out["touched"]) == {"L0-4", "L0-stair"}
    assert out["check"]["reachable"] and out["check"]["columns_in_rooms"] == []
    # the floor above is not touched
    assert room(p, "L1-1") == room(plan, "L1-1")


def test_windows_and_doors_follow_the_moved_wall():
    plan, dr, site = built("120-20x54-G+1-a")
    out = apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-4", side="top", to_ft=36.5))
    p, d = out["plan"], out["drawing"]
    for f in p["floors"]:
        for r in f["rooms"]:
            got = sum(w["area_sqft"] for w in d["windows"] if w["room"] == r["id"])
            assert r["window_sqft"] == pytest.approx(got, abs=0.02)
    arch = next(x for x in d["doors"] if x["to"] == "L0-stair")
    st = room(p, "L0-stair")
    assert st["y_ft"] + 0.5 - 1e-6 <= arch["at_ft"] <= st["y_ft"] + st["length_ft"]


def test_too_narrow_is_refused_and_nothing_changes():
    plan, dr, site = built("120-20x54-G+1-a")
    before = (plan, dr)
    with pytest.raises(EditError, match="wide"):
        apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-4", side="top", to_ft=43.5))
    assert (plan, dr) == before


def test_past_the_plot_line_is_refused():
    plan, dr, site = built("120-20x54-G+1-a")
    with pytest.raises(EditError, match="plot line"):
        apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-1", side="bottom", to_ft=-2))


def test_running_into_another_room_is_refused():
    plan, dr, site = built("120-20x54-G+1-a")
    # the bath (L0-3) is 5 ft wide next to the airwell; pushing its right wall 9 ft runs into the lobby
    b = room(plan, "L0-3")
    with pytest.raises(EditError, match="run into"):
        apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-3", side="right",
                                     to_ft=b["x_ft"] + b["width_ft"] + 9))


def test_columns_stay_locked():
    """Moving a wall that carries a column in its middle would leave the column in a room: refused.
    Every such wall on the 4 sample plans is tried 2 ft each way."""
    refused = 0
    for name in NAMES:
        refused += _locked(name)
    assert refused >= 3


def test_columns_stay_locked_simple_case():
    from .helpers import one_floor, rect_site
    from app.layout.openings import build_drawing
    site = rect_site(40, 50)
    p = one_floor([("a", "bedroom", 5, 10, 12, 12), ("b", "bedroom", 17, 10, 12, 12),
                   ("c", "lounge", 5, 22, 24, 12), ("h", "passage", 29, 10, 4, 24)])
    p["grid"] = {"x_ft": [5, 17, 29, 33], "y_ft": [10, 22, 34]}
    plan, dr = build_drawing(p, site)
    assert any(c["x_ft"] == 17 and c["y_ft"] == 22 for c in dr["columns"])
    # column B2 (17, 34) is on the lounge's back wall; pushing that wall out leaves it in the lounge
    with pytest.raises(EditError, match="Columns stay"):
        apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="c", side="top", to_ft=36))
    # moving the wall between the two bedrooms is fine: every column is still on a wall
    out = apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="a", side="right", to_ft=15))
    assert out["plan"]["grid"] == plan["grid"] and out["check"]["columns_in_rooms"] == []


def _locked(name) -> int:
    plan, dr, site = built(name)
    cols = dr["columns"]
    refused = 0
    for f in plan["floors"]:
        for rid, side, line in interior_walls(plan, f["level"]):
            r = room(plan, rid)
            x0, y0, x1, y1 = rect(r)
            on = [c for c in cols if (side in ("left", "right") and abs(c["x_ft"] - line) < 0.01 and y0 + 1 < c["y_ft"] < y1 - 1)
                  or (side in ("top", "bottom") and abs(c["y_ft"] - line) < 0.01 and x0 + 1 < c["x_ft"] < x1 - 1)]
            if not on:
                continue
            for d in (2.0, -2.0):
                try:
                    out = apply_edit(plan, dr, site, E(op="move_wall", level=f["level"], room_id=rid, side=side, to_ft=line + d))
                except EditError as e:
                    if "Columns stay" in str(e):
                        refused += 1
                    continue
                # allowed only if the column is still on some wall
                assert columns_in_rooms(out["plan"], out["plan"]["grid"]) == []
                assert out["plan"]["grid"] == plan["grid"]
    return refused


def test_move_door_along_its_wall_and_refuse_off_the_wall():
    plan, dr, site = built("120-20x54-G+1-a")
    d = next(x for x in dr["doors"] if x["from"] == "L0-lobby" and x["to"] == "L0-4")
    out = apply_edit(plan, dr, site, E(op="move_door", door_id=d["id"], at_ft=d["at_ft"] + 4.1))
    nd = next(x for x in out["drawing"]["doors"] if x["id"] == d["id"])
    assert nd["at_ft"] == pytest.approx(d["at_ft"] + 4.0) and nd["pinned"]
    assert nd["points"][0][1] == pytest.approx(nd["at_ft"])
    with pytest.raises(EditError, match="shared wall"):
        apply_edit(plan, dr, site, E(op="move_door", door_id=d["id"], at_ft=d["at_ft"] + 30))


def test_moved_door_stays_after_another_edit_on_the_floor():
    plan, dr, site = built("120-20x54-G+1-a")
    d = next(x for x in dr["doors"] if x["from"] == "L0-lobby" and x["to"] == "L0-4")
    out = apply_edit(plan, dr, site, E(op="move_door", door_id=d["id"], at_ft=d["at_ft"] + 4))
    out2 = apply_edit(out["plan"], out["drawing"], site, E(op="move_wall", level=0, room_id="L0-1", side="top", to_ft=14.5))
    nd = next(x for x in out2["drawing"]["doors"] if x["id"] == d["id"])
    assert nd["at_ft"] == pytest.approx(d["at_ft"] + 4)


def test_flip_hinge_and_swing():
    plan, dr, site = built("120-20x54-G+1-a")
    d = next(x for x in dr["doors"] if x["kind"] == "door")
    out = apply_edit(plan, dr, site, E(op="flip_door", door_id=d["id"], what="hinge"))
    assert next(x for x in out["drawing"]["doors"] if x["id"] == d["id"])["hinge"] == 1 - d["hinge"]
    out = apply_edit(plan, dr, site, E(op="flip_door", door_id=d["id"], what="swing"))
    nd = next(x for x in out["drawing"]["doors"] if x["id"] == d["id"])
    assert nd["swing_dir"] == -d["swing_dir"] and nd["swing_into"] == d["from"]
    arch = next(x for x in dr["doors"] if x["kind"] == "arch")
    with pytest.raises(EditError):
        apply_edit(plan, dr, site, E(op="flip_door", door_id=arch["id"]))


def test_undo_gives_back_the_exact_plan():
    plan, dr, site = built("120-20x54-G+1-a")
    a = apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-4", side="top", to_ft=36.5))
    b = apply_edit(a["plan"], a["drawing"], site, E(op="move_wall", level=1, room_id="L1-1", side="bottom", to_ft=21.5))
    u1 = apply_edit(b["plan"], b["drawing"], site, E(op="undo"))
    assert u1["plan"] == a["plan"]
    u2 = apply_edit(u1["plan"], u1["drawing"], site, E(op="undo"))
    assert u2["plan"] == plan
    assert {k: v for k, v in u2["drawing"].items() if k not in ("history", "plan_hash")} == \
           {k: v for k, v in dr.items() if k not in ("history", "plan_hash")}
    with pytest.raises(EditError, match="Nothing to undo"):
        apply_edit(u2["plan"], u2["drawing"], site, E(op="undo"))


def test_rule_break_is_shown_not_hidden():
    plan, dr, site = built("120-20x54-G+1-a")
    out = apply_edit(plan, dr, site, E(op="move_wall", level=0, room_id="L0-1", side="bottom", to_ft=1.5))
    assert not out["check"]["passed"]
    assert any(r.startswith("setback.front") for r in out["check"]["failed_rules"])
    assert out["check"]["fails"][0]["message"]


def test_bad_edits_are_422_shapes():
    from pydantic import ValidationError
    for bad in ({"op": "move_wall", "level": 0, "room_id": "x", "side": "middle", "to_ft": 1},
                {"op": "explode"}, {"op": "move_door", "door_id": "d", "at_ft": float("nan")}):
        with pytest.raises(ValidationError):
            E(**bad)


@pytest.mark.parametrize("name", NAMES)
def test_recheck_under_2s(name):
    """Roadmap check: re-check after an edit finishes in under 2 seconds (every edit, 4 plans)."""
    plan, dr, site = built(name)
    n = 0
    worst = 0.0
    for lv in sorted(f["level"] for f in plan["floors"]):
        for out in try_moves(plan, dr, site, lv):
            t = time.perf_counter()
            apply_edit(out["plan"], out["drawing"], site, E(op="undo"))
            worst = max(worst, out["ms"] / 1000, time.perf_counter() - t)
            n += 1
    print(f"\n  {name}: {n} wall edits, slowest edit + re-check {worst * 1000:.0f} ms", flush=True)
    assert n >= 5
    assert worst < 2.0
