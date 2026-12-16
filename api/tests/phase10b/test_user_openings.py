"""Phase 10B: add, change and delete doors and windows in the 2D editor (no database).
The user's changes must survive a wall move (the floor is worked out again then), undo must
take them back, and "Reset doors and windows" forgets them."""
import time

import pytest

from app.layout.edit import EditError, EditIn, apply_edit
from app.layout.openings import build_drawing

try:  # same trick as conftest.py
    from phase9.helpers import built
except ImportError:
    from tests.phase9.helpers import built

PLAN = "e2e-240-40x54-G+1"


def E(**kw):
    return EditIn.model_validate({"edit": kw}).edit


def run(state, **kw):
    plan, dr, site = state
    out = apply_edit(plan, dr, site, E(**kw))
    return (out["plan"], out["drawing"], site), out


def room(plan, rid):
    return next(r for f in plan["floors"] for r in f["rooms"] if r["id"] == rid)


def win(dr, wid):
    return next(w for w in dr["windows"] if w["id"] == wid)


def door(dr, did):
    return next((d for d in dr["doors"] if d["id"] == did), None)


@pytest.fixture
def state():
    return built(PLAN)


# ------------------------------------------------------------------ windows
def test_add_window_on_outside_wall_counts_for_the_rules(state):
    before = room(state[0], "L0-5")["window_sqft"]
    st, out = run(state, op="add_window", level=0, x_ft=36.2, y_ft=28.0, width_ft=2)
    w = next(w for w in st[1]["windows"] if w["id"].startswith("W-u"))
    assert w["room"] == "L0-5" and w["axis"] == "x" and w["line"] == 36.0 and w["width_ft"] == 2
    assert w["kind"] == "window" and w["sill_ft"] == 3 and w["head_ft"] == 7 and w["area_sqft"] == 8
    assert w["at_ft"] == pytest.approx(27.0)
    assert room(st[0], "L0-5")["window_sqft"] == pytest.approx(before + 8)
    with pytest.raises(EditError, match="No room for this window"):         # 3 ft does not fit there
        run(state, op="add_window", level=0, x_ft=36.2, y_ft=28.0, width_ft=3)
    assert "L0-5" in st[1]["manual_windows"] and out["touched"] == ["L0-5"]
    assert "Window added" in out["warnings"][0]


def test_window_on_inside_wall_is_refused(state):
    with pytest.raises(EditError, match="outside walls only"):
        run(state, op="add_window", level=0, x_ft=23.5, y_ft=22, width_ft=3)


def test_window_over_a_door_or_far_from_walls_is_refused(state):
    with pytest.raises(EditError, match="No room for this window"):
        run(state, op="add_window", level=0, x_ft=10.5, y_ft=5.0, width_ft=3)     # main door is here
    with pytest.raises(EditError, match="Click on a wall"):
        run(state, op="add_window", level=0, x_ft=18, y_ft=24, width_ft=3)        # middle of the lounge


def test_edit_window_resize_move_and_kind(state):
    st, _ = run(state, op="edit_window", window_id="W-L0-5-right-4", width_ft=4)
    w = win(st[1], "W-L0-5-right-4")
    assert w["width_ft"] == 4 and w["at_ft"] == pytest.approx(21.5)          # resized about its middle
    st, _ = run(st, op="edit_window", window_id="W-L0-5-right-4", kind="high")
    w = win(st[1], "W-L0-5-right-4")
    assert (w["kind"], w["sill_ft"], w["head_ft"], w["area_sqft"]) == ("high", 6, 7.5, 6)
    assert room(st[0], "L0-5")["window_sqft"] == pytest.approx(6)
    st, _ = run(st, op="edit_window", window_id="W-L0-5-right-4", at_ft=19.0)
    assert win(st[1], "W-L0-5-right-4")["at_ft"] == 19.0
    with pytest.raises(EditError, match="stay on its outside wall"):
        run(st, op="edit_window", window_id="W-L0-5-right-4", at_ft=28.0)       # past the room corner


def test_delete_window_is_flagged_by_the_rules_check(state):
    st, out = run(state, op="delete_window", window_id="W-L0-5-right-4")
    assert not any(w["room"] == "L0-5" for w in st[1]["windows"])
    assert room(st[0], "L0-5")["window_sqft"] == 0
    assert not out["check"]["passed"]                       # the bedroom has no window now


def test_manual_windows_survive_a_wall_move(state):
    st, _ = run(state, op="edit_window", window_id="W-L0-5-right-4", width_ft=3.5)
    st, _ = run(st, op="add_window", level=0, x_ft=36.0, y_ft=28.0, width_ft=2)
    mine = sorted((w["id"], w["at_ft"], w["width_ft"]) for w in st[1]["windows"] if w["room"] == "L0-5")
    # move the bedroom's left wall (with the lounge's right wall): the room is worked out again
    st, out = run(st, op="move_wall", level=0, room_id="L0-5", side="left", to_ft=24.0)
    after = sorted((w["id"], w["at_ft"], w["width_ft"]) for w in st[1]["windows"] if w["room"] == "L0-5")
    assert after == mine


# ------------------------------------------------------------------ doors
def test_add_door_between_two_rooms_and_undo(state):
    st, out = run(state, op="add_door", level=0, x_ft=20.0, y_ft=17.0, width_ft=3)
    d = next(d for d in st[1]["doors"] if d.get("user"))
    assert d["id"] == "D-u1" and {d["from"], d["to"]} == {"L0-7", "L0-2"} and d["axis"] == "y" and d["line"] == 17
    assert d["at_ft"] == 18.5 and d["width_ft"] == 3 and d["swing_into"] == "L0-7"   # into the smaller room
    assert d["hinge"] in (0, 1) and d["swing_dir"] == -1
    st2, _ = run(st, op="undo")
    assert not any(d.get("user") for d in st2[1]["doors"])


def test_add_outside_door(state):
    st, _ = run(state, op="add_door", level=0, x_ft=36.0, y_ft=28.0, width_ft=2.5)
    d = next(d for d in st[1]["doors"] if d.get("user"))
    assert d["from"] == "outside" and d["to"] == "L0-5" and d["line"] == 36.0


def test_door_on_a_window_or_column_is_refused(state):
    with pytest.raises(EditError, match="window is in the way"):
        run(state, op="add_door", level=0, x_ft=36.0, y_ft=23.5, width_ft=3)
    with pytest.raises(EditError, match="columns"):
        run(state, op="add_door", level=0, x_ft=12.0, y_ft=30.0, width_ft=3)     # grid column at x 12


def test_user_door_and_deleted_door_survive_a_wall_move(state):
    st, _ = run(state, op="add_door", level=0, x_ft=20.0, y_ft=17.0, width_ft=3)
    st, _ = run(st, op="delete_door", door_id="D-L0-2-L0-9")
    assert door(st[1], "D-L0-2-L0-9") is None
    assert {"level": 0, "from": "L0-2", "to": "L0-9"} in st[1]["removed_doors"]
    st, _ = run(st, op="move_wall", level=0, room_id="L0-5", side="left", to_ft=24.0)
    assert door(st[1], "D-L0-2-L0-9") is None                 # stays deleted
    u = door(st[1], "D-u1")
    assert u is not None and u["at_ft"] == 18.5


def test_resized_door_keeps_its_width(state):
    st, out = run(state, op="edit_door", door_id="D-L0-2-L0-5", width_ft=3.5)
    d = door(st[1], "D-L0-2-L0-5")
    assert d["width_ft"] == 3.5 and d["sized"] and d["at_ft"] == pytest.approx(17.25)
    st, _ = run(st, op="move_wall", level=0, room_id="L0-6", side="left", to_ft=30.0)
    assert door(st[1], "D-L0-2-L0-5")["width_ft"] == 3.5


def test_main_door_cannot_be_deleted(state):
    with pytest.raises(EditError, match="main door"):
        run(state, op="delete_door", door_id="D-main")


def test_reset_forgets_user_changes(state):
    st, _ = run(state, op="add_door", level=0, x_ft=20.0, y_ft=17.0, width_ft=3)
    st, _ = run(st, op="delete_window", window_id="W-L0-5-right-4")
    plan, dr = build_drawing(st[0], st[2], None)              # what POST .../drawing/rebuild does
    assert not any(d.get("user") for d in dr["doors"])
    assert any(w["room"] == "L0-5" for w in dr["windows"]) and dr["manual_windows"] == []


def test_each_opening_edit_is_quick(state):
    t = time.perf_counter()
    st, _ = run(state, op="add_window", level=0, x_ft=36.2, y_ft=28.0, width_ft=2)
    st, _ = run(st, op="add_door", level=0, x_ft=20.0, y_ft=17.0, width_ft=3)
    st, _ = run(st, op="edit_door", door_id="D-u1", width_ft=4)
    st, _ = run(st, op="delete_door", door_id="D-u1")
    assert (time.perf_counter() - t) / 4 < 2.0


def test_bad_input_is_refused_by_the_schema():
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        E(op="add_door", level=0, x_ft=1, y_ft=1, width_ft=9)
    with pytest.raises(ValidationError):
        E(op="edit_window", window_id="x", kind="skylight")
    with pytest.raises(ValidationError):
        E(op="delete_door", door_id="x", extra=1)
