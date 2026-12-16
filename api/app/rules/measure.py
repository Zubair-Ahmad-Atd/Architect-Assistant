"""Measure a plan (Phase 5, step 1).

Turns a plan into plain numbers the rules can be compared with: plot size and frontage, the
gap between the building and every plot side, the corner cut, ground coverage, floor area on
every floor, height, storeys, and every room's width, area, window and clear height.

Two kinds of plan come in:
- a Project v1 (app/schemas/project.py), like the golden set. Rooms have sizes but no
  position, so the setbacks are the numbers written in setbacks_ft, and a flag points at a
  room or a side, never at a wall.
- a drawn or generated Plan (app/rules/plan.py) on the saved site. Here the gaps are measured
  from the room rectangles to the plot sides, so a flag can point at the exact wall.

Nothing here decides pass or fail. That is engine.py. This file only measures, and notes for
every number which room, wall or side it belongs to, so the app can highlight it.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field
from typing import Optional

from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

from app.geometry.envelope import RuleUse, Rules, assign_roles, chamfers, side_setbacks
from app.rules.plan import WALLS, Plan, PlanRoom
from app.schemas.project import Project, Stair
from app.site.models import Site

BIG = 10_000.0                 # "far away", in feet
FLOOR_NAMES = {-1: "Basement", 0: "Ground floor", 1: "First floor", 2: "Second floor",
               3: "Third floor", 4: "Fourth floor", 5: "Fifth floor"}
ROOM_LABEL = {"bath_wc": "Bath + WC", "wc": "WC", "bath": "Bath", "passage": "Passage"}


def floor_name(level: int) -> str:
    return FLOOR_NAMES.get(level, f"Floor {level}")


def room_label(rtype: str, name: str | None, level: int, number: int | None = None) -> str:
    base = name or ROOM_LABEL.get(rtype, rtype.replace("_", " ").capitalize())
    if number is not None and not name:
        base = f"{base} {number}"
    return f"{base} ({floor_name(level).lower()})"


# --------------------------------------------------------------------------- results
@dataclass
class Element:
    """What a number belongs to, so the app can highlight it."""
    kind: str                              # plot, side, building, floor, room, wall, stair, parking, corner
    label: str
    floor: Optional[int] = None
    room: Optional[str] = None             # room id (drawn plan) or "L0-R3" (Project v1)
    wall: Optional[str] = None             # bottom, right, top, left
    side: Optional[int] = None             # plot side index (0 = side 1)
    corner: Optional[int] = None
    points: Optional[list[list[float]]] = None   # wall end points in feet

    def to_dict(self) -> dict:
        return {k: v for k, v in asdict(self).items() if v is not None}


@dataclass
class SetbackM:
    role: str                              # front, rear, side
    measured_ft: Optional[float]           # None = nothing built facing this side
    element: Element
    parts: list[tuple[RuleUse, float]] = field(default_factory=list)   # (rule, limit after it)
    note: Optional[str] = None


@dataclass
class ChamferM:
    rule: RuleUse
    length_ft: float                       # the cut the rule asks for (after a short side)
    measured_ft: Optional[float]           # how far the nearest room stays from the corner
    element: Element


@dataclass
class FloorM:
    level: int
    floor_height_ft: float
    clear_height_ft: float
    covered_sqft: float
    porch_sqft: float
    element: Element


@dataclass
class RoomM:
    type: str
    width_ft: float                        # the smaller side
    length_ft: float
    area_sqft: float
    window_sqft: float
    clear_height_ft: float
    element: Element


@dataclass
class MeasuredPlan:
    kind: str                              # project_v1 or plan
    area_sqyd: float
    area_sqft: float
    frontage_ft: float
    frontage_el: Element
    setbacks: list[SetbackM]
    chamfers: list[ChamferM]
    corner_plot: bool
    footprint_sqft: float
    floors: list[FloorM]
    rooms: list[RoomM]
    stair: Optional[Stair]
    parking_spaces: int
    notes: list[str] = field(default_factory=list)

    @property
    def above_ground(self) -> list[FloorM]:
        return [f for f in self.floors if f.level >= 0]


def _parts(parts: list[RuleUse]) -> list[tuple[RuleUse, float]]:
    """The limit after each part, in the same order envelope.py adds them:
    the table setback, then the 5 ft minimum for odd plots, then the nala extra."""
    out, cum = [], 0.0
    for p in parts:
        v = float(p.value)
        if p.id.startswith("setback.nala"):
            cum += v
        elif p.id == "setback.non_rectangular_min":
            cum = max(cum, v)
        else:
            cum = v
        out.append((p, cum))
    return out


def _r(v: float) -> float:
    return round(v, 3)


# --------------------------------------------------------------------------- Project v1
def measure_project(p: Project, rules: Rules) -> MeasuredPlan:
    area_sqyd = round(p.plot.area_sqyd, 2)
    sb = p.setbacks_ft
    setbacks = []
    for role, key, value in (("front", "front", sb.front), ("rear", "rear", sb.rear),
                             ("side", "left", sb.left), ("side", "right", sb.right)):
        base = rules.band(f"setback.{role}.", area_sqyd)
        parts = _parts([RuleUse.of(base)]) if base else []
        label = f"{key.capitalize()} side setback" if role == "side" else f"{role.capitalize()} setback"
        setbacks.append(SetbackM(role=role, measured_ft=float(value), parts=parts,
                                 element=Element(kind="side", label=label)))
    floors, rooms = [], []
    for f in sorted(p.floors, key=lambda f: f.level):
        porch = sum(r.width_ft * r.length_ft for r in f.rooms if r.type.value == "porch")
        floors.append(FloorM(level=f.level, floor_height_ft=f.floor_height_ft, clear_height_ft=f.clear_height_ft,
                             covered_sqft=f.covered_area_sqft, porch_sqft=porch,
                             element=Element(kind="floor", label=floor_name(f.level), floor=f.level)))
        counts: dict[str, int] = {}
        for i, r in enumerate(f.rooms):
            t = r.type.value
            counts[t] = counts.get(t, 0) + 1
            same = sum(1 for x in f.rooms if x.type == r.type)
            rooms.append(RoomM(
                type=t, width_ft=min(r.width_ft, r.length_ft), length_ft=max(r.width_ft, r.length_ft),
                area_sqft=r.width_ft * r.length_ft, window_sqft=r.window_sqft, clear_height_ft=f.clear_height_ft,
                element=Element(kind="room", floor=f.level, room=f"L{f.level}-R{i}",
                                label=room_label(t, r.name, f.level, counts[t] if same > 1 else None)),
            ))
    notes = []
    if p.plot.corner:
        notes.append("Corner cut not measured: this plan has no room positions. Draw it in the City rules step.")
    return MeasuredPlan(
        kind="project_v1", area_sqyd=area_sqyd, area_sqft=p.plot.area_sqyd * 9,
        frontage_ft=p.plot.width_ft, frontage_el=Element(kind="plot", label="Plot frontage"),
        setbacks=setbacks, chamfers=[], corner_plot=p.plot.corner,
        footprint_sqft=p.footprint_sqft, floors=floors, rooms=rooms, stair=p.stair,
        parking_spaces=p.parking_spaces, notes=notes,
    )


# --------------------------------------------------------------------------- drawn plan
def _room_poly(r: PlanRoom) -> Polygon:
    return Polygon(r.corners())


def _facing_wall(r: PlanRoom, out_x: float, out_y: float) -> str:
    """The wall of a room whose outside faces the direction (out_x, out_y) the most."""
    normals = {"bottom": (0, -1), "right": (1, 0), "top": (0, 1), "left": (-1, 0)}
    return max(WALLS, key=lambda w: normals[w][0] * out_x + normals[w][1] * out_y)


def _wall_el(r: PlanRoom, level: int, wall: str, label: str) -> Element:
    pts = [[_r(x), _r(y)] for x, y in r.wall(wall)]
    return Element(kind="wall", label=f"{label}, {wall} wall", floor=level, room=r.id, wall=wall, points=pts)


def measure_plan(plan: Plan, site: Site, rules: Rules) -> MeasuredPlan:
    shape = site.shape
    edges = site.edges
    area_sqyd = round(shape.area_sqyd, 2)
    roles, role_notes = assign_roles(shape, edges)
    sides, _ = side_setbacks(shape, edges, rules)

    labels: dict[str, str] = {}
    placed: list[tuple[int, PlanRoom]] = []           # (level, room) above ground
    floors, rooms = [], []
    for f in sorted(plan.floors, key=lambda f: f.level):
        counts: dict[str, int] = {}
        polys = [_room_poly(r) for r in f.rooms]
        covered = unary_union(polys).area if polys else 0.0
        porch = sum(r.width_ft * r.length_ft for r in f.rooms if r.type.value == "porch")
        floors.append(FloorM(level=f.level, floor_height_ft=f.floor_height_ft, clear_height_ft=f.clear_height_ft,
                             covered_sqft=covered, porch_sqft=porch,
                             element=Element(kind="floor", label=floor_name(f.level), floor=f.level)))
        for r in f.rooms:
            t = r.type.value
            counts[t] = counts.get(t, 0) + 1
            same = sum(1 for x in f.rooms if x.type == r.type)
            label = room_label(t, r.name, f.level, counts[t] if same > 1 else None)
            labels[r.id] = label
            rooms.append(RoomM(
                type=t, width_ft=min(r.width_ft, r.length_ft), length_ft=max(r.width_ft, r.length_ft),
                area_sqft=r.width_ft * r.length_ft, window_sqft=r.window_sqft,
                clear_height_ft=r.clear_height_ft or f.clear_height_ft,
                element=Element(kind="room", label=label, floor=f.level, room=r.id),
            ))
            if f.level >= 0:
                placed.append((f.level, r))

    building = unary_union([_room_poly(r) for _, r in placed]) if placed else Polygon()

    # gap from the building to every plot side (negative = past the property line)
    setbacks = []
    n = shape.n
    for i in range(n):
        (x1, y1), (x2, y2) = shape.corners[i], shape.corners[(i + 1) % n]
        ox, oy = shape.outward_normal(i)
        ix, iy = -ox, -oy
        band = Polygon([(x1 - ix * BIG, y1 - iy * BIG), (x2 - ix * BIG, y2 - iy * BIG),
                        (x2 + ix * BIG, y2 + iy * BIG), (x1 + ix * BIG, y1 + iy * BIG)])
        best: tuple[float, int, PlanRoom] | None = None
        for level, r in placed:
            part = _room_poly(r).intersection(band)
            if part.is_empty or part.area < 1e-9:
                continue
            for g in getattr(part, "geoms", [part]):
                if not isinstance(g, Polygon):
                    continue
                for (px, py) in g.exterior.coords:
                    d = (px - x1) * ix + (py - y1) * iy
                    if best is None or d < best[0] - 1e-9:
                        best = (d, level, r)
        side_label = f"Side {i + 1} ({roles[i]})"
        if best is None:
            measured = None if building.is_empty else building.distance(LineString([(x1, y1), (x2, y2)]))
            el = Element(kind="side", label=side_label, side=i)
        else:
            d, level, r = best
            measured = d
            el = _wall_el(r, level, _facing_wall(r, ox, oy), labels[r.id])
            el.side = i
        sb = sides[i]
        setbacks.append(SetbackM(role=roles[i], measured_ft=None if measured is None else _r(measured),
                                 element=el, parts=_parts(sb.parts),
                                 note=f"{side_label}, faces {sb.tag}"))

    # corner cut where two roads meet: how far the nearest room keeps from the corner
    cuts = []
    for c in chamfers(shape, edges, rules):
        k = c.corner
        cx, cy = shape.corners[k]
        px_, py_ = shape.corners[(k - 1) % n]
        qx, qy = shape.corners[(k + 1) % n]
        la, lb = math.hypot(px_ - cx, py_ - cy), math.hypot(qx - cx, qy - cy)
        u = ((px_ - cx) / la, (py_ - cy) / la)
        v = ((qx - cx) / lb, (qy - cy) / lb)
        det = u[0] * v[1] - u[1] * v[0]
        wedge = Polygon([(cx, cy), (cx + u[0] * BIG, cy + u[1] * BIG), (cx + v[0] * BIG, cy + v[1] * BIG)])
        best = None
        for level, r in placed:
            part = _room_poly(r).intersection(wedge)
            if part.is_empty or part.area < 1e-9:
                continue
            for g in getattr(part, "geoms", [part]):
                if not isinstance(g, Polygon):
                    continue
                for (x, y) in g.exterior.coords:
                    dx, dy = x - cx, y - cy
                    a = (dx * v[1] - dy * v[0]) / det
                    b = (u[0] * dy - u[1] * dx) / det
                    if best is None or a + b < best[0] - 1e-9:
                        best = (a + b, level, r)
        out = (-(u[0] + v[0]), -(u[1] + v[1]))
        if best is None:
            el = Element(kind="corner", label=f"Corner {k + 1} (two roads)", corner=k)
            measured = None
        else:
            measured, level, r = best
            el = _wall_el(r, level, _facing_wall(r, *out), labels[r.id])
            el.corner = k
        cuts.append(ChamferM(rule=c.rule, length_ft=c.length_ft,
                             measured_ft=None if measured is None else _r(measured), element=el))

    fronts = [i for i in range(n) if roles[i] == "front"]
    fi = max(fronts, key=lambda i: shape.side_lengths_ft[i]) if fronts else 0
    road_sides = sum(1 for e in edges if getattr(e.tag, "value", e.tag) == "road")
    return MeasuredPlan(
        kind="plan", area_sqyd=area_sqyd, area_sqft=shape.area_sqft,
        frontage_ft=_r(shape.side_lengths_ft[fi]),
        frontage_el=Element(kind="side", label=f"Plot frontage (side {fi + 1})", side=fi),
        setbacks=setbacks, chamfers=cuts, corner_plot=road_sides >= 2,
        footprint_sqft=building.area, floors=floors, rooms=rooms, stair=plan.stair,
        parking_spaces=plan.parking_spaces, notes=list(role_notes),
    )
