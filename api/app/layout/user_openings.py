"""Doors and windows the user adds, deletes or resizes in the 2D editor (Phase 10B).

Phase 9 works out every door and window by itself. Phase 10B lets the user change them, and
keeps those changes when a wall is moved later (the floor is worked out again then):

  * A door the user ADDED has "user": true. It stays on the wall it was put on, as long as
    the same two rooms (or the room and the outside) still share that wall and it still fits
    clear of columns and other doors. Otherwise it is dropped and a note says so.
  * A door the user DELETED is remembered in drawing["removed_doors"] (level, from, to), so
    it is not put back by itself. "Reset doors and windows" forgets all of this.
  * A door the user RESIZED has "sized": true and keeps its width.
  * A room whose windows the user changed (moved, resized, added, deleted, changed kind) is in
    drawing["manual_windows"]. Its windows are then never placed by themselves again: the
    user's windows stay (moved onto the wall if the wall moved), or are dropped with a note.

Every user door and window passes the same checks as the automatic ones: on a real wall,
clear of corners, columns and other openings; windows only on outside walls, and only where
there is at least 1 ft open in front (like Phase 9).
"""
from __future__ import annotations

from app.layout.openings import (OPEN_FOR_HIGH, OPEN_FOR_WINDOW, WINDOW, WINDOW_END_GAP, WINDOW_MAX_W, Outside,
                                 _clear_of_columns, _clear_of_doors, door_fits, make_door, outside_walls, pts, r2,
                                 rect, shared_wall, subtract)

DOOR_MIN_W, DOOR_MAX_W = 2.0, 6.0
WINDOW_MIN = {"window": 2.0, "high": 1.5, "vent": 1.0}
NEAR_WALL_FT = 1.5             # a click this close to a wall picks that wall
WINDOW_GAP = 0.5               # between two windows on the same wall
SNAP = 0.25


class OpeningError(Exception):
    """Not allowed; str(e) is shown to the user."""


def snap(v: float) -> float:
    return round(v / SNAP) * SNAP


def floor_of(plan: dict, level: int) -> dict:
    for f in plan["floors"]:
        if f["level"] == level:
            return f
    raise OpeningError(f"There is no floor {level} in the plan.")


def room_at(floor: dict, x: float, y: float) -> dict | None:
    for r in floor["rooms"]:
        x0, y0, x1, y1 = rect(r)
        if x0 < x < x1 and y0 < y < y1:
            return r
    return None


def name(r: dict | None) -> str:
    return "the outside" if r is None else (r.get("name") or r["id"])


def wall_at(floor: dict, x: float, y: float) -> tuple[str, float, float, float, dict | None, dict | None]:
    """The room edge nearest the point (x, y), within NEAR_WALL_FT.
    Returns (axis, line, s, e, room on the - side, room on the + side). axis "x" = a wall at x = line.
    s..e is the length of wall the two sides share (one room side if the other side is outside)."""
    best = None
    for r in floor["rooms"]:
        x0, y0, x1, y1 = rect(r)
        for axis, line, s, e in (("x", x0, y0, y1), ("x", x1, y0, y1), ("y", y0, x0, x1), ("y", y1, x0, x1)):
            across, along = (x, y) if axis == "x" else (y, x)
            if not (s - 0.01 <= along <= e + 0.01):
                continue
            d = abs(across - line)
            if d <= NEAR_WALL_FT and (best is None or d < best[0] - 1e-9):
                best = (d, axis, line)
    if best is None:
        raise OpeningError("Click on a wall.")
    _, axis, line = best
    along = y if axis == "x" else x
    probe = 0.3
    pa = (line - probe, along) if axis == "x" else (along, line - probe)
    pb = (line + probe, along) if axis == "x" else (along, line + probe)
    lo, hi = room_at(floor, *pa), room_at(floor, *pb)
    if lo is None and hi is None:
        raise OpeningError("Click on a wall.")
    if lo is not None and hi is not None:
        sw = shared_wall(lo, hi)
        if sw is None or sw[0] != axis:
            raise OpeningError("These two rooms do not share a wall here.")
        _, _, s, e = sw
    else:
        r = lo or hi
        x0, y0, x1, y1 = rect(r)
        s, e = (y0, y1) if axis == "x" else (x0, x1)
    return axis, line, s, e, lo, hi


def _outs(plan: dict, floor: dict, site) -> list[Outside]:
    from app.site.score import score_site
    return outside_walls(floor, site, score_site(site))


def outside_piece(outs: list[Outside], room_id: str, axis: str, line: float, a: float, b: float) -> Outside | None:
    for o in outs:
        if o.room == room_id and o.axis == axis and abs(o.line - line) < 1e-4 and o.s - 1e-6 <= a and b <= o.e + 1e-6:
            return o
    return None


# --------------------------------------------------------------------------- doors
def _into(lo: dict | None, hi: dict | None) -> dict:
    """The room a new door swings into: the smaller, more private one (never a passage)."""
    rooms = [r for r in (lo, hi) if r is not None]
    if len(rooms) == 1:
        return rooms[0]
    open_types = {"passage", "lounge", "living", "porch", "stair"}
    pick = [r for r in rooms if r["type"] not in open_types] or rooms
    return min(pick, key=lambda r: r["width_ft"] * r["length_ft"])


def _door_wall(plan: dict, site, d: dict, outs: list[Outside] | None = None) -> tuple[float, float, float] | None:
    """(line, s, e) of the wall this door is on now, or None if its rooms no longer share one."""
    rooms = {r["id"]: r for f in plan["floors"] if f["level"] == d["level"] for r in f["rooms"]}
    if d["from"] == "outside":
        r = rooms.get(d["to"])
        if r is None:
            return None
        floor = floor_of(plan, d["level"])
        outs = outs if outs is not None else _outs(plan, floor, site)
        best = None
        for o in outs:
            if o.room == r["id"] and o.axis == d["axis"]:
                dist = abs(o.line - d["line"])
                if best is None or dist < best[0]:
                    best = (dist, o)
        if best is None or best[0] > 3:
            return None
        o = best[1]
        return o.line, o.s, o.e
    a, b = rooms.get(d["from"]), rooms.get(d["to"])
    if a is None or b is None:
        return None
    sw = shared_wall(a, b)
    if sw is None or sw[0] != d["axis"]:
        return None
    return sw[1], sw[2], sw[3]


def add_door(plan: dict, drawing: dict, site, level: int, x: float, y: float, width: float) -> tuple[dict, str]:
    floor = floor_of(plan, level)
    width = snap(width)
    if not DOOR_MIN_W <= width <= DOOR_MAX_W:
        raise OpeningError(f"A door is {DOOR_MIN_W:g} to {DOOR_MAX_W:g} ft wide.")
    axis, line, s, e, lo, hi = wall_at(floor, x, y)
    if lo is None or hi is None:
        r = lo or hi
        outs = _outs(plan, floor, site)
        along = y if axis == "x" else x
        o = next((o for o in outs if o.room == r["id"] and o.axis == axis and abs(o.line - line) < 1e-4
                  and o.s - 1e-6 <= along <= o.e + 1e-6), None)
        if o is None:
            raise OpeningError("This wall is not an outside wall of the room.")
        s, e = o.s, o.e
        frm, to = "outside", r["id"]
    else:
        into = _into(lo, hi)
        other = hi if into is lo else lo
        frm, to = other["id"], into["id"]
    if e - s < width - 1e-6:
        raise OpeningError(f"This wall is only {e - s:g} ft long; the door is {width:g} ft.")
    along = y if axis == "x" else x
    at = snap(min(max(along - width / 2, s), e - width))
    if any(dd["level"] == level and {dd["from"], dd["to"]} == {frm, to} and dd.get("points") for dd in drawing["doors"]):
        pass  # a second door between the same rooms is allowed (e.g. a lounge with two doors)
    if not door_fits(axis, line, s, e, at, width, drawing["columns"], drawing["doors"], level):
        raise OpeningError("No room for the door here: keep it clear of columns, corners and other doors.")
    if not _clear_of_windows(axis, line, at, width, drawing["windows"], level):
        raise OpeningError("A window is in the way. Move or delete the window first.")
    rooms = {r["id"]: r for r in floor["rooms"]}
    into = rooms[to]
    d = make_door(level, frm, to, axis, line, at, width, into, "door")
    n = 1 + sum(1 for dd in drawing["doors"] if dd.get("user"))
    while any(dd["id"] == f"D-u{n}" for dd in drawing["doors"]):
        n += 1
    d.update({"id": f"D-u{n}", "user": True, "pinned": True})
    drawing["doors"].append(d)
    return d, f"Door added between {name(rooms.get(frm))} and {name(into)}."


def _clear_of_windows(axis, line, at, w, windows, level, skip=None) -> bool:
    for o in windows:
        if o is skip or o["level"] != level or o["axis"] != axis or abs(o["line"] - line) > 1e-4:
            continue
        if not (at + w + WINDOW_GAP <= o["at_ft"] + 1e-6 or at >= o["at_ft"] + o["width_ft"] + WINDOW_GAP - 1e-6):
            return False
    return True


def edit_door(plan: dict, drawing: dict, site, door: dict, at: float | None, width: float | None) -> None:
    if not door.get("points"):
        raise OpeningError("This opening cannot be changed.")
    w = snap(width) if width is not None else door["width_ft"]
    if not DOOR_MIN_W <= w <= DOOR_MAX_W:
        raise OpeningError(f"A door is {DOOR_MIN_W:g} to {DOOR_MAX_W:g} ft wide.")
    p = snap(at) if at is not None else door["at_ft"]
    if width is not None and at is None:            # resize about the middle
        p = snap(door["at_ft"] + door["width_ft"] / 2 - w / 2)
    wall = _door_wall(plan, site, door)
    if wall is None:
        raise OpeningError("This door is no longer on a wall.")
    line, s, e = wall
    others = [o for o in drawing["doors"] if o is not door]
    if not door_fits(door["axis"], line, s, e, p, w, drawing["columns"], others, door["level"]):
        raise OpeningError(f"The door must stay on its wall ({s:g} to {e:g} ft), clear of columns and other doors.")
    if not _clear_of_windows(door["axis"], line, p, w, drawing["windows"], door["level"]):
        raise OpeningError("A window is in the way.")
    door.update({"at_ft": r2(p), "width_ft": r2(w), "line": r2(line), "points": pts(door["axis"], r2(line), r2(p), r2(p + w)),
                 "pinned": True})
    if width is not None:
        door["sized"] = True


def delete_door(drawing: dict, door: dict) -> str:
    if door.get("kind") == "main" or door["id"] == "D-main":
        raise OpeningError("Every house needs its main door. Move it instead.")
    if not door.get("points"):
        raise OpeningError("This opening cannot be deleted.")
    drawing["doors"] = [d for d in drawing["doors"] if d is not door]
    if not door.get("user"):
        rem = drawing.setdefault("removed_doors", [])
        key = {"level": door["level"], "from": door["from"], "to": door["to"]}
        if key not in rem:
            rem.append(key)
    return "Door deleted."


# --------------------------------------------------------------------------- windows
def _free(o: Outside, drawing: dict, level: int, skip: dict | None = None) -> list[tuple[float, float]]:
    free = [(o.s + WINDOW_END_GAP, o.e - WINDOW_END_GAP)]
    for c in drawing["columns"]:
        across, along = (c["x_ft"], c["y_ft"]) if o.axis == "x" else (c["y_ft"], c["x_ft"])
        if abs(across - o.line) <= 0.8:
            free = subtract(free, (along - 0.75, along + 0.75))
    for d in drawing["doors"]:
        if d["level"] == level and d.get("axis") == o.axis and abs(d.get("line", -1e9) - o.line) < 1e-4 and d.get("points"):
            free = subtract(free, (d["at_ft"] - 0.75, d["at_ft"] + d["width_ft"] + 0.75))
    for w in drawing["windows"]:
        if w is skip or w["level"] != level or w["axis"] != o.axis or abs(w["line"] - o.line) > 1e-4:
            continue
        free = subtract(free, (w["at_ft"] - WINDOW_GAP, w["at_ft"] + w["width_ft"] + WINDOW_GAP))
    return free


def _fits(spans, a, b) -> bool:
    return any(s - 1e-6 <= a and b <= e + 1e-6 for s, e in spans)


def _kind_ok(kind: str, o: Outside, room: dict) -> None:
    if o.open_ft < OPEN_FOR_HIGH:
        raise OpeningError(f"Less than {OPEN_FOR_HIGH:g} ft is open in front of this wall (plot line or a "
                           f"neighbour), so it cannot have a window.")
    if kind == "window" and o.open_ft < OPEN_FOR_WINDOW:
        raise OpeningError(f"Only {o.open_ft:g} ft is open in front of this wall; a normal window needs "
                           f"{OPEN_FOR_WINDOW:g} ft. Use a high window or a ventilator.")


def _why(o: Outside, kind: str) -> str:
    where = f"{o.tag} side" + (f", faces {o.faces}" if o.faces else "")
    what = "window" if kind == "window" else ("high window" if kind == "high" else "ventilator")
    return f"{what} set by you ({where}, {o.open_ft:g} ft open)"


def set_window_geometry(w: dict, o: Outside, kind: str, at: float, width: float) -> None:
    sill, head = WINDOW[kind]
    w.update({"kind": kind, "axis": o.axis, "line": r2(o.line), "side": o.side, "at_ft": r2(at), "width_ft": r2(width),
              "sill_ft": sill, "head_ft": head, "area_sqft": r2(width * (head - sill)),
              "points": pts(o.axis, r2(o.line), r2(at), r2(at + width)),
              "faces": o.faces, "tag": o.tag, "open_ft": o.open_ft})


def _check_width(kind: str, width: float) -> None:
    if not WINDOW_MIN[kind] <= width <= WINDOW_MAX_W:
        raise OpeningError(f"A {'window' if kind == 'window' else kind + ' window' if kind == 'high' else 'ventilator'} "
                           f"is {WINDOW_MIN[kind]:g} to {WINDOW_MAX_W:g} ft wide.")


def add_window(plan: dict, drawing: dict, site, level: int, x: float, y: float, width: float,
               kind: str | None) -> tuple[dict, str]:
    floor = floor_of(plan, level)
    axis, line, s, e, lo, hi = wall_at(floor, x, y)
    if lo is not None and hi is not None:
        raise OpeningError("Windows go on outside walls only. This wall is between two rooms.")
    room = lo or hi
    outs = _outs(plan, floor, site)
    along = y if axis == "x" else x
    o = next((o for o in outs if o.room == room["id"] and o.axis == axis and abs(o.line - line) < 1e-4
              and o.s - 1e-6 <= along <= o.e + 1e-6), None)
    if o is None:
        raise OpeningError("This is not an outside wall of the room.")
    if kind is None:
        kind = "vent" if room["type"] in ("wc", "bath", "bath_wc") else ("window" if o.open_ft >= OPEN_FOR_WINDOW else "high")
    _kind_ok(kind, o, room)
    width = snap(width)
    _check_width(kind, width)
    spans = _free(o, drawing, level)
    at = snap(along - width / 2)
    span = next(((a, b) for a, b in spans if a - 1e-6 <= along <= b + 1e-6), None)
    if span is None or span[1] - span[0] < width - 1e-6:
        raise OpeningError("No room for this window here: keep it clear of corners, columns, doors and other windows.")
    at = min(max(at, span[0]), span[1] - width)
    at = snap(at) if _fits(spans, snap(at), snap(at) + width) else at
    n = 1 + sum(1 for w in drawing["windows"] if w["id"].startswith("W-u"))
    while any(w["id"] == f"W-u{n}" for w in drawing["windows"]):
        n += 1
    w = {"id": f"W-u{n}", "level": level, "room": room["id"], "user": True, "why": _why(o, kind)}
    set_window_geometry(w, o, kind, at, width)
    drawing["windows"].append(w)
    _manual(drawing, room["id"])
    return w, f"Window added to {name(room)}."


def edit_window(plan: dict, drawing: dict, site, w: dict, at: float | None, width: float | None,
                kind: str | None) -> None:
    floor = floor_of(plan, w["level"])
    outs = _outs(plan, floor, site)
    o = outside_piece(outs, w["room"], w["axis"], w["line"], w["at_ft"], w["at_ft"] + w["width_ft"])
    if o is None:
        raise OpeningError("This window is no longer on an outside wall.")
    room = next(r for r in floor["rooms"] if r["id"] == w["room"])
    k = kind or w["kind"]
    _kind_ok(k, o, room)
    wd = snap(width) if width is not None else w["width_ft"]
    _check_width(k, wd)
    p = snap(at) if at is not None else w["at_ft"]
    if width is not None and at is None:
        p = snap(w["at_ft"] + w["width_ft"] / 2 - wd / 2)
    if not _fits(_free(o, drawing, w["level"], skip=w), p, p + wd):
        raise OpeningError("The window must stay on its outside wall, clear of corners, columns, doors and other windows.")
    set_window_geometry(w, o, k, p, wd)
    w["why"] = _why(o, k)
    _manual(drawing, w["room"])


def delete_window(drawing: dict, w: dict) -> str:
    drawing["windows"] = [x for x in drawing["windows"] if x is not w]
    _manual(drawing, w["room"])
    return "Window deleted. The rules check says if the room still has enough light and air."


def _manual(drawing: dict, room_id: str) -> None:
    m = drawing.setdefault("manual_windows", [])
    if room_id not in m:
        m.append(room_id)


def window_areas(plan: dict, windows: list[dict]) -> None:
    """Set every room's window_sqft from the windows drawn (the rules check reads it)."""
    area: dict[str, float] = {}
    for w in windows:
        area[w["room"]] = area.get(w["room"], 0) + w["area_sqft"]
    for f in plan["floors"]:
        for r in f["rooms"]:
            r["window_sqft"] = r2(area.get(r["id"], 0.0))


# --------------------------------------------------------------------------- keep user changes on a re-done floor
def keep_user_doors(plan: dict, floor: dict, site, prev: dict, doors: list[dict], columns: list[dict],
                    outs: list[Outside]) -> tuple[list[dict], list[str]]:
    """Drop deleted doors, put back user-added doors that still fit. Returns (doors, notes)."""
    lv = floor["level"]
    removed = {(r["level"], r["from"], r["to"]) for r in prev.get("removed_doors", [])}
    out = [d for d in doors if (lv, d["from"], d["to"]) not in removed]
    notes = []
    rooms = {r["id"]: r for r in floor["rooms"]}
    for u in prev.get("doors", []):
        if u["level"] != lv or not u.get("user"):
            continue
        d = dict(u)
        wall = _door_wall(plan, site, d, outs)
        ok = False
        if wall is not None:
            line, s, e = wall
            p = min(max(d["at_ft"], s), e - d["width_ft"])
            if door_fits(d["axis"], line, s, e, p, d["width_ft"], columns, out, lv):
                d.update({"line": r2(line), "at_ft": r2(p), "points": pts(d["axis"], r2(line), r2(p), r2(p + d["width_ft"]))})
                into = rooms.get(d.get("swing_into") or d["to"])
                if into is not None and "swing_dir" in d:
                    x0, y0, x1, y1 = rect(into)
                    mid = (x0 + x1) / 2 if d["axis"] == "x" else (y0 + y1) / 2
                    d["swing_dir"] = 1 if mid > line else -1
                out.append(d)
                ok = True
        if not ok:
            notes.append(f"The door you added between {name(rooms.get(u['from']))} and {name(rooms.get(u['to']))} "
                         f"no longer fits and was taken out.")
    return out, notes


def keep_user_windows(floor: dict, prev: dict, drawing_like: dict, outs: list[Outside]) -> tuple[list[dict], list[str]]:
    """Windows of the rooms the user set by hand, moved onto their wall if it moved."""
    lv = floor["level"]
    manual = set(prev.get("manual_windows", []))
    rooms = {r["id"]: r for r in floor["rooms"]}
    kept, notes = [], []
    for w in prev.get("windows", []):
        if w["level"] != lv or w["room"] not in manual or w["room"] not in rooms:
            continue
        cands = [o for o in outs if o.room == w["room"] and o.side == w["side"]]
        placed = False
        for o in sorted(cands, key=lambda o: abs(o.line - w["line"])):
            if o.open_ft < OPEN_FOR_HIGH or (w["kind"] == "window" and o.open_ft < OPEN_FOR_WINDOW):
                continue
            spans = _free(o, {**drawing_like, "windows": kept}, lv)
            span = next(((a, b) for a, b in spans if b - a >= w["width_ft"] - 1e-6
                         and a - 1e-6 <= w["at_ft"] + w["width_ft"] / 2 <= b + 1e-6), None) \
                or next(((a, b) for a, b in spans if b - a >= w["width_ft"] - 1e-6), None)
            if span is None:
                continue
            p = min(max(w["at_ft"], span[0]), span[1] - w["width_ft"])
            nw = dict(w)
            set_window_geometry(nw, o, w["kind"], p, w["width_ft"])
            kept.append(nw)
            placed = True
            break
        if not placed:
            notes.append(f"A window of {name(rooms[w['room']])} no longer fits on its wall and was taken out.")
    return kept, notes
