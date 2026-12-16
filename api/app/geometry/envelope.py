"""Buildable envelope (Phase 4, step 4).

What it works out for one plot:
- which side is front, rear or side (from the side tags drawn in Phase 3)
- the setback on every side, from the rule pack for this plot size, plus the extra
  setback on a side that faces a nala, plus the corner cut (chamfer) where two roads meet
- the buildable area: the plot minus all setback strips, as a polygon (any plot shape)
- coverage (largest ground footprint), FAR (total floor area), allowed floors and height
- for every allowed floor: the buildable polygon and the most floor area allowed on it

Inputs are only the plot shape, the side tags and the rule pack files on disk. Nothing the
user uploads (for example a soil report) is ever passed in here, so a report cannot change
a setback.

How the setback strips work: each side is pushed inward by its setback, as a rectangle the
length of the side. The buildable area is the plot minus all those rectangles. At an outside
corner the two rectangles overlap (normal square corner). At an inside corner of an L-shape
they leave a square corner too, like an architect's offset line.

Every number here needs the architect's check (see PHASE4.md, sign-off).
"""
from __future__ import annotations

import copy
import math
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Iterable, Protocol

import yaml
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import unary_union

from app.geometry.plot import PlotShape

PACKS_DIR = Path(__file__).resolve().parents[2] / "rules" / "packs"
MAIN_PACK = "karachi_sbca"
EXTRAS_PACK = "karachi_site_extras"
SIGNOFF_NOTE = ("Setbacks, coverage, FAR, floors and height come from the rule pack and must be "
                "checked by a licensed architect before use. Rules marked 'needs check' or "
                "'assumed' are not confirmed.")
FLOOR_NAMES = ["Ground", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh"]


class EdgeLike(Protocol):
    tag: object             # EdgeTag or str
    road_width_ft: float | None
    is_front: bool


# --------------------------------------------------------------------------- rule pack
@lru_cache
def _read(name: str) -> dict:
    with (PACKS_DIR / f"{name}.yaml").open(encoding="utf-8") as f:
        return yaml.safe_load(f)


class Rules:
    """Read-only view of the main pack plus the Phase 4 extras."""

    def __init__(self, main: str = MAIN_PACK, extras: str = EXTRAS_PACK):
        m, x = _read(main), _read(extras)
        self.pack = m.get("pack", main)
        self.version = m.get("version")
        self._rules = {r["id"]: r for r in m["rules"]}
        self._rules.update({r["id"]: r for r in x.get("rules", [])})
        self.seismic = copy.deepcopy(x.get("seismic_zones", {}))

    def get(self, rule_id: str) -> dict | None:
        r = self._rules.get(rule_id)
        return copy.deepcopy(r) if r else None

    def band(self, prefix: str, area_sqyd: float) -> dict | None:
        """The rule with this id prefix whose plot band holds the area. Bands are whole sq yd
        (120-199 means 120 up to just under 200). If two bands match (category G or H sits
        inside 1000+), the narrower one wins."""
        best = None
        for rid, r in self._rules.items():
            if not rid.startswith(prefix) or "abutting" in rid or not r.get("plot_band"):
                continue
            lo, hi = r["plot_band"]
            top = math.inf if hi is None else hi + 1
            if lo <= area_sqyd < top:
                width = top - lo
                if best is None or width < best[0]:
                    best = (width, r)
        return copy.deepcopy(best[1]) if best else None


@lru_cache
def default_rules() -> Rules:
    return Rules()


def seismic_zone(city: str, rules: Rules | None = None) -> str | None:
    rules = rules or default_rules()
    return rules.seismic.get("cities", {}).get((city or "").strip().lower())


# --------------------------------------------------------------------------- results
@dataclass
class RuleUse:
    id: str
    value: float
    needs_check: bool = False
    assumed: bool = False

    @classmethod
    def of(cls, r: dict) -> "RuleUse":
        return cls(id=r["id"], value=r["value"], needs_check=bool(r.get("needs_check")),
                   assumed=bool(r.get("assumed")))


@dataclass
class SideSetback:
    index: int
    role: str                     # front, rear, side
    tag: str
    setback_ft: float
    parts: list[RuleUse] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)


@dataclass
class Chamfer:
    corner: int
    length_ft: float
    rule: RuleUse
    triangle: Polygon


@dataclass
class FloorAllowance:
    level: int
    name: str
    max_covered_sqft: float
    limited_by: str               # setbacks, coverage, far


@dataclass
class Envelope:
    plot_area_sqft: float
    plot_area_sqyd: float
    sides: list[SideSetback]
    chamfers: list[Chamfer]
    buildable: MultiPolygon
    coverage: RuleUse | None
    far: RuleUse | None
    height: RuleUse | None
    storeys: RuleUse | None
    allowed_floors: int
    floors: list[FloorAllowance]
    notes: list[str]

    @property
    def buildable_area_sqft(self) -> float:
        return self.buildable.area

    @property
    def coverage_cap_sqft(self) -> float | None:
        return None if self.coverage is None else self.coverage.value / 100 * self.plot_area_sqft

    @property
    def far_total_sqft(self) -> float | None:
        return None if self.far is None else self.far.value * self.plot_area_sqft

    def rules_used(self) -> list[RuleUse]:
        seen: dict[str, RuleUse] = {}
        for s in self.sides:
            for p in s.parts:
                seen[p.id] = p
        for c in self.chamfers:
            seen[c.rule.id] = c.rule
        for r in (self.coverage, self.far, self.height, self.storeys):
            if r:
                seen[r.id] = r
        return list(seen.values())

    def to_dict(self) -> dict:
        used = self.rules_used()
        return {
            "plot_area_sqft": round(self.plot_area_sqft, 2),
            "plot_area_sqyd": round(self.plot_area_sqyd, 2),
            "sides": [{
                "index": s.index, "role": s.role, "tag": s.tag, "setback_ft": round(s.setback_ft, 3),
                "rules": [p.id for p in s.parts], "reasons": s.reasons,
            } for s in self.sides],
            "chamfers": [{"corner": c.corner, "length_ft": c.length_ft, "rule": c.rule.id} for c in self.chamfers],
            "buildable": {
                "area_sqft": round(self.buildable_area_sqft, 2),
                "polygons": polygons_json(self.buildable),
            },
            "coverage_pct": self.coverage.value if self.coverage else None,
            "coverage_cap_sqft": _r(self.coverage_cap_sqft),
            "far": self.far.value if self.far else None,
            "far_total_sqft": _r(self.far_total_sqft),
            "height_max_ft": self.height.value if self.height else None,
            "allowed_floors": self.allowed_floors,
            "floors": [{"level": f.level, "name": f.name, "max_covered_sqft": round(f.max_covered_sqft, 2),
                        "limited_by": f.limited_by} for f in self.floors],
            "rules_used": [u.id for u in used],
            "needs_check": sorted(u.id for u in used if u.needs_check),
            "assumed": sorted(u.id for u in used if u.assumed),
            "notes": self.notes,
            "signoff": SIGNOFF_NOTE,
        }


def _r(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


def polygons_json(mp: MultiPolygon) -> list[dict]:
    out = []
    for poly in mp.geoms:
        out.append({
            "outer": [{"x_ft": round(x, 3), "y_ft": round(y, 3)} for x, y in list(poly.exterior.coords)[:-1]],
            "holes": [[{"x_ft": round(x, 3), "y_ft": round(y, 3)} for x, y in list(h.coords)[:-1]]
                      for h in poly.interiors],
        })
    return out


def as_multi(g) -> MultiPolygon:
    if g.is_empty:
        return MultiPolygon()
    if isinstance(g, Polygon):
        return MultiPolygon([g])
    if isinstance(g, MultiPolygon):
        return g
    polys = [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon) and p.area > 1e-9]
    return MultiPolygon(polys)


# --------------------------------------------------------------------------- sides
def _tag(e: EdgeLike) -> str:
    t = e.tag
    return getattr(t, "value", t) or "open"


def is_rectangle(shape: PlotShape) -> bool:
    return shape.n == 4 and all(abs(a - 90) < 0.5 for a in shape.angles_deg)


def assign_roles(shape: PlotShape, edges: list[EdgeLike]) -> tuple[list[str], list[str]]:
    """front / rear / side for every side, and a note on how the front was chosen."""
    notes: list[str] = []
    n = shape.n
    fronts = [i for i, e in enumerate(edges) if e.is_front]
    if not fronts:
        roads = [i for i, e in enumerate(edges) if _tag(e) == "road"]
        if roads:
            best = max(roads, key=lambda i: (edges[i].road_width_ft or 0, shape.side_lengths_ft[i], -i))
            fronts = [best]
            notes.append(f"No side was marked as the front, so side {best + 1} (the widest road) is used.")
        else:
            fronts = [0]
            notes.append("No road and no front side were given, so side 1 is used as the front. "
                         "Mark the front in the plot step.")
    roles = ["side"] * n
    for i in fronts:
        roles[i] = "front"
    # rear = sides that face the other way from the (first) front: normals more than ~135° apart
    fx, fy = shape.outward_normal(fronts[0])
    for i in range(n):
        if roles[i] == "front":
            continue
        nx, ny = shape.outward_normal(i)
        if nx * fx + ny * fy < -0.7:
            roles[i] = "rear"
    return roles, notes


def side_setbacks(shape: PlotShape, edges: list[EdgeLike], rules: Rules) -> tuple[list[SideSetback], list[str]]:
    area_sqyd = round(shape.area_sqyd, 2)      # 119.9999 from rounding counts as 120
    roles, notes = assign_roles(shape, edges)
    rect = is_rectangle(shape)
    nala = rules.get("setback.nala.extra")
    min_irregular = rules.get("setback.non_rectangular_min")
    out: list[SideSetback] = []
    for i, e in enumerate(edges):
        role, tag = roles[i], _tag(e)
        s = SideSetback(index=i, role=role, tag=tag, setback_ft=0.0)
        base = rules.band(f"setback.{role}.", area_sqyd)
        if base is None:
            s.reasons.append(f"No {role} setback rule for {area_sqyd:.0f} sq yd; 0 ft used.")
        else:
            s.parts.append(RuleUse.of(base))
            s.setback_ft = float(base["value"])
            s.reasons.append(f"{role.capitalize()} setback {base['value']} ft ({base['id']}).")
        # Irregular plot: the book asks for at least 5 ft. Applied where this side has a setback
        # at all (sides with no setback in the table stay at 0). Needs the architect's check.
        if not rect and min_irregular and 0 < s.setback_ft < min_irregular["value"]:
            s.parts.append(RuleUse(id=min_irregular["id"], value=min_irregular["value"], needs_check=True))
            s.setback_ft = float(min_irregular["value"])
            s.reasons.append(f"Plot is not a rectangle: at least {min_irregular['value']} ft ({min_irregular['id']}).")
        if tag == "nala" and nala:
            s.parts.append(RuleUse.of(nala))
            s.setback_ft += float(nala["value"])
            s.reasons.append(f"Faces a nala: plus {nala['value']} ft ({nala['id']}, assumed).")
        out.append(s)
    return out, notes


def chamfer_rule(width_ft: float, rules: Rules) -> dict | None:
    if width_ft >= 110:
        return rules.get("setback.chamfer.road_110ft_plus")
    if width_ft >= 60:
        return rules.get("setback.chamfer.road_60_109ft")
    if width_ft >= 30:
        return rules.get("setback.chamfer.road_30_59ft")
    return None


def chamfers(shape: PlotShape, edges: list[EdgeLike], rules: Rules) -> list[Chamfer]:
    """Corner cut where two road sides meet at an outside corner. Plots up to 120 sq yd use the
    narrower road (25-1.2.1(e)); bigger plots use the wider road (our reading, needs check)."""
    out = []
    n = shape.n
    for k in range(n):
        a, b = (k - 1) % n, k                     # side a ends at corner k, side b starts there
        ea, eb = edges[a], edges[b]
        if _tag(ea) != "road" or _tag(eb) != "road" or shape.angles_deg[k] >= 180:
            continue
        wa, wb = ea.road_width_ft or 0, eb.road_width_ft or 0
        width = min(wa, wb) if shape.area_sqyd <= 120 else max(wa, wb)
        r = chamfer_rule(width, rules)
        if r is None:
            continue
        c = float(r["value"])
        cx, cy = shape.corners[k]
        px, py = shape.corners[a]
        qx, qy = shape.corners[(k + 1) % n]
        la, lb = shape.side_lengths_ft[a], shape.side_lengths_ft[b]
        c_use = min(c, la, lb)
        p1 = (cx + (px - cx) / la * c_use, cy + (py - cy) / la * c_use)
        p2 = (cx + (qx - cx) / lb * c_use, cy + (qy - cy) / lb * c_use)
        use = RuleUse.of(r)
        use.needs_check = use.needs_check or shape.area_sqyd > 120
        out.append(Chamfer(corner=k, length_ft=c_use, rule=use, triangle=Polygon([(cx, cy), p1, p2])))
    return out


def setback_strip(shape: PlotShape, i: int, d: float) -> Polygon | None:
    if d <= 0:
        return None
    (x1, y1), (x2, y2) = shape.corners[i], shape.corners[(i + 1) % shape.n]
    nx, ny = shape.outward_normal(i)
    ix, iy = -nx * d, -ny * d                     # inward
    # a hair longer at both ends so neighbouring strips overlap cleanly at corners
    L = math.hypot(x2 - x1, y2 - y1)
    ux, uy = (x2 - x1) / L * 1e-6, (y2 - y1) / L * 1e-6
    return Polygon([(x1 - ux, y1 - uy), (x2 + ux, y2 + uy), (x2 + ux + ix, y2 + uy + iy), (x1 - ux + ix, y1 - uy + iy)])


# --------------------------------------------------------------------------- main
def compute_envelope(shape: PlotShape, edges: Iterable[EdgeLike], rules: Rules | None = None) -> Envelope:
    rules = rules or default_rules()
    edges = list(edges)
    if len(edges) != shape.n:
        raise ValueError("one edge per side is needed")
    area_sqft = shape.area_sqft
    area_sqyd = round(shape.area_sqyd, 2)
    sides, notes = side_setbacks(shape, edges, rules)
    cuts = chamfers(shape, edges, rules)

    plot = Polygon(shape.corners)
    if not plot.is_valid:
        plot = plot.buffer(0)
    strips = [s for s in (setback_strip(shape, sb.index, sb.setback_ft) for sb in sides) if s is not None]
    strips += [c.triangle for c in cuts]
    remove = unary_union(strips) if strips else None
    buildable = plot.difference(remove) if remove is not None else plot
    buildable = as_multi(buildable.buffer(0))
    # drop slivers thinner than a wall (less than 1 sq ft)
    buildable = MultiPolygon([p for p in buildable.geoms if p.area >= 1.0])
    if buildable.is_empty:
        notes.append("The setbacks leave no buildable area on this plot.")

    cov = rules.band("coverage.footprint_max.", area_sqyd)
    far = rules.band("far.max.", area_sqyd)
    height = rules.band("height.house_max.", area_sqyd)
    storeys = rules.band("height.house_max_storeys.", area_sqyd)
    if storeys:
        allowed = int(storeys["value"])
    elif height:
        allowed = int(height["value"] // 10)      # rough: about 10 ft per floor; needs check
        notes.append("No storey limit in the rule pack for this size; floors worked out from the height at 10 ft each.")
    else:
        allowed = 0
        notes.append("No height rule for this plot size.")
    allowed = min(allowed, len(FLOOR_NAMES))

    floors: list[FloorAllowance] = []
    cap = cov["value"] / 100 * area_sqft if cov else math.inf
    far_left = far["value"] * area_sqft if far else math.inf
    for level in range(allowed):
        options = [(buildable.area, "setbacks"), (cap, "coverage"), (far_left, "far")]
        value, why = min(options, key=lambda t: t[0])
        value = max(0.0, value)
        floors.append(FloorAllowance(level=level, name=FLOOR_NAMES[level], max_covered_sqft=value, limited_by=why))
        far_left -= value
    if far and floors and floors[-1].max_covered_sqft <= 0:
        notes.append("FAR is used up before the top allowed floor.")

    return Envelope(
        plot_area_sqft=area_sqft, plot_area_sqyd=area_sqyd, sides=sides, chamfers=cuts, buildable=buildable,
        coverage=RuleUse.of(cov) if cov else None, far=RuleUse.of(far) if far else None,
        height=RuleUse.of(height) if height else None, storeys=RuleUse.of(storeys) if storeys else None,
        allowed_floors=allowed, floors=floors, notes=notes,
    )
