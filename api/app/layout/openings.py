"""Doors, windows and the entrance ramp of a plan (Phase 9, step 1). No AI, no solver.

Input: a Plan v1 (projects.plan), the site (Phase 3) and the needs brief (Phase 6).
Output: the "drawing" (projects.drawing): every door with its hinge and swing, every window
with its sill and head, the ramp, and the locked columns. The same plan always gives the same
drawing.

Doors come from how people move
    Walking starts at the main door. Each room gets ONE door, from the room people reach it
    through: a bedroom from the lobby or lounge, an attached bath from its bedroom, a store
    from the kitchen (the same list the Phase 8 solver uses, program.PARENTS). Upper floors
    start from the stair. The door sits on the wall the two rooms share, clear of every
    column, as near as it can be to where people come in (the door of the room before), so
    walks stay short. It swings into the room it serves, hinged at the end nearer a corner,
    so it folds back flat against a wall. Lobby to stair and passage to passage are open
    arches. If two door swings would hit each other, one hinge is flipped.

Windows come from side scores and sun
    Each outside wall of a room is looked at from its middle, straight out: how far is it to
    the plot line (or to another room, across an airwell), and which plot side is it? The
    walls are ranked by the Phase 3 scores of that side (sun first; for bedrooms privacy
    too). Windows are added, best wall first, until the room has the opening the Karachi
    rules ask for (10% of floor for living rooms, 15% kitchen, 7.5% stores and stairs,
    2 sq ft for a toilet), with a margin.

High windows on tight sides
    Less than 3 ft open in front of the wall (a tight side), or a bedroom facing a mosque or
    school: a HIGH window (sill 6 ft), which gives light and air but no view in.
    Less than 1 ft: no opening at all (the wall is on or next to the plot line).

Ramp at the entrance when needed
    Needed when the brief says someone is elderly or uses a wheelchair. The floor is PLINTH_FT
    above the ground outside (ASSUMED 1.5 ft), so at 1:12 the ramp runs 18 ft, 4 ft wide,
    with a 5 x 5 ft landing at the main door. It is laid along the front wall in the open
    front space (or inside the car porch). If it does not fit, the drawing says so.

Every room's window_sqft in the plan is set to the windows actually drawn, so the rules check
(Phase 5) now tests real windows.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
from dataclasses import dataclass

from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from app.layout.program import PARENTS, is_lift
from app.site.models import Site
from app.site.score import score_site

DRAWING_VERSION = 1
EPS = 1e-6

DOOR_W = 3.0
SMALL_DOOR_W = 2.5
MAIN_DOOR_W = 3.5
CORNER_GAP = 0.5               # a door frame starts this far from a corner when there is room ...
MIN_CORNER = 0.0               # ... but may sit flush with a side wall when the wall is short (as in Phase 8)
COLUMN_CLEAR = 0.4             # half a 9 in column face plus a hair (same as Phase 8)
DOOR_GAP = 0.5                 # between two doors on the same wall
SMALL = {"wc", "bath", "bath_wc", "store", "laundry"}
WET = {"wc", "bath", "bath_wc"}
HABITABLE = {"bedroom", "living", "drawing", "dining", "lounge", "servant", "prayer"}
NO_WINDOWS = {"porch", "passage"}
ARCH_PAIRS = {("passage", "passage"), ("passage", "stair"), ("stair", "passage"), ("lounge", "stair"),
              ("stair", "lounge"), ("living", "stair"), ("stair", "living")}

# windows (heights from the floor, ft)
WINDOW = {"window": (3.0, 7.0), "high": (6.0, 7.5), "vent": (6.0, 7.5)}
WINDOW_MIN_W = {"window": 2.0, "high": 1.5, "vent": 1.5}
WINDOW_MAX_W = 10.0
WINDOW_END_GAP = 0.75          # from a corner
OPEN_FOR_WINDOW = 3.0          # Phase 8: a normal window needs 3 ft open in front of it
OPEN_FOR_HIGH = 1.0            # less than this: no opening at all
MARGIN = 1.15                  # windows aim 15% over the rule minimum

PLINTH_FT = 1.5                # ASSUMED: ground floor level above the open ground outside
RAMP_SLOPE = 12                # 1:12
RAMP_W = 4.0
LANDING = 5.0

SIDES = ("bottom", "right", "top", "left")
NORMAL = {"bottom": (0.0, -1.0), "right": (1.0, 0.0), "top": (0.0, 1.0), "left": (-1.0, 0.0)}


# --------------------------------------------------------------------------- geometry helpers
def rect(r: dict) -> tuple[float, float, float, float]:
    return r["x_ft"], r["y_ft"], r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"]


def rbox(r: dict):
    return box(*rect(r))


def side_line(r: dict, side: str) -> tuple[str, float, float, float]:
    """(axis, line, start, end) of one side. axis "x" = a vertical wall at x = line."""
    x0, y0, x1, y1 = rect(r)
    return {"left": ("x", x0, y0, y1), "right": ("x", x1, y0, y1),
            "bottom": ("y", y0, x0, x1), "top": ("y", y1, x0, x1)}[side]


def shared_wall(a: dict, b: dict) -> tuple[str, float, float, float] | None:
    ax0, ay0, ax1, ay1 = rect(a)
    bx0, by0, bx1, by1 = rect(b)
    for la, lb in ((ax1, bx0), (bx1, ax0)):
        if abs(la - lb) < 1e-4:
            s, e = max(ay0, by0), min(ay1, by1)
            if e - s > 1e-4:
                return ("x", la, s, e)
    for la, lb in ((ay1, by0), (by1, ay0)):
        if abs(la - lb) < 1e-4:
            s, e = max(ax0, bx0), min(ax1, bx1)
            if e - s > 1e-4:
                return ("y", la, s, e)
    return None


def subtract(intervals: list[tuple[float, float]], cut: tuple[float, float]) -> list[tuple[float, float]]:
    out = []
    a, b = cut
    for s, e in intervals:
        if b <= s + EPS or a >= e - EPS:
            out.append((s, e))
            continue
        if a > s + EPS:
            out.append((s, a))
        if b < e - EPS:
            out.append((b, e))
    return out


def pts(axis: str, line: float, a: float, b: float) -> list[list[float]]:
    return [[line, a], [line, b]] if axis == "x" else [[a, line], [b, line]]


def r2(v: float) -> float:
    return round(v + 0.0, 2)


def plan_hash(plan: dict) -> str:
    """Hash of what the drawing depends on: room boxes, types and the column lines."""
    key = {"floors": [{"level": f["level"], "rooms": [[r["id"], r["type"], round(r["x_ft"], 3), round(r["y_ft"], 3),
                                                       round(r["width_ft"], 3), round(r["length_ft"], 3)]
                                                      for r in f["rooms"]]} for f in plan["floors"]],
           "grid": plan.get("grid")}
    return hashlib.sha256(json.dumps(key, sort_keys=True).encode()).hexdigest()[:16]


# --------------------------------------------------------------------------- columns (locked)
def grid_of(plan: dict, site: Site | None) -> dict:
    """The column lines. A generated plan brings them (Phase 8); otherwise Phase 7 works them
    out once, and from then on they are LOCKED: edits may move walls, never columns."""
    if plan.get("grid"):
        return plan["grid"]
    from app.rules.plan import Plan
    from app.structure.grid import build_grid, side_scores_for
    g = build_grid(Plan.model_validate(plan), side_scores_for(site) if site else None)
    xs = [gl.at_ft for gl in g.x_lines]
    ys = [gl.at_ft for gl in g.y_lines]
    if len(xs) < 2 or len(ys) < 2:
        return {"x_ft": xs, "y_ft": ys}
    return {"x_ft": xs, "y_ft": ys}


def columns_of(plan: dict, grid: dict, sizes: dict | None = None) -> list[dict]:
    """One column at every grid crossing that some floor covers, named like Phase 7 (A1, B2..)."""
    from app.structure.grid import letters
    from app.structure.constants import COLUMN_MIN_IN
    fps = [unary_union([rbox(r) for r in f["rooms"]]).buffer(0.26, join_style=2)
           for f in plan["floors"] if f["rooms"]]
    out = []
    for iy, y in enumerate(grid.get("y_ft", [])):
        for ix, x in enumerate(grid.get("x_ft", [])):
            p = Point(x, y)
            if any(fp.covers(p) for fp in fps):
                cid = f"{letters(iy)}{ix + 1}"
                b, h = (sizes or {}).get(cid, COLUMN_MIN_IN)
                out.append({"id": cid, "x_ft": r2(x), "y_ft": r2(y), "b_in": b, "h_in": h})
    return out


def columns_in_rooms(plan: dict, grid: dict) -> list[str]:
    """Locked columns that would stand inside a room (not on its walls). A column runs from the
    footing up to the top floor that covers its crossing."""
    tol = 0.26
    floors = sorted((f for f in plan["floors"] if f["rooms"]), key=lambda f: f["level"])
    fps = {f["level"]: unary_union([rbox(r) for r in f["rooms"]]).buffer(tol, join_style=2) for f in floors}
    bad = []
    for y in grid.get("y_ft", []):
        for x in grid.get("x_ft", []):
            on = [lv for lv, fp in fps.items() if fp.covers(Point(x, y))]
            if not on:
                continue
            top = max(on)
            for f in floors:
                if f["level"] > top:
                    continue
                for r in f["rooms"]:
                    x0, y0, x1, y1 = rect(r)
                    if x0 + tol < x < x1 - tol and y0 + tol < y < y1 - tol:
                        bad.append(f"column at ({x:g}, {y:g}) ft inside {r.get('name') or r['type']} "
                                   f"(floor {f['level']})")
    return bad


# --------------------------------------------------------------------------- outside walls
@dataclass
class Outside:
    room: str
    side: str
    axis: str
    line: float
    s: float
    e: float
    open_ft: float             # open space in front of the wall, to the plot line or another room
    edge: int | None           # plot side it faces (None = airwell / another room across)
    tag: str                   # road, park, building, mosque, school, nala, open, airwell
    scores: dict               # Phase 3 side scores (sun, view, privacy, noise, access)
    faces: str


def _ray_open(px: float, py: float, nx: float, ny: float, plot: Polygon, others: list) -> tuple[float, int | None, str]:
    """Distance from (px, py) along (nx, ny) to the first thing in the way."""
    far = 5000.0
    if not plot.covers(Point(px + nx * 1e-3, py + ny * 1e-3)):
        return 0.0, None, "outside"                      # the wall is on (or past) the plot line
    ray = LineString([(px + nx * 1e-3, py + ny * 1e-3), (px + nx * far, py + ny * far)])
    best, what = far, ("plot", None)
    hit = ray.intersection(plot.exterior)
    for g in getattr(hit, "geoms", [hit]):
        if g.is_empty:
            continue
        for c in (g.coords if hasattr(g, "coords") else []):
            d = math.hypot(c[0] - px, c[1] - py)
            if d < best:
                best, what = d, ("plot", c)
    for ob in others:
        h = ray.intersection(ob)
        if h.is_empty:
            continue
        d = Point(px, py).distance(h)
        if d < best - 1e-6:
            best, what = d, ("room", None)
    if what[0] == "room":
        return best, None, "airwell"
    if what[1] is None:
        return best, None, "open"
    hx, hy = what[1]
    ring = list(plot.exterior.coords)[:-1]
    edge = min(range(len(ring)), key=lambda i: LineString([ring[i], ring[(i + 1) % len(ring)]]).distance(Point(hx, hy)))
    return best, edge, ""


def outside_walls(floor: dict, site: Site, side_scores: list) -> list[Outside]:
    """The parts of every room's walls that no other room on the floor touches."""
    plot = Polygon(site.shape.corners)
    rooms = floor["rooms"]
    boxes = {r["id"]: rbox(r) for r in rooms}
    corners = site.shape.corners
    # plot corners in drawing order -> edge index matching site.edges
    ring = list(Polygon(corners).exterior.coords)[:-1]
    out = []
    for r in rooms:
        for side in SIDES:
            axis, line, s, e = side_line(r, side)
            free = [(s, e)]
            for o in rooms:
                if o is r:
                    continue
                sw = shared_wall(r, o)
                if sw and sw[0] == axis and abs(sw[1] - line) < 1e-4:
                    free = subtract(free, (sw[2], sw[3]))
            nx, ny = NORMAL[side]
            others = [b for k, b in boxes.items() if k != r["id"]]
            for a, b in free:
                if b - a < 1.0:
                    continue
                samples = [a + 0.5, (a + b) / 2, b - 0.5]
                best = None
                for t in samples:
                    px, py = (line, t) if axis == "x" else (t, line)
                    d, edge, tag = _ray_open(px, py, nx, ny, plot, others)
                    if best is None or d < best[0]:
                        best = (d, edge, tag)
                d, edge, tag = best
                if edge is not None and ring != [tuple(c) for c in corners]:
                    edge = _match_edge(edge, ring, corners)
                if edge is not None and edge < len(side_scores):
                    sc = side_scores[edge]
                    scores = {k: sc.__dict__[k] for k in ("access", "view", "privacy", "noise", "sun")}
                    tag, faces = sc.tag, sc.faces
                else:
                    scores = {"access": 0, "view": 4, "privacy": 7, "noise": 7, "sun": 5}
                    faces = ""
                    tag = tag or "airwell"
                out.append(Outside(r["id"], side, axis, line, a, b, round(d, 2), edge, tag, scores, faces))
    return out


def _match_edge(i: int, ring: list, corners: list) -> int:
    a = ring[i]
    for k, c in enumerate(corners):
        if abs(c[0] - a[0]) < 1e-6 and abs(c[1] - a[1]) < 1e-6:
            b = ring[(i + 1) % len(ring)]
            if abs(corners[(k + 1) % len(corners)][0] - b[0]) < 1e-6 and abs(corners[(k + 1) % len(corners)][1] - b[1]) < 1e-6:
                return k
            return (k - 1) % len(corners)
    return i


# --------------------------------------------------------------------------- doors
HUB_KINDS = {"hub", "hall", "entry"}          # any-use rooms people walk through (reception, open hall, flat entry)
ANY_KINDS = {"work", "learn", "service", "store", "wet", "bath", "wuzu", "kitchen", "shop", "parking", "unit",
             "sleep", "hub", "hall", "core"}


def _kind(r: dict) -> str:
    return (r.get("kind") or "").removesuffix("_open")


def flat_group(r: dict) -> str | None:
    """Which flat a room is inside (its name starts "2-bed flat 1: ..."), or None."""
    if _kind(r) in ("in_flat", "entry"):
        return (r.get("name") or "").split(": ")[0]
    return None


def may_open(child: dict, parent: dict) -> bool:
    """Rooms inside a flat open only off rooms of the same flat; the flat's entry off the corridor."""
    gc, gp = flat_group(child), flat_group(parent)
    if _kind(child) == "entry":
        return gp is None
    return gc == gp


def _ptype(p: dict) -> str:
    """The type a room counts as when it is a parent: reception, open halls and flat entries
    count as a passage."""
    return "passage" if _kind(p) in HUB_KINDS else p["type"]


def _parents_allowed(child: dict) -> tuple[str, ...]:
    if _kind(child) in ANY_KINDS:
        return ("passage", "stair") if _kind(child) in ("hub", "hall") else ("passage",)
    t = child["type"]
    if is_lift(t, child.get("name") or ""):
        t = "other"
    if t == "passage":
        return ("stair", "passage", "porch", "lounge", "living", "dining", "drawing")
    if t in ("lounge", "living", "dining"):
        return ("passage", "stair", "porch", "lounge", "living", "dining", "drawing", "kitchen")
    base = PARENTS.get(t, ("passage", "lounge", "living", "dining"))
    if t in WET or t in ("store", "laundry"):
        base = base + ("bedroom",)                       # attached bath / dressing store
    if t == "stair":
        base = base + ("porch",)
    return base


def _door_width(child: dict, parent: dict) -> float:
    return SMALL_DOOR_W if child["type"] in SMALL else DOOR_W


def _clear_of_columns(axis: str, line: float, p: float, w: float, columns: list[dict]) -> bool:
    for c in columns:
        cx, cy = c["x_ft"], c["y_ft"]
        across, along = (cx, cy) if axis == "x" else (cy, cx)
        if abs(across - line) <= COLUMN_CLEAR and not (along <= p - COLUMN_CLEAR + EPS or along >= p + w + COLUMN_CLEAR - EPS):
            return False
    return True


def _clear_of_doors(axis: str, line: float, p: float, w: float, doors: list[dict], level: int) -> bool:
    for d in doors:
        if d["level"] != level or not d.get("points") or d.get("axis") != axis or abs(d["line"] - line) > 1e-4:
            continue
        a, b = d["at_ft"], d["at_ft"] + d["width_ft"]
        if not (p + w + DOOR_GAP <= a + EPS or p >= b + DOOR_GAP - EPS):
            return False
    return True


def door_fits(axis: str, line: float, s: float, e: float, p: float, w: float, columns: list[dict],
              doors: list[dict], level: int) -> bool:
    return (p >= s + MIN_CORNER - EPS and p + w <= e - MIN_CORNER + EPS
            and _clear_of_columns(axis, line, p, w, columns) and _clear_of_doors(axis, line, p, w, doors, level))


def place_on_wall(axis: str, line: float, s: float, e: float, w: float, toward: tuple[float, float],
                  columns: list[dict], doors: list[dict], level: int) -> float | None:
    """Start of a door of width w on the wall [s, e], clear of columns, corners and other
    doors, as near as possible to the point people come from (toward)."""
    target = toward[1] if axis == "x" else toward[0]
    best = None
    p = math.ceil((s + MIN_CORNER) * 4 - EPS) / 4
    while p + w <= e - MIN_CORNER + EPS:
        if door_fits(axis, line, s, e, p, w, columns, doors, level):
            tight = sum(2.0 + (2.0 if g < 0.25 - EPS else 0.0) for g in (p - s, e - p - w) if g < CORNER_GAP - EPS)
            cost = abs(p + w / 2 - target) + tight
            if best is None or cost < best[0] - EPS:
                best = (cost, p)
        p += 0.25
    return None if best is None else best[1]


def _swing_side(axis: str, line: float, into: dict) -> int:
    """+1 if the room `into` lies on the + side of the wall line, else -1."""
    x0, y0, x1, y1 = rect(into)
    mid = (x0 + x1) / 2 if axis == "x" else (y0 + y1) / 2
    return 1 if mid > line else -1


def _hinge_end(axis: str, p: float, w: float, into: dict) -> int:
    """0 = hinge at the start (smaller coordinate), 1 = at the end: the end nearer a corner of
    the room the door opens into, so the open leaf lies against that wall."""
    x0, y0, x1, y1 = rect(into)
    lo, hi = (y0, y1) if axis == "x" else (x0, x1)
    return 0 if (p - lo) <= (hi - (p + w)) else 1


def make_door(level: int, frm: str, to: str, axis: str, line: float, p: float, w: float, into: dict | None,
              kind: str = "door", into_id: str | None = None) -> dict:
    d = {"id": f"D-{frm}-{to}"[:60], "level": level, "from": frm, "to": to, "kind": kind,
         "axis": axis, "line": r2(line), "at_ft": r2(p), "width_ft": w,
         "points": pts(axis, r2(line), r2(p), r2(p + w)), "pinned": False}
    if kind in ("door", "main") and into is not None:
        d["swing_into"] = into_id or into["id"]
        d["swing_dir"] = _swing_side(axis, line, into)
        d["hinge"] = _hinge_end(axis, p, w, into)
    return d


def swing_box(d: dict):
    """The square the door leaf sweeps (its quarter circle sits inside it)."""
    if not d.get("points") or d.get("kind") not in ("door", "main"):
        return None
    w, a, line, s = d["width_ft"], d["at_ft"], d["line"], d["swing_dir"]
    lo, hi = sorted((line, line + s * w))
    return box(lo, a, hi, a + w) if d["axis"] == "x" else box(a, lo, a + w, hi)


def _entrance(floor: dict, outs: list[Outside], site: Site) -> tuple[dict, Outside | None]:
    """The room the house is entered from, and its front wall piece."""
    front_edges = {i for i, e in enumerate(site.edges) if e.is_front} or \
                  {i for i, e in enumerate(site.edges) if e.tag.value == "road"}
    by_id = {r["id"]: r for r in floor["rooms"]}
    order = {"porch": 0, "passage": 1, "lounge": 2, "living": 3, "drawing": 4, "dining": 5}
    best = None
    for o in outs:
        r = by_id[o.room]
        if o.edge not in front_edges or o.e - o.s < DOOR_W + 2 * MIN_CORNER - EPS:
            continue
        lobby = 0 if r["id"].endswith("-lobby") else 1          # Phase 8 names its lobby "L0-lobby"
        key = (lobby if r["type"] != "porch" else -1, order.get(r["type"], 9), -(o.e - o.s))
        if best is None or key < best[0]:
            best = (key, r, o)
    if best is None:                                       # no wall on the front: any outside wall
        for o in outs:
            r = by_id[o.room]
            if o.e - o.s < DOOR_W + 2 * MIN_CORNER - EPS:
                continue
            key = (0, order.get(r["type"], 9), -o.open_ft)
            if best is None or key < best[0]:
                best = (key, r, o)
    if best is None:
        return floor["rooms"][0], None
    return best[1], best[2]


def movement_tree(floor: dict, root: dict, hints: dict[str, str]) -> tuple[dict[str, str | None], list[str]]:
    """Which room each room is entered from. Grows out from the root, one room at a time,
    always taking the most natural next step (hinted parent, then the PARENTS order, then the
    shortest walk)."""
    rooms = {r["id"]: r for r in floor["rooms"]}
    parent: dict[str, str | None] = {root["id"]: None}
    depth = {root["id"]: 0}
    problems = []
    walls = {}
    for a in rooms.values():
        for b in rooms.values():
            if a["id"] < b["id"]:
                sw = shared_wall(a, b)
                if sw:
                    walls[(a["id"], b["id"])] = walls[(b["id"], a["id"])] = sw
    skip = {rid for rid, r in rooms.items() if rid.split("-")[-1].startswith("cup") or
            (r["type"] == "other" and (r.get("name") or "").lower().startswith(("cupboard", "duct", "shaft")))}
    for rid in skip:
        parent.setdefault(rid, None)
    while len(parent) < len(rooms):
        best = None
        for cid, c in rooms.items():
            if cid in parent:
                continue
            allowed = _parents_allowed(c)
            for pid in list(parent):
                if pid in skip:
                    continue
                sw = walls.get((cid, pid))
                if not sw:
                    continue
                need = (SMALL_DOOR_W if c["type"] in SMALL else DOOR_W) + 2 * MIN_CORNER
                if sw[3] - sw[2] < need - EPS:
                    continue
                p = rooms[pid]
                if not may_open(c, p):
                    continue
                pt = _ptype(p)
                if hints.get(cid) == pid:
                    level, rank = 0, -1
                elif pt in allowed:
                    level, rank = 0, allowed.index(pt)
                elif pt not in ("bedroom",) and pt not in WET and pt not in ("store", "laundry"):
                    level, rank = 1, 0
                else:
                    level, rank = 2, 0
                key = (level, rank, depth[pid], -(sw[3] - sw[2]), cid, pid)
                if best is None or key < best[0]:
                    best = (key, cid, pid)
        if best is None:
            for cid in rooms:
                if cid not in parent:
                    problems.append(f"{rooms[cid].get('name') or cid} has no wall long enough for a door "
                                    f"to a room people can reach")
                    parent[cid] = None
            break
        (lvl, *_), cid, pid = best
        parent[cid] = pid
        depth[cid] = depth[pid] + 1
        if lvl == 2:
            problems.append(f"{rooms[cid].get('name') or cid} can only be reached through "
                            f"{rooms[pid].get('name') or pid}")
    return parent, problems


def place_floor_doors(plan: dict, floor: dict, site: Site, columns: list[dict], hints: dict[str, str],
                      keep: list[dict], outs: list[Outside]) -> tuple[list[dict], list[str], dict | None]:
    """All doors of one floor. `keep`: doors from before an edit; a door between the same two
    rooms keeps its place if it still fits (so doors the user moved stay put)."""
    lv = floor["level"]
    rooms = {r["id"]: r for r in floor["rooms"]}
    levels = [f["level"] for f in plan["floors"]]
    ground = lv == (0 if 0 in levels else min(levels))
    problems: list[str] = []
    doors: list[dict] = []
    entrance = None
    old = {(d["from"], d["to"]): d for d in keep if d["level"] == lv and not d.get("user")}
    if ground:
        root, front = _entrance(floor, outs, site)
        entrance = {"room": root["id"], "wall": None if front is None else
                    {"axis": front.axis, "line": front.line, "s": front.s, "e": front.e, "side": front.side}}
    else:
        stairs = [r for r in floor["rooms"] if r["type"] == "stair"]
        root = stairs[0] if stairs else max(floor["rooms"], key=lambda r: (r["type"] == "passage", r["width_ft"] * r["length_ft"]))
    parent, probs = movement_tree(floor, root, hints)
    problems += probs

    # main door first (ground floor)
    entry_pt = None
    if ground:
        if root["type"] == "porch":
            # the porch is open to the front; the main door is between the porch and its first room
            first = [c for c, p in parent.items() if p == root["id"] and rooms[c]["type"] in
                     ("passage", "lounge", "living", "drawing", "dining")]
            fw = entrance["wall"]
            if fw:
                doors.append({"id": "D-outside", "level": lv, "from": "outside", "to": root["id"], "kind": "open",
                              "axis": fw["axis"], "line": r2(fw["line"]), "at_ft": r2(fw["s"]),
                              "width_ft": r2(fw["e"] - fw["s"]), "points": [], "pinned": False})
            if first:
                parent_main = first[0]
                parent.pop(parent_main, None)
                parent[parent_main] = root["id"]
                entrance["main_between"] = [root["id"], parent_main]
        elif entrance["wall"]:
            fw = entrance["wall"]
            o = old.get(("outside", root["id"]))
            x0, y0, x1, y1 = rect(root)
            toward = ((x0 + x1) / 2, (y0 + y1) / 2)
            p = None
            if o and o.get("axis") == fw["axis"] and abs(o["line"] - fw["line"]) < 1e-4 and \
                    door_fits(fw["axis"], fw["line"], fw["s"], fw["e"], o["at_ft"], o["width_ft"], columns, doors, lv):
                p = o["at_ft"]
            for w in (MAIN_DOOR_W, DOOR_W):
                if p is None:
                    p = place_on_wall(fw["axis"], fw["line"], fw["s"], fw["e"], w, toward, columns, doors, lv)
                    mw = w
                else:
                    mw = o["width_ft"] if o else MAIN_DOOR_W
                    break
            if p is None:
                problems.append("no room for the main door clear of the columns")
            else:
                d = make_door(lv, "outside", root["id"], fw["axis"], fw["line"], p, mw, root, "main")
                d["id"] = "D-main"
                if o:
                    d.update({k: o[k] for k in ("hinge", "swing_dir", "swing_into", "pinned") if k in o})
                doors.append(d)
                entry_pt = (d["points"][0][0] + d["points"][1][0]) / 2, (d["points"][0][1] + d["points"][1][1]) / 2
    if entry_pt is None:
        x0, y0, x1, y1 = rect(root)
        entry_pt = ((x0 + x1) / 2, (y0 + y1) / 2)

    # then out along the tree, nearest first, so each door is placed toward the one before
    door_mid: dict[str, tuple[float, float]] = {root["id"]: entry_pt}
    order = sorted((c for c, p in parent.items() if p is not None), key=lambda c: _depth(parent, c))
    for cid in order:
        pid = parent[cid]
        c, p = rooms[cid], rooms[pid]
        sw = shared_wall(c, p)
        if sw is None:
            continue
        axis, line, s, e = sw
        pair = (p["type"], c["type"])
        main = entrance is not None and entrance.get("main_between") == [pid, cid]
        if pair in ARCH_PAIRS and not main:
            kind = "arch"
        else:
            kind = "main" if main else "door"
        w = MAIN_DOOR_W if main else (min(4.0, e - s - 2 * MIN_CORNER) if kind == "arch" else _door_width(c, p))
        if kind == "arch" and w < DOOR_W:
            w = DOOR_W
        o = old.get((pid, cid))
        if o and o.get("sized"):          # Phase 10B: the user set this door's width
            w = o["width_ft"]
        at = None
        if o and o.get("axis") == axis and abs(o["line"] - line) < 1e-4 and abs(o["width_ft"] - w) < 1e-6 and \
                door_fits(axis, line, s, e, o["at_ft"], w, columns, doors, lv):
            at = o["at_ft"]
        if at is None:
            at = place_on_wall(axis, line, s, e, w, door_mid.get(pid, entry_pt), columns, doors, lv)
        if at is None and kind == "main":
            w = DOOR_W
            at = place_on_wall(axis, line, s, e, w, door_mid.get(pid, entry_pt), columns, doors, lv)
        if at is None and kind == "arch":
            w = DOOR_W
            at = place_on_wall(axis, line, s, e, w, door_mid.get(pid, entry_pt), columns, doors, lv)
        if at is None:
            problems.append(f"no room for a door between {c.get('name') or cid} and {p.get('name') or pid} "
                            f"clear of the columns")
            continue
        d = make_door(lv, pid, cid, axis, line, at, w, c if kind != "main" else c, kind)
        if kind == "main":
            d["id"] = "D-main"
        if o and o.get("pinned") and at == o["at_ft"]:
            d.update({k: o[k] for k in ("hinge", "swing_dir", "swing_into", "pinned", "sized") if k in o})
        elif o and at == o["at_ft"] and "hinge" in o and "hinge" in d and o.get("swing_into") in (pid, cid):
            d.update({k: o[k] for k in ("hinge", "swing_dir", "swing_into") if k in o})
        doors.append(d)
        door_mid[cid] = ((d["points"][0][0] + d["points"][1][0]) / 2, (d["points"][0][1] + d["points"][1][1]) / 2)
    _fix_clashes(doors)
    return doors, problems, entrance


def _depth(parent: dict, c: str) -> int:
    n = 0
    while parent.get(c) is not None and n < 100:
        c = parent[c]
        n += 1
    return n


def _fix_clashes(doors: list[dict]) -> None:
    """If two door leaves would hit each other, flip the hinge of the later one (then its swing)."""
    swung = [d for d in doors if swing_box(d) is not None]
    for i, d in enumerate(swung):
        for e in swung[:i]:
            if d["level"] != e["level"]:
                continue
            if swing_box(d).intersection(swing_box(e)).area > 0.05:
                if d.get("pinned"):
                    continue
                d["hinge"] = 1 - d["hinge"]
                if swing_box(d).intersection(swing_box(e)).area > 0.05:
                    d["hinge"] = 1 - d["hinge"]


# --------------------------------------------------------------------------- windows
def required_opening(room: dict, pack=None) -> float:
    """The opening (sq ft) the Karachi rules ask for (Phase 5 rule pack)."""
    from app.rules.engine import load_pack
    pack = pack or load_pack()
    t = room["type"]
    area = room["width_ft"] * room["length_ft"]

    def pct(rule_id, default):
        r = pack.get(rule_id)
        return (r["value"] if r else default) / 100 * area

    k = _kind(room)
    if k in ("work", "learn", "sleep", "unit"):           # offices, classrooms, guest rooms: like living rooms
        return pct("vent.habitable.opening_min", 10)
    if k == "hall":
        return pct("vent.other_room.opening_min", 7.5)
    if k in ("hub", "shop", "service", "store", "parking", "core"):
        return 0.0                                        # reception, shops (glass front), plant rooms
    if t in ("bedroom", "living", "drawing", "dining", "lounge", "servant"):
        return pct("vent.habitable.opening_min", 10)
    if t == "kitchen":
        return pct("vent.kitchen.permanent_opening_min", 15)
    if t in WET:
        r = pack.get("vent.wc_bath.opening_min")
        return r["value"] if r else 2.0
    if t in ("store", "laundry", "prayer"):
        return pct("vent.other_room.opening_min", 7.5)
    if t == "garage":
        return pct("vent.garage.opening_min", 5)
    if t == "stair":
        return pct("vent.staircase.opening_min", 7.5)
    return 0.0


def _kind_for(room: dict, o: Outside) -> str | None:
    if o.open_ft < OPEN_FOR_HIGH:
        return None
    if room["type"] in WET:
        return "vent"
    if o.open_ft < OPEN_FOR_WINDOW:
        return "high"
    if room["type"] == "bedroom" and o.tag in ("mosque", "school"):
        return "high"
    if o.tag == "nala":
        return "high"
    return "window"


def _wall_score(room: dict, o: Outside, kind: str) -> float:
    s = o.scores
    if room["type"] == "bedroom":
        v = s["sun"] + 0.6 * s["privacy"] + 0.4 * s["noise"] + 0.3 * s["view"]
    elif room["type"] == "kitchen":
        v = s["sun"] + 0.3 * s["view"] + (2 if o.tag != "road" else 0)
    else:
        v = s["sun"] + 0.5 * s["view"] + 0.3 * s["privacy"]
    if kind != "window":
        v -= 6
    return v + min(o.e - o.s, 12) * 0.05


def _free_spans(o: Outside, columns: list[dict], doors: list[dict], level: int) -> list[tuple[float, float]]:
    free = [(o.s + WINDOW_END_GAP, o.e - WINDOW_END_GAP)]
    for c in columns:
        across, along = (c["x_ft"], c["y_ft"]) if o.axis == "x" else (c["y_ft"], c["x_ft"])
        if abs(across - o.line) <= 0.8:
            free = subtract(free, (along - 0.75, along + 0.75))
    for d in doors:
        if d["level"] == level and d.get("axis") == o.axis and abs(d.get("line", -1e9) - o.line) < 1e-4 and d.get("points"):
            free = subtract(free, (d["at_ft"] - 0.75, d["at_ft"] + d["width_ft"] + 0.75))
    return [(a, b) for a, b in free if b - a > 1.0 - EPS]


def place_windows(floor: dict, outs: list[Outside], columns: list[dict], doors: list[dict],
                  only: set[str] | None = None, pack=None) -> tuple[list[dict], list[str]]:
    lv = floor["level"]
    windows, notes = [], []
    by_room: dict[str, list[Outside]] = {}
    for o in outs:
        by_room.setdefault(o.room, []).append(o)
    for r in floor["rooms"]:
        if only is not None and r["id"] not in only:
            continue
        if r["type"] in NO_WINDOWS or (r["type"] == "other" and r["id"].split("-")[-1].startswith("cup")):
            continue
        need = required_opening(r, pack)
        want = max(need * MARGIN, r.get("window_sqft") or 0.0) if need > 0 else (r.get("window_sqft") or 0.0)
        if r["type"] in WET:
            want = max(need * MARGIN, 2.5)
        if want <= 0:
            continue
        cands = []
        for o in by_room.get(r["id"], []):
            k = _kind_for(r, o)
            if k:
                cands.append((_wall_score(r, o, k), o, k))
        cands.sort(key=lambda t: (-t[0], t[1].side, t[1].s))
        got = 0.0
        used_sides = set()
        for score, o, k in cands:
            if got >= want - 1e-6:
                break
            if r["type"] in WET and got > 0:
                break
            sill, head = WINDOW[k]
            h = head - sill
            spans = _free_spans(o, columns, doors, lv)
            if not spans:
                continue
            a, b = max(spans, key=lambda t: t[1] - t[0])
            w = (want - got) / h
            w = max(WINDOW_MIN_W[k], math.ceil(w * 2 - EPS) / 2)
            if k == "vent":
                w = max(1.5, min(2.0, w))
            w = min(w, WINDOW_MAX_W, math.floor((b - a) * 2 + EPS) / 2)
            if w < WINDOW_MIN_W[k] - EPS:
                continue
            start = round((a + b - w) / 2 * 4) / 4
            start = min(max(start, a), b - w)
            win = {"id": f"W-{r['id']}-{o.side}-{len(windows)}"[:60], "level": lv, "room": r["id"], "side": o.side,
                   "kind": k, "axis": o.axis, "line": r2(o.line), "at_ft": r2(start), "width_ft": r2(w),
                   "sill_ft": sill, "head_ft": head, "area_sqft": r2(w * h),
                   "points": pts(o.axis, r2(o.line), r2(start), r2(start + w)),
                   "faces": o.faces, "tag": o.tag, "open_ft": o.open_ft,
                   "why": _why(r, o, k)}
            windows.append(win)
            got += w * h
            used_sides.add(o.side)
        if need > 0 and got < need - 1e-6:
            floor_name = "Ground floor" if lv == 0 else f"Floor {lv}"
            notes.append(f"{floor_name}, {r.get('name') or r['id']}: windows give {got:.1f} sq ft, the rules ask for "
                         f"{need:.1f} sq ft (not enough outside wall).")
    return windows, notes


def _why(r: dict, o: Outside, k: str) -> str:
    where = f"{o.tag} side" + (f", faces {o.faces}" if o.faces else "")
    if k == "high":
        if o.open_ft < OPEN_FOR_WINDOW:
            return f"high window: only {o.open_ft:g} ft open in front ({where})"
        return f"high window for privacy ({where})"
    if k == "vent":
        return f"ventilator ({where})"
    return f"sun {o.scores['sun']:g}/10 ({where}), {o.open_ft:g} ft open"


# --------------------------------------------------------------------------- ramp
def ramp_needed(brief: dict | None) -> bool:
    hh = ((brief or {}).get("brief") or brief or {}).get("household") or {}
    return bool(hh.get("elderly") or hh.get("disabled"))


def place_ramp(plan: dict, site: Site, doors: list[dict], entrance: dict | None, needed: bool) -> dict | None:
    if not needed:
        return None
    rise = PLINTH_FT
    run = rise * RAMP_SLOPE
    out = {"needed": True, "rise_ft": rise, "slope": f"1:{RAMP_SLOPE}", "run_ft": run, "width_ft": RAMP_W,
           "fits": False, "landing": None, "run": None, "up": None, "note": ""}
    main = next((d for d in doors if d.get("kind") == "main"), None)
    if main is None:
        out["note"] = "No main door yet, so the ramp could not be placed."
        return out
    ground = min(plan["floors"], key=lambda f: f["level"])
    plot = Polygon(site.shape.corners)
    by_id = {r["id"]: r for r in ground["rooms"]}
    via_porch = main["from"] in by_id and by_id[main["from"]]["type"] == "porch"
    porch = by_id.get(main["from"]) if via_porch else None
    if porch is not None:
        allowed = rbox(porch)
        blocked = unary_union([rbox(r) for r in ground["rooms"] if r["id"] != porch["id"]])
    else:
        allowed = plot
        blocked = unary_union([rbox(r) for r in ground["rooms"]])
    axis, line = main["axis"], main["line"]
    a, b = main["at_ft"], main["at_ft"] + main["width_ft"]
    # outward = away from the room the door leads into
    into = by_id.get(main["to"])
    sgn = -_swing_side(axis, line, into) if into else 1
    mid = (a + b) / 2
    tries = []
    for direction in (-1, 1):
        lo = mid - LANDING / 2
        landing_along = (lo, lo + LANDING)
        if direction < 0:
            run_along = (lo - run, lo)
        else:
            run_along = (lo + LANDING, lo + LANDING + run)
        tries.append((landing_along, run_along, direction))
    for landing_along, run_along, direction in tries:
        def rect_of(along, depth):
            c0, c1 = sorted((line, line + sgn * depth))
            return box(c0, along[0], c1, along[1]) if axis == "x" else box(along[0], c0, along[1], c1)
        land = rect_of(landing_along, LANDING)
        rr = rect_of(run_along, RAMP_W)
        shape = land.union(rr)
        if allowed.buffer(1e-6).covers(shape) and shape.intersection(blocked).area < 1e-3:
            out.update({"fits": True, "landing": [r2(v) for v in land.bounds], "run": [r2(v) for v in rr.bounds],
                        "up": [(-direction if axis == "y" else 0), (-direction if axis == "x" else 0)],
                        "note": f"Ramp 1:{RAMP_SLOPE}, {run:g} ft long, {RAMP_W:g} ft wide, rises {rise:g} ft "
                                f"(plinth ASSUMED {PLINTH_FT:g} ft); 5 x 5 ft landing at the main door."})
            return out
    out["note"] = (f"A 1:{RAMP_SLOPE} ramp needs {run:g} ft plus a 5 ft landing in front of the main door and "
                   f"does not fit here. Ask the architect for a folded ramp or a platform lift.")
    return out


# --------------------------------------------------------------------------- everything
def site_of(site: Site | dict | None) -> Site | None:
    if site is None:
        return None
    return site if isinstance(site, Site) else Site.model_validate(site)


def build_drawing(plan: dict, site: Site | dict, brief: dict | None = None, hints: dict | None = None,
                  previous: dict | None = None, floors: set[int] | None = None,
                  column_sizes: dict | None = None) -> tuple[dict, dict]:
    """(new plan, drawing). The plan comes back with window_sqft set from the drawn windows
    (and the locked column grid). previous + floors: re-do only those floors, keeping the
    other floors' doors and windows."""
    site = site_of(site)
    plan = copy.deepcopy(plan)
    grid = grid_of(plan, site)
    if len(grid.get("x_ft", [])) >= 2 and len(grid.get("y_ft", [])) >= 2:
        plan["grid"] = {"x_ft": [r2(v) for v in grid["x_ft"]], "y_ft": [r2(v) for v in grid["y_ft"]]}
    columns = columns_of(plan, plan.get("grid") or {"x_ft": [], "y_ft": []}, column_sizes)
    scores = score_site(site)
    from app.rules.engine import load_pack
    pack = load_pack()
    prev = previous or {}
    hints = dict(hints or {})
    for d in prev.get("doors", []):
        if d.get("from") != "outside":
            hints.setdefault(d["to"], d["from"])
    doors, windows, notes = [], [], []
    entrance = prev.get("entrance")
    for f in sorted(plan["floors"], key=lambda f: f["level"]):
        lv = f["level"]
        if floors is not None and lv not in floors and prev:
            doors += [d for d in prev.get("doors", []) if d["level"] == lv]
            windows += [w for w in prev.get("windows", []) if w["level"] == lv]
            continue
        if not f["rooms"]:
            continue
        outs = outside_walls(f, site, scores) if lv >= 0 else []      # no windows below ground
        fd, probs, ent = place_floor_doors(plan, f, site, columns, hints, prev.get("doors", []), outs)
        if ent is not None:
            entrance = ent
        # Phase 10B: doors and windows the user added, deleted or resized stay that way
        from app.layout.user_openings import keep_user_doors, keep_user_windows
        fd, unotes = keep_user_doors(plan, f, site, prev, fd, columns, outs)
        probs += unotes
        manual = set(prev.get("manual_windows", []))
        only = {r["id"] for r in f["rooms"] if r["id"] not in manual} if manual else None
        fw, wnotes = place_windows(f, outs, columns, fd, only=only, pack=pack) if lv >= 0 else ([], [])
        if manual:
            kw, knotes = keep_user_windows(f, prev, {"columns": columns, "doors": fd}, outs)
            fw += kw
            wnotes += knotes
        doors += fd
        windows += fw
        notes += probs + wnotes
    area: dict[str, float] = {}
    for w in windows:
        area[w["room"]] = area.get(w["room"], 0) + w["area_sqft"]
    for f in plan["floors"]:
        for r in f["rooms"]:
            r["window_sqft"] = r2(area.get(r["id"], 0.0))
    ramp = place_ramp(plan, site, doors, entrance, ramp_needed(brief))
    if ramp and not ramp["fits"]:
        notes.append(ramp["note"])
    drawing = {
        "drawing_version": DRAWING_VERSION,
        "plan_hash": plan_hash(plan),
        "doors": doors, "windows": windows, "ramp": ramp, "entrance": entrance,
        "columns": columns, "grid": plan.get("grid"),
        "notes": notes,
        "assumed": [f"Plinth {PLINTH_FT:g} ft above the ground outside (for the ramp).",
                    f"Normal window sill {WINDOW['window'][0]:g} ft, head {WINDOW['window'][1]:g} ft; "
                    f"high window and ventilator sill {WINDOW['high'][0]:g} ft, head {WINDOW['high'][1]:g} ft.",
                    f"A normal window needs {OPEN_FOR_WINDOW:g} ft open in front; under {OPEN_FOR_HIGH:g} ft "
                    f"there is no opening.",
                    "Doors 3 ft (2.5 ft toilets and stores, 3.5 ft main door), swinging into the room they serve."],
        "history": (previous or {}).get("history", []),
        # Phase 10B: the user's door and window changes (forgotten by "Reset doors and windows")
        "removed_doors": list(prev.get("removed_doors", [])),
        "manual_windows": list(prev.get("manual_windows", [])),
    }
    return plan, drawing


def reach_check(plan: dict, drawing: dict) -> tuple[bool, list[str]]:
    from app.layout.doors import reachable
    links = [{"from": d["from"], "to": d["to"]} for d in drawing["doors"]]
    return reachable(plan, links)
