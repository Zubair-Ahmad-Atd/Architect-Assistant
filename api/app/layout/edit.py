"""Edits on the 2D plan (Phase 9, step 2): move a wall, move or flip a door, undo.
Phase 10B adds: add_door, edit_door (move/resize), delete_door, add_window, edit_window
(move/resize/kind), delete_window. See app/layout/user_openings.py.

Columns stay locked. The column grid (plan.grid) never moves. A wall can be moved only where
no column of that grid would end up standing inside a room; otherwise the edit is refused and
nothing changes.

After every edit the touched rooms are re-solved and the whole plan is re-checked:
  1. the rooms whose box changed are the "touched" rooms;
  2. doors and windows are worked out again on the floors they are on (a door the user moved,
     or any door whose place still fits, stays where it was);
  3. every room's window_sqft is set from the windows drawn;
  4. the Phase 5 rules check runs on the whole plan, plus "no column in a room" and "every room
     can be reached from the main door".
This takes well under 2 seconds (the test checks it on the 4 sample plans).

Every edit is returned with what it changed and how long it took (ms). The edit is only saved
when it is allowed; a refused edit gives a plain reason and changes nothing.
"""
from __future__ import annotations

import copy
import time
from typing import Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field
from shapely.geometry import Polygon

from app.layout.openings import (MIN_CORNER, build_drawing, columns_in_rooms, door_fits, plan_hash, r2, rbox,
                                 reach_check, rect, shared_wall, site_of, pts)
from app.rules.engine import check_plan
from app.site.models import Site

SNAP = 0.25                  # walls snap to 3 inches
MIN_SIDE = {"other": 2.0, "store": 3.0, "wc": 3.0, "bath": 3.0, "bath_wc": 3.0, "passage": 3.0}
MIN_SIDE_DEFAULT = 4.0       # no room narrower than 4 ft after an edit (rules may still ask more)
HISTORY = 15                 # undo steps kept


class EditError(Exception):
    """An edit that is not allowed. str(e) is shown to the user."""


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class MoveWall(Strict):
    op: Literal["move_wall"]
    level: int = Field(ge=-1, le=10)
    room_id: str = Field(min_length=1, max_length=40)
    side: Literal["left", "right", "top", "bottom"]
    to_ft: float = Field(ge=-5000, le=5000)        # new x (left/right) or y (top/bottom) of that wall


class MoveDoor(Strict):
    op: Literal["move_door"]
    door_id: str = Field(min_length=1, max_length=60)
    at_ft: float = Field(ge=-5000, le=5000)        # new start of the door along its wall


class FlipDoor(Strict):
    op: Literal["flip_door"]
    door_id: str = Field(min_length=1, max_length=60)
    what: Literal["hinge", "swing"] = "hinge"


class Undo(Strict):
    op: Literal["undo"]


# Phase 10B: add, change and delete doors and windows
class AddDoor(Strict):
    op: Literal["add_door"]
    level: int = Field(ge=-1, le=10)
    x_ft: float = Field(ge=-5000, le=5000)         # a point on (or near) the wall, where the door's middle goes
    y_ft: float = Field(ge=-5000, le=5000)
    width_ft: float = Field(default=3.0, ge=2, le=6)


class EditDoor(Strict):
    op: Literal["edit_door"]
    door_id: str = Field(min_length=1, max_length=60)
    at_ft: Optional[float] = Field(default=None, ge=-5000, le=5000)
    width_ft: Optional[float] = Field(default=None, ge=2, le=6)


class DeleteDoor(Strict):
    op: Literal["delete_door"]
    door_id: str = Field(min_length=1, max_length=60)


class AddWindow(Strict):
    op: Literal["add_window"]
    level: int = Field(ge=-1, le=10)
    x_ft: float = Field(ge=-5000, le=5000)
    y_ft: float = Field(ge=-5000, le=5000)
    width_ft: float = Field(default=4.0, ge=1, le=10)
    kind: Optional[Literal["window", "high", "vent"]] = None    # None: the best kind for that wall and room


class EditWindow(Strict):
    op: Literal["edit_window"]
    window_id: str = Field(min_length=1, max_length=60)
    at_ft: Optional[float] = Field(default=None, ge=-5000, le=5000)
    width_ft: Optional[float] = Field(default=None, ge=1, le=10)
    kind: Optional[Literal["window", "high", "vent"]] = None


class DeleteWindow(Strict):
    op: Literal["delete_window"]
    window_id: str = Field(min_length=1, max_length=60)


Edit = Union[MoveWall, MoveDoor, FlipDoor, Undo, AddDoor, EditDoor, DeleteDoor, AddWindow, EditWindow, DeleteWindow]
OPENING_OPS = (AddDoor, EditDoor, DeleteDoor, AddWindow, EditWindow, DeleteWindow)


class EditIn(Strict):
    edit: Edit = Field(discriminator="op")
    dry_run: bool = False


def snap(v: float) -> float:
    return round(v / SNAP) * SNAP


def _floor(plan: dict, level: int) -> dict:
    for f in plan["floors"]:
        if f["level"] == level:
            return f
    raise EditError(f"There is no floor {level} in the plan.")


def wall_run(floor: dict, room: dict, side: str) -> tuple[str, float, list[tuple[dict, str]]]:
    """Every room edge that moves with this wall: edges on the same line that overlap it, and
    edges that overlap those, and so on (a long lounge wall drags both small rooms across)."""
    axis = "x" if side in ("left", "right") else "y"
    x0, y0, x1, y1 = rect(room)
    line = {"left": x0, "right": x1, "bottom": y0, "top": y1}[side]
    edges = []
    for r in floor["rooms"]:
        a0, b0, a1, b1 = rect(r)
        if axis == "x":
            for sd, at in (("left", a0), ("right", a1)):
                if abs(at - line) < 1e-4:
                    edges.append((r, sd, b0, b1))
        else:
            for sd, at in (("bottom", b0), ("top", b1)):
                if abs(at - line) < 1e-4:
                    edges.append((r, sd, a0, a1))
    start = next(e for e in edges if e[0] is room and e[1] == side)
    run = [start]
    spans = [(start[2], start[3])]
    changed = True
    while changed:
        changed = False
        for e in edges:
            if e in run:
                continue
            if any(min(e[3], b) - max(e[2], a) > 1e-4 for a, b in spans):
                run.append(e)
                spans.append((e[2], e[3]))
                changed = True
    return axis, line, [(r, sd) for r, sd, _, _ in run]


def move_wall(plan: dict, grid: dict | None, site: Site, e: MoveWall) -> tuple[dict, list[str]]:
    plan = copy.deepcopy(plan)
    floor = _floor(plan, e.level)
    room = next((r for r in floor["rooms"] if r["id"] == e.room_id), None)
    if room is None:
        raise EditError("That room is not on this floor.")
    axis, line, run = wall_run(floor, room, e.side)
    to = snap(e.to_ft)
    if abs(to - line) < 1e-6:
        raise EditError("The wall is already there.")
    touched = []
    for r, sd in run:
        x0, y0, x1, y1 = rect(r)
        if sd == "left":
            x0 = to
        elif sd == "right":
            x1 = to
        elif sd == "bottom":
            y0 = to
        else:
            y1 = to
        w, l = x1 - x0, y1 - y0
        least = MIN_SIDE.get(r["type"], MIN_SIDE_DEFAULT)
        if w < least - 1e-6 or l < least - 1e-6:
            raise EditError(f"{r.get('name') or r['id']} would be only {min(w, l):g} ft wide "
                            f"(at least {least:g} ft). Move the wall less.")
        r["x_ft"], r["y_ft"], r["width_ft"], r["length_ft"] = r2(x0), r2(y0), r2(w), r2(l)
        touched.append(r["id"])
    # nothing may overlap, nothing may leave the plot
    plot = Polygon(site.shape.corners).buffer(1e-6)
    boxes = [(r, rbox(r)) for r in floor["rooms"]]
    for i, (a, ba) in enumerate(boxes):
        if a["id"] in touched and not plot.covers(ba):
            raise EditError(f"{a.get('name') or a['id']} would go past the plot line.")
        for b, bb in boxes[:i]:
            if (a["id"] in touched or b["id"] in touched) and ba.intersection(bb).area > 0.01:
                raise EditError(f"{a.get('name') or a['id']} would run into {b.get('name') or b['id']}. "
                                f"Move the wall less, or move the other wall first.")
    if grid:
        bad = columns_in_rooms(plan, grid)
        if bad:
            raise EditError("Columns stay where they are, and this would put a " + bad[0] +
                            ". Keep the wall on the column line.")
    return plan, touched


def _stack_warnings(plan: dict, touched: list[str]) -> list[str]:
    """Stairs and toilets should stay above each other. A warning, not a refusal."""
    out = []
    floors = sorted(plan["floors"], key=lambda f: f["level"])
    by_id = {r["id"]: (f["level"], r) for f in floors for r in f["rooms"]}
    for rid in touched:
        lv, r = by_id[rid]
        if r["type"] != "stair":
            continue
        for f in floors:
            if abs(f["level"] - lv) != 1:
                continue
            for o in f["rooms"]:
                if o["type"] == "stair" and rbox(o).intersection(rbox(r)).area < 0.9 * min(rbox(o).area, rbox(r).area):
                    out.append(f"The stair on floor {lv} no longer lines up with the stair on floor {f['level']}.")
    return out


def _door(drawing: dict, door_id: str) -> dict:
    d = next((d for d in drawing["doors"] if d["id"] == door_id and d["level"] is not None), None)
    if d is None:
        raise EditError("That door is not in the drawing.")
    return d


def move_door(plan: dict, drawing: dict, e: MoveDoor) -> dict:
    drawing = copy.deepcopy(drawing)
    d = _door(drawing, e.door_id)
    if not d.get("points"):
        raise EditError("This opening cannot be moved.")
    rooms = {r["id"]: r for f in plan["floors"] for r in f["rooms"]}
    at = snap(e.at_ft)
    if d["from"] == "outside":
        x0, y0, x1, y1 = rect(rooms[d["to"]])
        s, en = (y0, y1) if d["axis"] == "x" else (x0, x1)
    else:
        sw = shared_wall(rooms[d["from"]], rooms[d["to"]])
        if sw is None:
            raise EditError("These two rooms no longer share a wall.")
        _, _, s, en = sw
    others = [o for o in drawing["doors"] if o is not d]
    if not door_fits(d["axis"], d["line"], s, en, at, d["width_ft"], drawing["columns"], others, d["level"]):
        lo, hi = s + MIN_CORNER, en - MIN_CORNER - d["width_ft"]
        raise EditError(f"The door must stay on the shared wall ({lo:g} to {hi:g} ft), clear of columns "
                        f"and other doors.")
    d["at_ft"] = r2(at)
    d["points"] = pts(d["axis"], d["line"], r2(at), r2(at + d["width_ft"]))
    d["pinned"] = True
    return drawing


def flip_door(drawing: dict, e: FlipDoor) -> dict:
    drawing = copy.deepcopy(drawing)
    d = _door(drawing, e.door_id)
    if "hinge" not in d:
        raise EditError("An open arch has no leaf to flip.")
    if e.what == "hinge":
        d["hinge"] = 1 - d["hinge"]
    else:
        d["swing_dir"] = -d["swing_dir"]
        d["swing_into"] = d["from"] if d["swing_into"] == d["to"] else d["to"]
    d["pinned"] = True
    return drawing


def opening_edit(plan: dict, drawing: dict, site: Site, e) -> tuple[dict, dict, list[str], str]:
    """Phase 10B: add / change / delete one door or window. Returns (plan, drawing, touched, message)."""
    from app.layout import user_openings as uo
    plan, drawing = copy.deepcopy(plan), copy.deepcopy(drawing)
    try:
        if isinstance(e, AddDoor):
            d, msg = uo.add_door(plan, drawing, site, e.level, e.x_ft, e.y_ft, e.width_ft)
            touched = [x for x in (d["from"], d["to"]) if x != "outside"]
        elif isinstance(e, (EditDoor, DeleteDoor)):
            d = _door(drawing, e.door_id)
            touched = [x for x in (d["from"], d["to"]) if x != "outside"]
            if isinstance(e, EditDoor):
                if e.at_ft is None and e.width_ft is None:
                    raise EditError("Nothing to change.")
                uo.edit_door(plan, drawing, site, d, e.at_ft, e.width_ft)
                msg = f"Door now {d['width_ft']:g} ft wide."
            else:
                msg = uo.delete_door(drawing, d)
        elif isinstance(e, AddWindow):
            w, msg = uo.add_window(plan, drawing, site, e.level, e.x_ft, e.y_ft, e.width_ft, e.kind)
            touched = [w["room"]]
        else:
            w = next((w for w in drawing["windows"] if w["id"] == e.window_id), None)
            if w is None:
                raise EditError("That window is not in the drawing.")
            touched = [w["room"]]
            if isinstance(e, EditWindow):
                if e.at_ft is None and e.width_ft is None and e.kind is None:
                    raise EditError("Nothing to change.")
                uo.edit_window(plan, drawing, site, w, e.at_ft, e.width_ft, e.kind)
                msg = f"Window now {w['width_ft']:g} ft wide."
            else:
                msg = uo.delete_window(drawing, w)
    except uo.OpeningError as err:
        raise EditError(str(err)) from None
    uo.window_areas(plan, drawing["windows"])
    return plan, drawing, touched, msg


def recheck(plan: dict, drawing: dict, site: Site) -> dict:
    rep = check_plan(plan, site).to_dict()
    ok_reach, missed = reach_check(plan, drawing)
    cols = columns_in_rooms(plan, plan.get("grid") or {})
    return {"passed": rep["passed"] and ok_reach and not cols,
            "rules_passed": rep["passed"], "failed_rules": rep["failed_rules"], "counts": rep["counts"],
            "fails": [r for r in rep["results"] if r["status"] == "fail"],
            "rule_pack": rep["rule_pack"]["label"],
            "reachable": ok_reach, "unreached": missed, "columns_in_rooms": cols}


def _snapshot(plan: dict, drawing: dict) -> dict:
    return {"plan": plan, "drawing": {k: v for k, v in drawing.items() if k != "history"}}


def apply_edit(plan: dict, drawing: dict, site: Site | dict, edit: Edit, brief: dict | None = None) -> dict:
    """Apply one edit. Returns {plan, drawing, check, touched, warnings, ms}. Raises EditError."""
    t0 = time.perf_counter()
    site = site_of(site)
    history = list(drawing.get("history", []))
    warnings: list[str] = []
    if isinstance(edit, Undo):
        if not history:
            raise EditError("Nothing to undo.")
        last = history.pop()
        new_plan, new_drawing = last["plan"], {**last["drawing"], "history": history}
        touched = [r["id"] for f in new_plan["floors"] for r in f["rooms"]]
    elif isinstance(edit, MoveWall):
        new_plan, touched = move_wall(plan, plan.get("grid"), site, edit)
        levels = {edit.level}
        new_plan, new_drawing = build_drawing(new_plan, site, brief, previous=drawing, floors=levels,
                                              column_sizes={c["id"]: (c["b_in"], c["h_in"]) for c in drawing["columns"]})
        warnings += _stack_warnings(new_plan, touched)
        if edit.level == min(f["level"] for f in new_plan["floors"]) and new_drawing.get("ramp") is None \
                and drawing.get("ramp"):
            new_drawing["ramp"] = drawing["ramp"]
    elif isinstance(edit, MoveDoor):
        new_drawing = move_door(plan, drawing, edit)
        new_plan = plan
        d = _door(new_drawing, edit.door_id)
        touched = [x for x in (d["from"], d["to"]) if x != "outside"]
    elif isinstance(edit, OPENING_OPS):
        new_plan, new_drawing, touched, msg = opening_edit(plan, drawing, site, edit)
        warnings.append(msg)
    else:
        new_drawing = flip_door(drawing, edit)
        new_plan = plan
        d = _door(new_drawing, edit.door_id)
        touched = [x for x in (d["from"], d["to"]) if x != "outside"]
    if not isinstance(edit, Undo):
        history.append(_snapshot(plan, drawing))
        new_drawing["history"] = history[-HISTORY:]
    new_drawing["plan_hash"] = plan_hash(new_plan)
    check = recheck(new_plan, new_drawing, site)
    ms = round((time.perf_counter() - t0) * 1000, 1)
    return {"plan": new_plan, "drawing": new_drawing, "check": check, "touched": touched,
            "warnings": warnings, "ms": ms}
