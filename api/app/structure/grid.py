"""Column grid (Phase 7, step 1). Pure geometry: no database, no AI.

What it does
- Collects every wall line of every floor of the drawn plan (room edges, in plot feet).
- Picks ONE set of grid lines in x and one in y for the whole building, so every column
  stands at the same place on every floor and runs straight down to its footing.
- Bays are kept between 10 and 16 ft where the walls allow. Lines are chosen from wall
  lines, so columns hide inside walls. Outer corners of every floor are always on the grid.
  Walls of the stair, lift and toilets count double, so the core gets framed by columns.
- A bay wider than 16 ft with no wall to use is split evenly; those lines are marked
  on_wall=False and any column that lands inside a room is flagged.
- Tells where the weakest side of the plot is (lowest Phase 3 side score) and whether the
  stair, lift and toilets are on that side. Phase 8 will place them there; for a drawn plan
  this is advice only.

Grid names: lines along x are numbered 1, 2, 3 ... from the left; lines along y are
lettered A, B, C ... from the bottom (the road side when the road is at the bottom).
A column is named by its letter and number, e.g. B2.
"""
from __future__ import annotations

import math
import string
from dataclasses import asdict, dataclass, field

from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

from app.rules.plan import Plan, PlanFloor, PlanRoom
from app.structure.constants import (BAY_HARD_MIN_FT, BAY_MAX_FT, BAY_MIN_FT, CORE_TYPES, MERGE_FT)

TOL = 0.26          # ft: a point this close to a room counts as on it


# ---------------------------------------------------------------------------- helpers
def r2(v: float) -> float:
    return round(v * 2) / 2          # 0.5 ft


def is_core(room: PlanRoom) -> bool:
    return room.type.value in CORE_TYPES or "lift" in (room.name or "").lower()


def footprint(floor: PlanFloor):
    """Union of the room rectangles of one floor (shapely geometry, may be empty)."""
    rects = [box(r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft) for r in floor.rooms]
    # simplify(0) drops corners that sit in the middle of a straight wall
    return unary_union(rects).simplify(0) if rects else Polygon()


def letters(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, rem = divmod(i - 1, 26)
        s = string.ascii_uppercase[rem] + s
    return s


@dataclass
class GridLine:
    label: str
    at_ft: float
    on_wall: bool
    wall_ft: float = 0.0              # total wall length on this line, all floors


@dataclass
class Column:
    id: str
    x_ft: float
    y_ft: float
    ix: int
    iy: int
    levels: list[int]                 # storeys it runs through, bottom up
    kind: str                         # corner | edge | interior (at its lowest storey)
    inside_rooms: list[str] = field(default_factory=list)   # rooms it stands inside (not on a wall)


@dataclass
class Grid:
    x_lines: list[GridLine]
    y_lines: list[GridLine]
    columns: list[Column]
    levels: list[int]
    flags: list[dict]
    core: dict | None

    def column(self, cid: str) -> Column:
        return next(c for c in self.columns if c.id == cid)

    @property
    def xs(self) -> list[float]:
        return [g.at_ft for g in self.x_lines]

    @property
    def ys(self) -> list[float]:
        return [g.at_ft for g in self.y_lines]

    def bays(self, axis: str) -> list[float]:
        v = self.xs if axis == "x" else self.ys
        return [round(b - a, 2) for a, b in zip(v, v[1:])]

    def to_dict(self) -> dict:
        return {
            "x_lines": [asdict(g) for g in self.x_lines],
            "y_lines": [asdict(g) for g in self.y_lines],
            "bays_x_ft": self.bays("x"), "bays_y_ft": self.bays("y"),
            "columns": [asdict(c) for c in self.columns],
            "levels": self.levels, "core": self.core,
        }


# ---------------------------------------------------------------------------- candidates
def _candidates(floors: list[PlanFloor], axis: str) -> list[dict]:
    """Wall lines along one axis: position, wall length on it, and whether it must be kept."""
    raw: dict[float, dict] = {}

    def add(pos: float, length: float, mandatory: bool) -> None:
        k = r2(pos)
        c = raw.setdefault(k, {"at": k, "wall": 0.0, "must": False})
        c["wall"] += length
        c["must"] = c["must"] or mandatory

    for f in floors:
        for r in f.rooms:
            w = 2.0 if is_core(r) else 1.0
            if axis == "x":
                add(r.x_ft, r.length_ft * w, False)
                add(r.x_ft + r.width_ft, r.length_ft * w, False)
            else:
                add(r.y_ft, r.width_ft * w, False)
                add(r.y_ft + r.length_ft, r.width_ft * w, False)
        fp = footprint(f)
        polys = getattr(fp, "geoms", [fp])
        for p in polys:
            if p.is_empty:
                continue
            for ring in [p.exterior, *p.interiors]:
                for x, y in list(ring.coords)[:-1]:
                    add(x if axis == "x" else y, 0.0, True)

    # merge lines closer than MERGE_FT: a kept (mandatory) line wins, else the one with more wall
    out: list[dict] = []
    for c in sorted(raw.values(), key=lambda c: c["at"]):
        if out and c["at"] - out[-1]["at"] < MERGE_FT:
            prev = out[-1]
            keep = prev if (prev["must"], prev["wall"]) >= (c["must"], c["wall"]) else c
            out[-1] = {"at": keep["at"], "wall": prev["wall"] + c["wall"], "must": prev["must"] or c["must"]}
        else:
            out.append(dict(c))
    return out


def _gap_cost(g: float, bay_max: float = BAY_MAX_FT) -> float:
    if g < BAY_HARD_MIN_FT:
        return 60.0
    if g < BAY_MIN_FT:
        return 4.0 + (BAY_MIN_FT - g)
    if g <= bay_max:
        return 0.1 * abs(g - 13.0)
    k = math.ceil(g / bay_max)                    # this bay must be split into k bays
    return 8.0 * (k - 1) + _gap_cost(g / k, bay_max)


def _line_cost(c: dict) -> float:
    # A line costs 2 (fewer columns is better), minus up to 4 for the walls on it, so a line with
    # plenty of wall is preferred to splitting a bay through the middle of a room.
    return 2.0 - min(4.0, c["wall"] / 20.0)


def choose_lines(cands: list[dict], bay_max: float = BAY_MAX_FT) -> list[tuple[float, bool, float]]:
    """Shortest path over the wall lines from the first to the last. Returns (at, on_wall, wall).
    bay_max: longest bay (the layout solver passes 24 ft for offices, schools, halls ...)."""
    n = len(cands)
    if n == 0:
        return []
    if n == 1:
        return [(cands[0]["at"], True, cands[0]["wall"])]
    best = [math.inf] * n
    prev = [-1] * n
    best[0] = _line_cost(cands[0])
    for j in range(1, n):
        for i in range(j - 1, -1, -1):
            cost = best[i] + _gap_cost(cands[j]["at"] - cands[i]["at"], bay_max) + _line_cost(cands[j])
            if cost < best[j] - 1e-9:
                best[j], prev[j] = cost, i
            if cands[i]["must"]:
                break                              # cannot skip a line that must be kept
    path = []
    j = n - 1
    while j >= 0:
        path.append(j)
        j = prev[j]
    path.reverse()
    lines: list[tuple[float, bool, float]] = []
    for a, b in zip(path, path[1:]):
        if not lines:
            lines.append((cands[a]["at"], True, cands[a]["wall"]))
        g = cands[b]["at"] - cands[a]["at"]
        if g > bay_max:                            # no wall to use: split evenly
            k = math.ceil(g / bay_max)
            for s in range(1, k):
                lines.append((r2(cands[a]["at"] + g * s / k), False, 0.0))
        lines.append((cands[b]["at"], True, cands[b]["wall"]))
    return lines


# ---------------------------------------------------------------------------- columns
def _kind(fp, x: float, y: float) -> str:
    d = 0.5
    q = sum(1 for sx in (-d, d) for sy in (-d, d) if fp.contains(Point(x + sx, y + sy)))
    if q >= 4:
        return "interior"
    if q == 1:
        return "corner"
    return "edge"


COLUMN_OK_KINDS = {"hall", "parking", "unit", "shop"}     # any-use rooms that may hold a column
BIG_BAY_FT = 24.0                                         # offices, schools, halls: longer beams (ASSUMED)


def column_ok(room: PlanRoom) -> bool:
    """Open halls, parking, shops and flat blocks (and rooms the solver marked "_open") may have
    a column standing inside them."""
    k = getattr(room, "kind", None) or ""
    return k in COLUMN_OK_KINDS or k.endswith("_open")


def bay_max_for(floors) -> float:
    big = any((getattr(r, "kind", None) or "") not in ("", "sleep") for f in floors for r in f.rooms)
    return BIG_BAY_FT if big else BAY_MAX_FT


def _inside(room: PlanRoom, x: float, y: float) -> bool:
    if column_ok(room):
        return False
    return (room.x_ft + TOL < x < room.x_ft + room.width_ft - TOL
            and room.y_ft + TOL < y < room.y_ft + room.length_ft - TOL)


def build_grid(plan: Plan, side_scores: list[dict] | None = None, extra_floor: PlanFloor | None = None) -> Grid:
    """One grid for every floor. extra_floor = a future floor (same rooms as the top floor)."""
    floors = sorted([f for f in plan.floors if f.rooms], key=lambda f: f.level)
    if extra_floor is not None:
        floors.append(extra_floor)
    if not floors:
        raise ValueError("The plan has no rooms yet.")
    xs = ys = None
    if plan.grid is not None and extra_floor is None:
        # Phase 8: lines that came with a generated plan, if no column from them stands in a room
        xs, ys = _given(plan.grid.x_ft, floors, "x"), _given(plan.grid.y_ft, floors, "y")
        if not _fits(floors, xs, ys):
            xs = ys = None
    if xs is None:
        bay = bay_max_for(floors)
        xs = choose_lines(_candidates(floors, "x"), bay)
        ys = choose_lines(_candidates(floors, "y"), bay)
    x_lines = [GridLine(str(i + 1), at, on, round(w, 1)) for i, (at, on, w) in enumerate(xs)]
    y_lines = [GridLine(letters(i), at, on, round(w, 1)) for i, (at, on, w) in enumerate(ys)]

    fps = {f.level: footprint(f).buffer(TOL, join_style=2) for f in floors}
    levels = [f.level for f in floors]
    columns: list[Column] = []
    flags: list[dict] = []
    for iy, gy in enumerate(y_lines):
        for ix, gx in enumerate(x_lines):
            p = Point(gx.at_ft, gy.at_ft)
            on = [lv for lv in levels if fps[lv].covers(p)]
            if not on:
                continue
            top = max(on)
            runs = [lv for lv in levels if lv <= top]          # straight down to the footing
            base = next((lv for lv in runs if lv in on), runs[0])
            cid = f"{gy.label}{gx.label}"
            col = Column(cid, gx.at_ft, gy.at_ft, ix, iy, runs, _kind(footprint(_floor(floors, base)), gx.at_ft, gy.at_ft))
            for f in floors:
                if f.level in runs:
                    for r in f.rooms:
                        if _inside(r, gx.at_ft, gy.at_ft):
                            col.inside_rooms.append(f"{r.name or r.type.value} ({_fname(f.level)})")
            if levels[0] not in on:
                flags.append({"code": "column_outside_ground", "severity": "warning", "element": cid,
                              "text": f"Column {cid} holds up an upper floor but stands outside the "
                                      f"{_fname(levels[0])} rooms (open area or cantilever). Check it is wanted."})
            if col.inside_rooms:
                flags.append({"code": "column_in_room", "severity": "warning", "element": cid,
                              "text": f"Column {cid} stands inside a room, not on a wall: "
                                      f"{', '.join(col.inside_rooms)}. Move a wall onto grid line "
                                      f"{gy.label} or {gx.label}, or accept a column in the room."})
            columns.append(col)

    for axis, lines in (("x", x_lines), ("y", y_lines)):
        v = [g.at_ft for g in lines]
        for a, b, la, lb in zip(v, v[1:], lines, lines[1:]):
            g = b - a
            if g > bay_max_for(floors) + 0.01:
                flags.append({"code": "long_bay", "severity": "warning", "element": f"{la.label}-{lb.label}",
                              "text": f"Bay {la.label}-{lb.label} is {g:g} ft (over {bay_max_for(floors):g} ft)."})
            elif g < BAY_MIN_FT - 0.01:
                flags.append({"code": "short_bay", "severity": "info", "element": f"{la.label}-{lb.label}",
                              "text": f"Bay {la.label}-{lb.label} is {g:g} ft, shorter than {BAY_MIN_FT:g} ft, "
                                      f"because the walls are there. Fine, but it adds columns."})
    for gl in x_lines + y_lines:
        if not gl.on_wall:
            flags.append({"code": "line_off_wall", "severity": "info", "element": gl.label,
                          "text": f"Grid line {gl.label} at {gl.at_ft:g} ft has no wall: a room there was "
                                  f"wider than {bay_max_for(floors):g} ft, so the bay was split."})
    return Grid(x_lines, y_lines, columns, levels, flags, core_side(floors, side_scores))


def _given(at: list[float], floors: list[PlanFloor], axis: str) -> list[tuple[float, bool, float]]:
    """Given grid lines with the wall length found on each (Phase 8 plans)."""
    cands = _candidates(floors, axis)
    out = []
    for a in at:
        near = [c for c in cands if abs(c["at"] - a) <= TOL]
        wall = sum(c["wall"] for c in near)
        out.append((a, bool(near), wall))
    return out


def _fits(floors: list[PlanFloor], xs, ys) -> bool:
    """True when the given lines cover every floor's outline and no crossing on a floor stands
    inside one of its rooms (checked on that floor and every floor above it)."""
    allx = [a for a, _, _ in xs]
    ally = [a for a, _, _ in ys]
    for f in floors:
        fp = footprint(f)
        if fp.is_empty:
            continue
        x0, y0, x1, y1 = fp.bounds
        if not (min(allx) <= x0 + TOL and max(allx) >= x1 - TOL and min(ally) <= y0 + TOL and max(ally) >= y1 - TOL):
            return False
    fps = [(f.level, footprint(f).buffer(TOL, join_style=2)) for f in floors]
    for x in allx:
        for y in ally:
            p = Point(x, y)
            on = [lv for lv, fp in fps if fp.covers(p)]
            if not on:
                continue
            top = max(on)
            for f in floors:
                if f.level <= top and any(_inside(r, x, y) for r in f.rooms):
                    return False
    return True


def _floor(floors: list[PlanFloor], level: int) -> PlanFloor:
    return next(f for f in floors if f.level == level)


def _fname(level: int) -> str:
    return {-1: "basement", 0: "ground floor", 1: "first floor", 2: "second floor", 3: "third floor",
            4: "fourth floor"}.get(level, f"floor {level}")


# ---------------------------------------------------------------------------- weakest side
def core_side(floors: list[PlanFloor], side_scores: list[dict] | None) -> dict | None:
    """The plot side with the lowest Phase 3 total score is where the stair, lift and toilets
    should go (they need no view or light), leaving the good sides for living rooms."""
    if not side_scores:
        return None
    weak = min(side_scores, key=lambda s: (s["total"], s["index"]))
    nx, ny = weak["normal"]
    allf = unary_union([footprint(f) for f in floors])
    if allf.is_empty:
        return None
    c = allf.centroid
    rooms = []
    for f in floors:
        for r in f.rooms:
            if not is_core(r):
                continue
            rx, ry = r.x_ft + r.width_ft / 2, r.y_ft + r.length_ft / 2
            on = (rx - c.x) * nx + (ry - c.y) * ny >= -0.01       # in the half towards that side
            rooms.append({"id": r.id, "type": r.type.value, "name": r.name, "level": f.level, "on_weak_side": on})
    ok = all(r["on_weak_side"] for r in rooms) if rooms else None
    return {
        "weakest_side": {k: weak[k] for k in ("index", "tag", "faces", "total")},
        "rooms": rooms,
        "ok": ok,
        "text": (f"The weakest side is side {weak['index'] + 1} ({weak['tag']}, faces {weak['faces']}, "
                 f"score {weak['total']}). Stair, lift and toilets belong on that side so the better sides "
                 f"are left for living rooms."),
    }


def side_scores_for(site) -> list[dict]:
    """Phase 3 side scores plus each side's outward direction (for the half-building test)."""
    from app.site.score import score_site
    shape = site.shape
    out = []
    for s in score_site(site):
        nx, ny = shape.outward_normal(s.index)
        out.append({"index": s.index, "tag": s.tag, "faces": s.faces, "total": s.total, "normal": (nx, ny)})
    return out

