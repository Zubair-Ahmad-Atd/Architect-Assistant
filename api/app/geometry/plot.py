"""Plot shapes (Phase 3, step 1).

Three ways to describe a plot, all in feet:

    rectangle(width, depth)              the usual 30 x 60 plot
    from_sides(lengths, angles)          walk round the plot: side lengths and corner angles
    from_corners(points)                 corner positions, e.g. clicked on the canvas

Each one returns a PlotShape (corners, side lengths, corner angles, area) or raises
PlotShapeError with a plain-English message that can be shown to the user.

Conventions
- x to the right, y up (like graph paper). The canvas flips y when it draws.
- Corner i is where side i starts; side i runs from corner i to corner i+1.
- angles_deg[i] is the INSIDE angle at corner i. A rectangle has 90 at every corner;
  the inner corner of an L-shape has 270. 180 is allowed: it splits one straight side in
  two, e.g. when half of it faces a road and half a park.
- 1 sq yd = 9 sq ft.

Pure Python, no extra packages, so it is easy to test.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

MAX_CORNERS = 50
MIN_SIDE_FT = 1.0
MAX_SIDE_FT = 1000.0
MAX_COORD_FT = 5000.0       # corners further than this from (0, 0) are refused
CLOSE_TOL_FT = 0.1          # the walk round the sides must end within 0.1 ft of the start
ANGLE_TOL_DEG = 0.5
SQFT_PER_SQYD = 9.0

Point = tuple[float, float]


class PlotShapeError(ValueError):
    """The plot cannot be built. str(error) is a message for the user."""


@dataclass(frozen=True)
class PlotShape:
    corners: list[Point]                 # in drawing order, not repeated at the end
    side_lengths_ft: list[float]
    angles_deg: list[float]              # inside angle at each corner
    area_sqft: float
    perimeter_ft: float
    clockwise: bool                      # drawing order; outward normals depend on it
    closure_gap_ft: float = 0.0          # only for from_sides: how far the walk ended from the start
    width_ft: float = field(init=False)  # bounding box, for display
    depth_ft: float = field(init=False)

    def __post_init__(self):
        xs = [p[0] for p in self.corners]
        ys = [p[1] for p in self.corners]
        object.__setattr__(self, "width_ft", max(xs) - min(xs))
        object.__setattr__(self, "depth_ft", max(ys) - min(ys))

    @property
    def area_sqyd(self) -> float:
        return self.area_sqft / SQFT_PER_SQYD

    @property
    def n(self) -> int:
        return len(self.corners)

    def outward_normal(self, i: int) -> Point:
        """Unit vector pointing out of the plot from side i."""
        (x1, y1), (x2, y2) = self.corners[i], self.corners[(i + 1) % self.n]
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        nx, ny = (dy / length, -dx / length)      # right-hand normal: outward for anticlockwise
        return (-nx, -ny) if self.clockwise else (nx, ny)

    def to_dict(self) -> dict:
        return {
            "corners": [{"x_ft": round(x, 3), "y_ft": round(y, 3)} for x, y in self.corners],
            "side_lengths_ft": [round(s, 3) for s in self.side_lengths_ft],
            "angles_deg": [round(a, 2) for a in self.angles_deg],
            "area_sqft": round(self.area_sqft, 2),
            "area_sqyd": round(self.area_sqyd, 2),
            "perimeter_ft": round(self.perimeter_ft, 2),
            "width_ft": round(self.width_ft, 2),
            "depth_ft": round(self.depth_ft, 2),
            "closure_gap_ft": round(self.closure_gap_ft, 3),
        }


# --------------------------------------------------------------------------- builders
def rectangle(width_ft: float, depth_ft: float) -> PlotShape:
    """Front side first (along the bottom), then anticlockwise."""
    _check_number(width_ft, "Width")
    _check_number(depth_ft, "Depth")
    w, d = float(width_ft), float(depth_ft)
    return from_corners([(0.0, 0.0), (w, 0.0), (w, d), (0.0, d)])


def l_shape(width_ft: float, depth_ft: float, cut_width_ft: float, cut_depth_ft: float) -> PlotShape:
    """A width x depth rectangle with a cut_width x cut_depth piece missing at the back right."""
    w, d, cw, cd = (float(v) for v in (width_ft, depth_ft, cut_width_ft, cut_depth_ft))
    if not (0 < cw < w and 0 < cd < d):
        raise PlotShapeError("The cut-out must be smaller than the plot on both sides.")
    return from_corners([(0, 0), (w, 0), (w, d - cd), (w - cw, d - cd), (w - cw, d), (0, d)])


def from_sides(lengths_ft: list[float], angles_deg: list[float]) -> PlotShape:
    """Walk round the plot. Start at (0, 0) heading right, go along side 0, turn at corner 1,
    and so on. The walk must come back to the start within 0.1 ft."""
    n = len(lengths_ft)
    _check_count(n)
    if len(angles_deg) != n:
        raise PlotShapeError(f"Give one corner angle for each side: {n} sides but {len(angles_deg)} angles.")
    for i, s in enumerate(lengths_ft):
        _check_side(s, i)
    for i, a in enumerate(angles_deg):
        _check_number(a, f"Angle at corner {i + 1}")
        if not (0 < a < 360):
            raise PlotShapeError(f"Angle at corner {i + 1} is {a:g}°. Use a value between 0 and 360.")

    need = (n - 2) * 180.0
    total = math.fsum(angles_deg)
    if abs(total - need) > ANGLE_TOL_DEG:
        raise PlotShapeError(
            f"The corner angles add up to {total:g}°, but a plot with {n} sides needs {need:g}°."
        )

    pts: list[Point] = [(0.0, 0.0)]
    heading = 0.0
    x = y = 0.0
    for i in range(n):
        x += lengths_ft[i] * math.cos(math.radians(heading))
        y += lengths_ft[i] * math.sin(math.radians(heading))
        heading += 180.0 - angles_deg[(i + 1) % n]       # turn left by the outside angle
        pts.append((x, y))
    gap = math.hypot(pts[-1][0], pts[-1][1])
    if gap > CLOSE_TOL_FT:
        raise PlotShapeError(
            f"The sides do not meet: the last side ends {gap:.2f} ft away from the first corner "
            f"(allowed {CLOSE_TOL_FT} ft). Check the lengths and angles."
        )
    pts.pop()                                            # the last point is the start again
    shape = _build(pts)
    return PlotShape(
        corners=shape.corners, side_lengths_ft=shape.side_lengths_ft, angles_deg=shape.angles_deg,
        area_sqft=shape.area_sqft, perimeter_ft=shape.perimeter_ft, clockwise=shape.clockwise,
        closure_gap_ft=gap,
    )


def from_corners(points: list[Point]) -> PlotShape:
    """Corners in drawing order. A last point equal to the first (closed ring) is dropped."""
    pts = [(float(p[0]), float(p[1])) for p in points]
    for i, (x, y) in enumerate(pts):
        _check_number(x, f"Corner {i + 1} x")
        _check_number(y, f"Corner {i + 1} y")
        if abs(x) > MAX_COORD_FT or abs(y) > MAX_COORD_FT:
            raise PlotShapeError(f"Corner {i + 1} is more than {MAX_COORD_FT:g} ft from the start.")
    if len(pts) > 3 and math.dist(pts[0], pts[-1]) <= CLOSE_TOL_FT:
        pts.pop()
    return _build(pts)


# --------------------------------------------------------------------------- checks
def _build(pts: list[Point]) -> PlotShape:
    n = len(pts)
    _check_count(n)
    sides = [math.dist(pts[i], pts[(i + 1) % n]) for i in range(n)]
    for i, s in enumerate(sides):
        _check_side(s, i)

    signed = 0.5 * math.fsum(
        pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n)
    )
    _check_no_crossing(pts)
    area = abs(signed)
    if area < 1.0:
        raise PlotShapeError("The plot has no area: the corners are all on one line.")
    clockwise = signed < 0

    angles = []
    for i in range(n):
        ax, ay = pts[i - 1]
        bx, by = pts[i]
        cx, cy = pts[(i + 1) % n]
        a_in = math.atan2(ay - by, ax - bx)
        a_out = math.atan2(cy - by, cx - bx)
        turn = math.degrees(a_in - a_out) % 360.0        # inside angle for anticlockwise order
        angles.append(360.0 - turn if clockwise else turn)

    return PlotShape(
        corners=pts, side_lengths_ft=sides, angles_deg=angles, area_sqft=area,
        perimeter_ft=math.fsum(sides), clockwise=clockwise,
    )


def _check_number(v, what: str) -> None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise PlotShapeError(f"{what} must be a number.")


def _check_count(n: int) -> None:
    if n < 3:
        raise PlotShapeError("A plot needs at least 3 corners.")
    if n > MAX_CORNERS:
        raise PlotShapeError(f"A plot can have at most {MAX_CORNERS} corners (this one has {n}).")


def _check_side(s: float, i: int) -> None:
    _check_number(s, f"Side {i + 1}")
    if s < MIN_SIDE_FT:
        shown = f"{s:.2f} ft" if s > -1e6 else "negative"
        raise PlotShapeError(f"Side {i + 1} is {shown}. Every side must be at least {MIN_SIDE_FT:g} ft.")
    if s > MAX_SIDE_FT:
        shown = f"{s:.0f} ft" if s < 1e6 else "far too long"
        raise PlotShapeError(f"Side {i + 1} is {shown}. Every side must be at most {MAX_SIDE_FT:g} ft.")


def _check_no_crossing(pts: list[Point]) -> None:
    n = len(pts)
    segs = [(pts[i], pts[(i + 1) % n]) for i in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            if j == i + 1 or (i == 0 and j == n - 1):
                # neighbours share a corner; they only clash if they fold back onto each other
                if _overlap_collinear(segs[i], segs[j]):
                    raise PlotShapeError(f"Sides {i + 1} and {j + 1} lie on top of each other.")
                continue
            if _segments_touch(*segs[i], *segs[j]):
                raise PlotShapeError(f"Sides {i + 1} and {j + 1} cross or touch. The outline must not cross itself.")


def _orient(a: Point, b: Point, c: Point) -> float:
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _on_segment(a: Point, b: Point, p: Point, eps: float) -> bool:
    return (min(a[0], b[0]) - eps <= p[0] <= max(a[0], b[0]) + eps
            and min(a[1], b[1]) - eps <= p[1] <= max(a[1], b[1]) + eps)


def _segments_touch(p1: Point, p2: Point, p3: Point, p4: Point) -> bool:
    eps = 1e-9 * max(1.0, *(abs(c) for p in (p1, p2, p3, p4) for c in p))
    d1, d2 = _orient(p3, p4, p1), _orient(p3, p4, p2)
    d3, d4 = _orient(p1, p2, p3), _orient(p1, p2, p4)
    if ((d1 > eps and d2 < -eps) or (d1 < -eps and d2 > eps)) and \
       ((d3 > eps and d4 < -eps) or (d3 < -eps and d4 > eps)):
        return True
    scale = 1e-6
    if abs(d1) <= scale and _on_segment(p3, p4, p1, scale):
        return True
    if abs(d2) <= scale and _on_segment(p3, p4, p2, scale):
        return True
    if abs(d3) <= scale and _on_segment(p1, p2, p3, scale):
        return True
    if abs(d4) <= scale and _on_segment(p1, p2, p4, scale):
        return True
    return False


def _overlap_collinear(s1: tuple[Point, Point], s2: tuple[Point, Point]) -> bool:
    """Two neighbouring sides that go back along each other (a spike)."""
    (a, b), (c, d) = s1, s2
    shared = next((p for p in (a, b) if p in (c, d)), None)
    if shared is None:
        return False
    u = b if shared == a else a
    v = d if shared == c else c
    ux, uy = u[0] - shared[0], u[1] - shared[1]
    vx, vy = v[0] - shared[0], v[1] - shared[1]
    cross = ux * vy - uy * vx
    dot = ux * vx + uy * vy
    lu, lv = math.hypot(ux, uy), math.hypot(vx, vy)
    return dot > 0 and abs(cross) <= 1e-9 * lu * lv
