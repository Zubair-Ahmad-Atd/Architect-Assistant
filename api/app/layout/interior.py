"""Inside every flat: bedrooms, baths, lounge, kitchen and an entry hall, with sizes.

The building solver (model.py) first places each flat (or hotel suite) as one block on its
floor. Here each block is planned on its own, with the same solver, as a small one-floor house:

- the block is the "plot": its walls on the outside of the building may have windows (same side
  rules as the building: road, park, 3 ft or more from a neighbour), walls on the corridor or on
  another flat may not;
- its entry hall must open on the corridor the flat was given;
- the building's band (column) lines that cross the flat are band lines inside it too, so a
  column stands on a wall, not in the middle of a bedroom;
- baths get an exhaust fan (no window needed), as most flats do; a kitchen needs a window.

Room lists by flat size are ASSUMED typical Karachi flats (an architect to check).
"""
from __future__ import annotations

import math
import re
import time
from dataclasses import replace

from app.layout.context import U, BoxSide, Context, to_u
from app.layout.model import LayoutModel, Placed, Solution
from app.layout.program import Room, lobby

# share of the flat (after the entry hall and walls) each room takes, by bedrooms
LAYOUTS = {
    0: [("living", "Living / sleeping", 0.55), ("kitchen", "Kitchen", 0.18), ("bath_wc", "Bath", 0.12)],
    1: [("bedroom", "Bedroom", 0.30), ("bath_wc", "Bath", 0.08), ("lounge", "Lounge / dining", 0.36),
        ("kitchen", "Kitchen", 0.14)],
    2: [("bedroom", "Master bedroom", 0.22), ("bath_wc", "Bath", 0.06), ("bedroom", "Bedroom 2", 0.18),
        ("bath_wc", "Bath 2", 0.06), ("lounge", "Lounge / dining", 0.28), ("kitchen", "Kitchen", 0.12)],
    3: [("bedroom", "Master bedroom", 0.18), ("bath_wc", "Bath", 0.05), ("bedroom", "Bedroom 2", 0.14),
        ("bath_wc", "Bath 2", 0.045), ("bedroom", "Bedroom 3", 0.14), ("bath_wc", "Bath 3", 0.045),
        ("lounge", "Lounge / dining", 0.24), ("kitchen", "Kitchen", 0.10)],
}
SUITE = [("bedroom", "Bedroom", 0.45), ("bath_wc", "Bath", 0.15), ("lounge", "Sitting", 0.30)]
NET = 0.86                     # rooms take ~86% of the flat; the rest is entry, passage and walls
SECONDS_PER_FLAT = 4.0


def bedrooms_of(name: str, area: float) -> int:
    low = name.lower()
    if "studio" in low:
        return 0
    m = re.search(r"(\d)\s*-?\s*bed", low)
    if m:
        return min(3, int(m.group(1)))
    return 0 if area < 550 else 1 if area < 800 else 2 if area < 1150 else 3


def flat_rooms(unit: Room, area: float) -> list[Room]:
    """The rooms inside one flat block of `area` sq ft (level 0 ids; renamed later)."""
    suite = "suite" in unit.name.lower()
    plan = SUITE if suite else LAYOUTS[bedrooms_of(unit.name, area)]
    total = sum(w for _, _, w in plan)
    out: list[Room] = []
    n = 0
    for t, name, w in plan:
        a = area * NET * w / total
        if t == "bath_wc":
            a = max(36.0, min(a, 60.0))
        short = max(5.0 if t == "bath_wc" else 7.0, math.sqrt(a / 1.25))
        n += 1
        r = Room(id=f"L0-{n}", level=0, type=t, name=name, w0=round(short * 2) / 2,
                 l0=round(a / short * 2) / 2, why="inside a flat")
        if t == "bath_wc":
            r.vent = None                                  # exhaust fan to a duct
            bed = next((x for x in reversed(out) if x.type == "bedroom" and not any(y.owner == x.id for y in out)), None)
            if bed is not None:
                r.owner = bed.id
        out.append(r)
    rank = 1
    for r in out:
        if r.type in ("lounge", "living"):
            r.hub_rank = rank
            rank += 1
    entry = lobby(0)
    entry.name = "Entry"
    return [entry] + out


# ------------------------------------------------------------------ frames
def to_frame(front: str, W: int, H: int, x: int, y: int, w: int, h: int) -> tuple[int, int, int, int]:
    """Box (drawing) rectangle -> (u, v, w, d) in the solver frame of a box W x H with this front."""
    if front == "bottom":
        return x, y, w, h
    if front == "top":
        return W - x - w, H - y - h, w, h
    if front == "left":
        return y, x, h, w
    return y, W - x - w, h, w                       # right


def _shared(a: tuple, b: tuple):
    """Shared wall of two box rectangles (x, y, w, h): (drawing side of a, start, end) or None."""
    ax0, ay0, ax1, ay1 = a[0], a[1], a[0] + a[2], a[1] + a[3]
    bx0, by0, bx1, by1 = b[0], b[1], b[0] + b[2], b[1] + b[3]
    if ax1 == bx0 or bx1 == ax0:
        s, e = max(ay0, by0), min(ay1, by1)
        if e > s:
            return ("right" if ax1 == bx0 else "left", s, e)
    if ay1 == by0 or by1 == ay0:
        s, e = max(ax0, bx0), min(ax1, bx1)
        if e > s:
            return ("top" if ay1 == by0 else "bottom", s, e)
    return None


def sub_context(ctx: Context, sol: Solution, lv: int, p: Placed) -> Context:
    """The flat block as a little plot: which of its walls may have windows."""
    ox0, oy0, ox1, oy1 = sol.outline[lv]
    x0, y0, x1, y1 = p.x, p.y, p.x + p.w, p.y + p.h
    edge = {"bottom": (y0 == oy0, (oy0 - 0) * U), "top": (y1 == oy1, (ctx.H - oy1) * U),
            "left": (x0 == ox0, ox0 * U), "right": (x1 == ox1, (ctx.W - ox1) * U)}
    aw = sol.airwell
    sides = {}
    for s, (outer, extra) in edge.items():
        if outer:
            b = ctx.sides[s]
            sides[s] = replace(b, gap_ft=b.gap_ft + extra)
        elif aw is not None and _shared((p.x, p.y, p.w, p.h), aw) and _shared((p.x, p.y, p.w, p.h), aw)[0] == s:
            sides[s] = BoxSide(s, None, "open", "side", 5.0, True,
                               {"access": 0, "view": 2, "privacy": 6, "noise": 7, "sun": 4, "total": 4})
        else:
            sides[s] = BoxSide(s, None, "building", "side", 0.0, False,
                               {"access": 0, "view": 0, "privacy": 8, "noise": 8, "sun": 0, "total": 0})
    others = [s for s in sides if s != ctx.front]
    weak = min(others, key=lambda s: (sides[s].scores["total"], s))
    box = (ctx.x_ft(x0), ctx.y_ft(y0), ctx.x_ft(x1), ctx.y_ft(y1))
    return replace(ctx, box_ft=box, sides=sides, weak=weak, coverage_cap_sqft=float("inf"),
                   far_total_sqft=float("inf"), notes=[])


def plan_flat(ctx: Context, sol: Solution, lv: int, p: Placed, rooms_on_floor: list[Placed], flavour,
              seconds: float, threads: int) -> tuple[list[Placed] | None, list, str | None]:
    """Rooms inside one flat block (in the building's box units), its stacks, or why not."""
    sub = sub_context(ctx, sol, lv, p)
    W, H = p.w, p.h
    BW, BD = (W, H) if ctx.front in ("bottom", "top") else (H, W)
    # building band lines that cross the flat, in the flat's own frame
    fu, fv, fw, fd = to_frame(ctx.front, ctx.W, ctx.H, p.x, p.y, p.w, p.h)
    lines = [b - fv for b in sol.bands if fv < b < fv + fd]
    # the wall shared with the corridor / room the flat opens from
    parent = next((q for q in rooms_on_floor if q.room.id == p.parent), None)
    entry = None
    if parent is not None:
        sh = _shared((p.x, p.y, p.w, p.h), (parent.x, parent.y, parent.w, parent.h))
        if sh:
            side, s, e = sh
            if side in ("bottom", "top"):
                seg = (s - p.x, 0 if side == "bottom" else H, e - s, 0)
            else:
                seg = (0 if side == "left" else W, s - p.y, 0, e - s)
            su, sv, sw, sd = to_frame(ctx.front, W, H, *seg)
            if sd == 0:
                key = "front" if sv == 0 else "back"
                entry = (key, su, su + sw)
            else:
                key = "uleft" if su == 0 else "uright"
                entry = (key, sv, sv + sd)
    area = p.w * p.h * U * U
    rooms = flat_rooms(p.room, area)
    pins = {"fu": (0, BW), "min_outline": BW * BD, "band_lines": lines, "anyuse": False, "big": False,
            "n_floors": 1, "inside": True}
    if entry:
        pins["entry"] = entry
    why = None
    deadline = time.monotonic() + seconds
    relax = {"stair_weak", "drawing_front", "light_soft"}
    # windows are a strong wish (rewarded), not a must: a flat often has one outside wall only.
    # 1st try: walls on the building's column lines; 2nd: on them where possible (else a column
    # may stand in a room, and the option says which).
    rs = [replace(r, light_soft=True) for r in rooms]
    for k, soft in enumerate((False, True)):
        if soft and not lines:
            break
        pp = {**pins, "band_lines_soft": soft}
        try:
            m = LayoutModel(sub, {0: rs}, flavour, relax=relax, airwell=False, pins=pp, city_rules=False)
        except Exception as e:                    # noqa: BLE001 - Infeasible or a bad flat shape
            why = str(e)
            continue
        left = deadline - time.monotonic()
        if left < 0.5:
            break
        got = m.solve(left * (0.4 if k == 0 and lines else 1.0), threads)
        if got is None:
            why = f"no layout inside ({m.status})"
            continue
        placed = _place(got, p, lv)
        if soft:
            _mark_columns(placed, ctx, [fv + L for L in lines])
        return placed, [{"kind": s_["kind"], "x": s_["x"] + p.x, "y": s_["y"] + p.y} for s_ in got.stacks], None
    return None, [], why or "out of time"


def _mark_columns(placed: list[Placed], ctx: Context, lines_v: list[int]) -> None:
    """A room a building column line runs through: a column may stand in it (said on the option)."""
    for q in placed:
        u, v, w, d = to_frame(ctx.front, ctx.W, ctx.H, q.x, q.y, q.w, q.h)
        if any(v < L < v + d for L in lines_v):
            q.room = replace(q.room, column_ok=True, why="column allowed inside (flat)")


def _place(got: Solution, p: Placed, lv: int) -> list[Placed]:
    base = p.room.id
    label = p.room.name.split(" (")[0]

    def rid(old: str | None) -> str | None:
        if old is None:
            return None
        tail = old.split("-", 1)[1] if old.startswith("L0-") else old
        return f"{base}-{'entry' if tail == 'lobby' else tail}"[:40]

    out = []
    for q in got.rooms[0]:
        r = q.room
        nm = f"{label}: {r.name}"[:60]
        room = replace(r, id=rid(r.id), level=lv, name=nm, owner=rid(r.owner),
                       kind="entry" if r.id.endswith("lobby") else "in_flat",
                       why="inside a flat", hub_rank=None if r.id.endswith("lobby") else r.hub_rank)
        parent = p.parent if r.id.endswith("lobby") else rid(q.parent)
        out.append(replace(q, room=room, x=q.x + p.x, y=q.y + p.y, parent=parent))
    return out


def furnish(ctx: Context, sol: Solution, flavour, seconds: float, threads: int,
            until: float | None = None) -> tuple[Solution, list[str]]:
    """Every flat / suite block on every solved floor replaced by its rooms. until: a
    time.monotonic() deadline; flats not reached by then stay one block (and say so)."""
    notes: list[str] = []
    rooms = dict(sol.rooms)
    stacks = list(sol.stacks)
    units = [(lv, p) for lv in sol.levels for p in sol.rooms[lv] if p.room.kind == "unit"]
    if not units:
        return sol, notes
    per = max(5.0, seconds / len(units))
    cache: dict[tuple, tuple] = {}
    for lv, p in units:
        key = (p.w, p.h, p.x, p.y)               # same block in the same place (typical floors)
        if key in cache and cache[key][0] is not None:
            inside, st = [replace(q, room=replace(q.room, id=q.room.id.replace(cache[key][2], p.room.id, 1),
                                                  level=lv, owner=q.room.owner.replace(cache[key][2], p.room.id, 1)
                                                  if q.room.owner else None),
                                  parent=(p.parent if q.room.kind == "entry" else
                                          (q.parent.replace(cache[key][2], p.room.id, 1) if q.parent else None)))
                          for q in cache[key][0]], cache[key][1]
            why = None
        else:
            t_left = None if until is None else until - time.monotonic()
            if t_left is not None and t_left < 1.5:
                notes.append(f"{p.room.name}: rooms inside not planned (out of time); shown as one block")
                continue
            inside, st, why = plan_flat(ctx, sol, lv, p, sol.rooms[lv], flavour,
                                        per if t_left is None else min(per, t_left - 0.5), threads)
            cache[key] = (inside, st, p.room.id)
        if inside is None:
            notes.append(f"{p.room.name}: rooms inside not planned ({why}); shown as one block")
            continue
        rooms[lv] = [q for q in rooms[lv] if q is not p] + inside
        stacks += [s for s in st if s not in stacks]
    return replace(sol, rooms=rooms, stacks=stacks), notes
