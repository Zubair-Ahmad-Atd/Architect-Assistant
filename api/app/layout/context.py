"""What the solver needs to know about the plot (Phase 8, step 2 inputs). Pure geometry, no AI.

- The building box: the largest upright rectangle inside the buildable area of the plot
  (Phase 4 envelope: plot minus setbacks and corner cuts). Every room of every floor is
  placed inside it. For a rectangular plot it is exactly the buildable area.
- The four sides of the box (bottom, right, top, left) and what each one faces: the plot
  side behind it (Phase 3 tag: road, park, mosque ...), its Phase 3 scores, how far the
  plot line is, and whether a window may open on it.
- The Qibla direction on the drawing (from north_deg), for the toilet rule.
- The bulk limits from the rule pack: footprint (coverage) and total floor area (FAR).

Units: the solver works in half feet (U = 0.5 ft), so every wall sits on a 6 inch grid.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from shapely.geometry import Polygon, box
from shapely.prepared import prep

from app.geometry.envelope import assign_roles, compute_envelope
from app.rules.engine import load_pack
from app.site.models import Site
from app.site.score import score_site

U = 0.5                       # ft per solver unit
SIDES = ("bottom", "right", "top", "left")
NORMALS = {"bottom": (0.0, -1.0), "right": (1.0, 0.0), "top": (0.0, 1.0), "left": (-1.0, 0.0)}
PUBLIC = {"road", "park", "nala"}          # open to the sky for good: a window may face it at any distance
WINDOW_GAP_FT = 3.0           # ASSUMED: open space needed in front of a window on a neighbour's side
                              # (KBTPR: no openings on the property line; 3 ft = service airwell width)

# Karachi (City of Karachi centre). The Qibla bearing is the great-circle direction to the Kaaba.
KARACHI = (24.8607, 67.0011)
KAABA = (21.4225, 39.8262)


def qibla_bearing(lat: float = KARACHI[0], lon: float = KARACHI[1]) -> float:
    """Compass bearing (0 = north, clockwise) from (lat, lon) to the Kaaba. Karachi: about 267.7."""
    p1, l1 = math.radians(lat), math.radians(lon)
    p2, l2 = math.radians(KAABA[0]), math.radians(KAABA[1])
    d = l2 - l1
    y = math.sin(d) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(d)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def to_u(ft: float) -> int:
    return int(round(ft / U))


@dataclass
class BoxSide:
    name: str                 # bottom, right, top, left (of the building box, on the drawing)
    edge: int | None          # plot side index behind it
    tag: str                  # road, park, building, mosque, school, nala, open
    role: str                 # front, rear, side
    gap_ft: float             # from the box side to the plot line
    public: bool
    scores: dict              # access, view, privacy, noise, sun, total (Phase 3, 0-10)
    faces: str = ""           # compass direction

    def to_dict(self) -> dict:
        return {"name": self.name, "edge": self.edge, "tag": self.tag, "role": self.role,
                "gap_ft": round(self.gap_ft, 2), "public": self.public, "scores": self.scores,
                "faces": self.faces}


@dataclass
class Context:
    site: Site
    box_ft: tuple[float, float, float, float]      # x0, y0, x1, y1 in plot feet
    sides: dict[str, BoxSide]
    front: str                # box side that faces the front road
    weak: str                 # box side with the lowest Phase 3 total (stair, toilets, store go here)
    qibla_deg: float          # compass bearing of the Qibla
    qibla_vec: tuple[float, float]                 # the same direction on the drawing
    plot_area_sqft: float
    plot_area_sqyd: float
    coverage_cap_sqft: float
    far_total_sqft: float
    allowed_floors: int
    notes: list[str] = field(default_factory=list)

    @property
    def W(self) -> int:
        return to_u(self.box_ft[2] - self.box_ft[0])

    @property
    def H(self) -> int:
        return to_u(self.box_ft[3] - self.box_ft[1])

    def x_ft(self, u: int) -> float:
        return round(self.box_ft[0] + u * U, 2)

    def y_ft(self, u: int) -> float:
        return round(self.box_ft[1] + u * U, 2)

    def toilet_axes(self) -> list[str]:
        """Axes along which a toilet's long side may run, so the WC seat (set against a short
        wall, the user facing along the long side) neither faces nor backs onto the Qibla.
        An axis is allowed when it is at least 45 degrees off the Qibla line."""
        qx, qy = self.qibla_vec
        ok = [a for a, (ax, ay) in (("x", (1.0, 0.0)), ("y", (0.0, 1.0))) if abs(ax * qx + ay * qy) <= math.cos(math.radians(45)) + 1e-9]
        return ok or ["x", "y"]

    def to_dict(self) -> dict:
        return {
            "box_ft": [round(v, 2) for v in self.box_ft],
            "sides": {k: s.to_dict() for k, s in self.sides.items()},
            "front": self.front, "weak": self.weak,
            "qibla_deg": round(self.qibla_deg, 1),
            "toilet_axes": self.toilet_axes(),
            "coverage_cap_sqft": round(self.coverage_cap_sqft, 1),
            "far_total_sqft": round(self.far_total_sqft, 1),
            "allowed_floors": self.allowed_floors,
            "notes": self.notes,
        }


def largest_rect(poly: Polygon, step: float = U) -> tuple[float, float, float, float] | None:
    """Largest upright rectangle (on a `step` grid) inside a polygon: histogram method."""
    if poly.is_empty:
        return None
    minx, miny, maxx, maxy = poly.bounds
    x0 = math.ceil(minx / step - 1e-9) * step
    y0 = math.ceil(miny / step - 1e-9) * step
    nx = int(math.floor((maxx - x0) / step + 1e-9))
    ny = int(math.floor((maxy - y0) / step + 1e-9))
    if nx <= 0 or ny <= 0:
        return None
    pp = prep(poly.buffer(1e-6))
    if pp.contains(box(x0, y0, x0 + nx * step, y0 + ny * step)):
        return (x0, y0, x0 + nx * step, y0 + ny * step)
    heights = [0] * nx
    best = (0.0, None)
    for j in range(ny):
        for i in range(nx):
            c = box(x0 + i * step, y0 + j * step, x0 + (i + 1) * step, y0 + (j + 1) * step)
            heights[i] = heights[i] + 1 if pp.contains(c) else 0
        stack: list[int] = []
        for i in range(nx + 1):
            h = heights[i] if i < nx else 0
            while stack and heights[stack[-1]] >= h:
                top = stack.pop()
                left = stack[-1] + 1 if stack else 0
                area = heights[top] * (i - left)
                if area > best[0]:
                    best = (area, (x0 + left * step, y0 + (j - heights[top] + 1) * step,
                                   x0 + i * step, y0 + (j + 1) * step))
            stack.append(i)
    return best[1]


def build_context(site: Site | dict) -> Context:
    site = site if isinstance(site, Site) else Site.model_validate(site)
    shape = site.shape
    pack = load_pack()
    env = compute_envelope(shape, site.edges, pack)
    if env.buildable.is_empty:
        raise ValueError("The setbacks leave no buildable area on this plot.")
    biggest = max(env.buildable.geoms, key=lambda g: g.area)
    rect = largest_rect(biggest)
    if rect is None:
        raise ValueError("No room-sized rectangle fits inside the buildable area.")
    x0, y0, x1, y1 = rect
    notes = []
    if biggest.area - (x1 - x0) * (y1 - y0) > 1:
        notes.append(f"The buildable area is not a rectangle; rooms are placed in the largest rectangle "
                     f"inside it ({x1 - x0:g} x {y1 - y0:g} ft).")

    roles, _ = assign_roles(shape, site.edges)
    scores = {s.index: s for s in score_site(site)}
    poly = Polygon(shape.corners)
    mids = {"bottom": ((x0 + x1) / 2, y0), "right": (x1, (y0 + y1) / 2),
            "top": ((x0 + x1) / 2, y1), "left": (x0, (y0 + y1) / 2)}
    sides: dict[str, BoxSide] = {}
    for name in SIDES:
        nx, ny = NORMALS[name]
        mx, my = mids[name]
        best = None
        for i in range(shape.n):
            ox, oy = shape.outward_normal(i)
            if ox * nx + oy * ny < 0.5:
                continue
            (ax, ay), (bx, by) = shape.corners[i], shape.corners[(i + 1) % shape.n]
            # distance from the box side's middle, along its normal, to the plot side's line
            den = nx * ox + ny * oy
            t = ((ax - mx) * ox + (ay - my) * oy) / den
            if t < -1e-6:
                continue
            px, py = mx + nx * t, my + ny * t
            # prefer the side actually hit by the ray; fall back to the nearest line
            seg_len = math.hypot(bx - ax, by - ay)
            along = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (seg_len ** 2 or 1)
            hit = -1e-6 <= along <= 1 + 1e-6
            key = (0 if hit else 1, t)
            if best is None or key < best[0]:
                best = (key, i, t)
        if best is None:                      # should not happen on a real plot
            sides[name] = BoxSide(name, None, "building", "side", 0.0, False,
                                  {"access": 0, "view": 0, "privacy": 5, "noise": 5, "sun": 0, "total": 2})
            continue
        _, i, t = best
        e = site.edges[i]
        tag = e.tag.value
        sc = scores[i]
        sides[name] = BoxSide(
            name=name, edge=i, tag=tag, role=roles[i], gap_ft=max(0.0, t), public=tag in PUBLIC,
            scores={"access": sc.access, "view": sc.view, "privacy": sc.privacy, "noise": sc.noise,
                    "sun": sc.sun, "total": sc.total},
            faces=sc.faces,
        )
    fronts = [s for s in SIDES if sides[s].role == "front"]
    if not fronts:
        fronts = [s for s in SIDES if sides[s].tag == "road"] or ["bottom"]
    front = max(fronts, key=lambda s: (site.edges[sides[s].edge].is_front if sides[s].edge is not None else False,
                                       (x1 - x0) if s in ("bottom", "top") else (y1 - y0)))
    others = [s for s in SIDES if s != front]
    weak = min(others, key=lambda s: (sides[s].scores["total"], SIDES.index(s)))

    qd = qibla_bearing()
    th = math.radians(site.north_deg + qd)
    qvec = (math.sin(th), math.cos(th))
    cov = env.coverage_cap_sqft if env.coverage_cap_sqft is not None else env.plot_area_sqft
    far = env.far_total_sqft if env.far_total_sqft is not None else math.inf
    return Context(site=site, box_ft=rect, sides=sides, front=front, weak=weak, qibla_deg=qd, qibla_vec=qvec,
                   plot_area_sqft=env.plot_area_sqft, plot_area_sqyd=env.plot_area_sqyd,
                   coverage_cap_sqft=cov, far_total_sqft=far, allowed_floors=env.allowed_floors,
                   notes=notes + list(env.notes))
