"""Loads on every column (Phase 7, step 2). Pure arithmetic: no database, no AI.

How the load reaches a column (the same way an engineer does it by hand):

1. Floors are storeys. The slab on top of storey k is the floor of storey k+1 where storey
   k+1 has rooms, and roof elsewhere. The columns of storey k hold it up.
2. Each column takes the slab area around it up to half way to the next grid line on each
   side (its "tributary area"), on every slab above it.
3. Load on that area, per square foot (psf):
      floor part:  slab self weight + floor finish + the walls standing on it  (dead)
                   + 40 psf people and furniture                               (live)
      roof part:   slab + roof treatment + parapet + solar panels              (dead)
                   + 40 psf used roof                                          (live)
   Inside walls (4.5 in brick) are spread over their floor: total length x weight / floor area.
   Outside walls (9 in brick) and the roof parapet are line loads: each column takes the
   length of outside wall (or parapet) inside its tributary area. Openings are not taken off.
4. Beams: each beam on a grid line between two columns gives half its weight to each column.
5. The column's own weight, storey by storey.
6. Water tank (full) on the roof over the stair, and a roof generator, are point loads shared by
   the columns around them. Solar panels are spread over the roof.
7. Factored load (what the column is sized for) = 1.2 x dead + 1.6 x live (+ 1.2 x water).
   Service load (what the footing is sized for) = dead + live + water, plus the ground-floor
   walls and plinth beams, which sit on the footings and not on the columns.
8. A future floor is a copy of the top floor's rooms one level up, with the tank and solar moved
   to its roof. Every column carries it now, so it can be built later.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

from app.rules.plan import PlanFloor
from app.structure import constants as K
from app.structure.grid import Grid, footprint


@dataclass
class Services:
    overhead_tank_gal: float = 0.0
    solar_kw: float = 0.0
    generator_kva: float = 0.0
    generator_on_roof: bool = False


@dataclass
class SlabLoad:
    """One slab level and the psf on it."""
    over_level: int                  # the slab on top of this storey
    name: str
    floor_sqft: float
    roof_sqft: float
    slab_psf: float
    floor_dead_psf: float            # slab + finish + inside walls (floor part)
    roof_dead_psf: float             # slab + roof finish + solar (roof part)
    live_floor_psf: float
    live_roof_psf: float
    walls_psf: float                 # inside walls, spread
    outside_wall_lb_ft: float        # outside walls of the floor above, per ft of wall
    outside_wall_ft: float
    parapet_lb_ft: float
    parapet_ft: float
    solar_psf: float
    beams_lb: float
    point_loads: list[dict] = field(default_factory=list)
    floor_region: object = None      # shapely geometry (not returned)
    roof_region: object = None

    def factored_kips(self) -> float:
        d = (self.floor_dead_psf * self.floor_sqft + self.roof_dead_psf * self.roof_sqft + self.beams_lb
             + self.outside_wall_lb_ft * self.outside_wall_ft + self.parapet_lb_ft * self.parapet_ft)
        l = self.live_floor_psf * self.floor_sqft + self.live_roof_psf * self.roof_sqft
        w = sum(p["lb"] for p in self.point_loads if p["kind"] == "water")
        o = sum(p["lb"] for p in self.point_loads if p["kind"] == "dead")
        return (K.LOAD_FACTOR_DEAD * (d + o) + K.LOAD_FACTOR_LIVE * l + K.LOAD_FACTOR_WATER * w) / 1000

    def to_dict(self) -> dict:
        return {
            "over_level": self.over_level, "name": self.name,
            "floor_sqft": round(self.floor_sqft, 1), "roof_sqft": round(self.roof_sqft, 1),
            "slab_psf": round(self.slab_psf, 1), "walls_psf": round(self.walls_psf, 1),
            "floor_dead_psf": round(self.floor_dead_psf, 1), "roof_dead_psf": round(self.roof_dead_psf, 1),
            "outside_wall_ft": round(self.outside_wall_ft, 1), "outside_wall_lb_ft": round(self.outside_wall_lb_ft),
            "parapet_ft": round(self.parapet_ft, 1), "parapet_lb_ft": round(self.parapet_lb_ft),
            "solar_psf": round(self.solar_psf, 1),
            "live_floor_psf": self.live_floor_psf, "live_roof_psf": self.live_roof_psf,
            "beams_kips": round(self.beams_lb / 1000, 2),
            "point_loads": [{**p, "lb": round(p["lb"])} for p in self.point_loads],
            "factored_kips": round(self.factored_kips(), 1),
        }


@dataclass
class ColumnLoad:
    id: str
    kind: str
    trib: dict[int, float] = field(default_factory=dict)     # slab level -> tributary sq ft
    dead_lb: dict[int, float] = field(default_factory=dict)  # per slab, incl. beams
    live_lb: dict[int, float] = field(default_factory=dict)
    water_lb: dict[int, float] = field(default_factory=dict)
    self_lb: dict[int, float] = field(default_factory=dict)  # column weight in each storey
    ground_lb: float = 0.0           # ground walls + plinth beams, straight onto the footing

    def factored_at(self, storey: int) -> float:
        """Factored axial load in this column in storey `storey` (kips)."""
        d = sum(v for k, v in self.dead_lb.items() if k >= storey) + sum(v for k, v in self.self_lb.items() if k >= storey)
        l = sum(v for k, v in self.live_lb.items() if k >= storey)
        w = sum(v for k, v in self.water_lb.items() if k >= storey)
        return (K.LOAD_FACTOR_DEAD * d + K.LOAD_FACTOR_LIVE * l + K.LOAD_FACTOR_WATER * w) / 1000

    def service_base(self) -> float:
        """Unfactored load on the footing (kips): everything + ground walls."""
        return (sum(self.dead_lb.values()) + sum(self.self_lb.values()) + sum(self.live_lb.values())
                + sum(self.water_lb.values()) + self.ground_lb) / 1000

    def factored_footing(self) -> float:
        return self.factored_at(min(self.self_lb)) + K.LOAD_FACTOR_DEAD * self.ground_lb / 1000


def walls_of(floor: PlanFloor) -> tuple[float, float, float]:
    """(outside wall ft, inside wall ft, floor area sq ft) of one floor."""
    fp = footprint(floor)
    if fp.is_empty:
        return 0.0, 0.0, 0.0
    edges = unary_union([box(r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft).boundary for r in floor.rooms])
    outside = fp.boundary.length
    inside = max(edges.length - outside, 0.0)
    return outside, inside, fp.area


def inside_wall_lb(floor: PlanFloor) -> float:
    _, i, _ = walls_of(floor)
    return i * K.WALL_4_5IN_PSF * floor.clear_height_ft


def outside_wall_lb_ft(floor: PlanFloor) -> float:
    return K.WALL_9IN_PSF * floor.clear_height_ft


def _len_in(line, rect) -> float:
    if line is None or line.is_empty:
        return 0.0
    return line.intersection(rect).length


def _trib_rect(grid: Grid, ix: int, iy: int) -> Polygon:
    xs, ys = grid.xs, grid.ys
    x0 = (xs[ix - 1] + xs[ix]) / 2 if ix > 0 else xs[ix]
    x1 = (xs[ix] + xs[ix + 1]) / 2 if ix < len(xs) - 1 else xs[ix]
    y0 = (ys[iy - 1] + ys[iy]) / 2 if iy > 0 else ys[iy]
    y1 = (ys[iy] + ys[iy + 1]) / 2 if iy < len(ys) - 1 else ys[iy]
    return box(x0, y0, x1, y1)


def _area(g) -> float:
    return 0.0 if g is None or g.is_empty else g.area


def slab_name(level: int, roof_only: bool) -> str:
    names = {0: "First floor", 1: "Second floor", 2: "Third floor", 3: "Fourth floor", 4: "Fifth floor"}
    if roof_only:
        return "Roof"
    return f"{names.get(level, f'Level {level + 1}')} slab"


def live_psf(floor: PlanFloor | None) -> float:
    """People-and-furniture load on a slab: from the use of the floor it carries (catalogue,
    ASCE 7-22 Table 4.3-1: offices 50, shops 100, parking 50, warehouse 125 ...); a house 40."""
    use = floor.get("use") if isinstance(floor, dict) else getattr(floor, "use", None)
    if not use:
        return K.LIVE_FLOOR_PSF
    try:
        from app.requirements.catalogue import use_of
        return float(use_of(use).get("live_load_psf") or K.LIVE_FLOOR_PSF)
    except Exception:                      # noqa: BLE001 - an unknown use keeps the house value
        return K.LIVE_FLOOR_PSF


def compute_loads(grid: Grid, floors: list[PlanFloor], services: Services, slab_in: float,
                  beam_size: dict[tuple, tuple[float, float]], column_in: dict[str, tuple[float, float]],
                  ) -> tuple[list[SlabLoad], dict[str, ColumnLoad]]:
    """floors: storeys bottom up (a future floor already appended). beam_size: segment key ->
    (width in, depth in). column_in: column id -> (b, h) in inches."""
    floors = sorted(floors, key=lambda f: f.level)
    fps = [footprint(f) for f in floors]
    slab_psf = slab_in / 12 * K.CONCRETE_PCF
    cols = {c.id: c for c in grid.columns}
    out = {c.id: ColumnLoad(c.id, c.kind) for c in grid.columns}
    slabs: list[SlabLoad] = []
    top = len(floors) - 1

    for k, f in enumerate(floors):
        above = floors[k + 1] if k < top else None
        fp_above = fps[k + 1] if above else Polygon()
        extent = unary_union([fps[k], fp_above])
        floor_reg = fp_above
        roof_reg = extent.difference(fp_above) if above else extent
        floor_area, roof_area = _area(floor_reg), _area(roof_reg)

        walls_psf = inside_wall_lb(above) / floor_area if above and floor_area > 0 else 0.0
        out_line = fp_above.boundary if above else None
        out_lb_ft = outside_wall_lb_ft(above) if above else 0.0
        # parapet on the outer edge of the roof part
        par_line = roof_reg.boundary.intersection(extent.boundary.buffer(0.01)) if roof_area > 0 else None
        par_lb_ft = K.PARAPET_HEIGHT_FT * K.WALL_4_5IN_PSF
        is_top_roof = k == top
        solar_lb = services.solar_kw * K.SOLAR_SQFT_PER_KW * K.SOLAR_PSF if is_top_roof else 0.0
        solar_psf = solar_lb / roof_area if roof_area > 0 else 0.0

        sl = SlabLoad(
            over_level=f.level, name=slab_name(f.level, above is None), floor_sqft=floor_area, roof_sqft=roof_area,
            slab_psf=slab_psf, floor_dead_psf=slab_psf + K.FLOOR_FINISH_PSF + walls_psf,
            roof_dead_psf=slab_psf + K.ROOF_FINISH_PSF + solar_psf,
            live_floor_psf=live_psf(above), live_roof_psf=K.LIVE_ROOF_PSF,
            walls_psf=walls_psf, outside_wall_lb_ft=out_lb_ft, outside_wall_ft=out_line.length if out_line else 0.0,
            parapet_lb_ft=par_lb_ft, parapet_ft=par_line.length if par_line else 0.0,
            solar_psf=solar_psf, beams_lb=0.0,
            floor_region=floor_reg, roof_region=roof_reg,
        )

        # columns in this storey
        here = [c for c in grid.columns if f.level in c.levels]
        for c in here:
            t = _trib_rect(grid, c.ix, c.iy)
            a_f, a_r = _area(t.intersection(floor_reg)), _area(t.intersection(roof_reg))
            cl = out[c.id]
            cl.trib[f.level] = round(a_f + a_r, 2)
            cl.dead_lb[f.level] = (a_f * sl.floor_dead_psf + a_r * sl.roof_dead_psf
                                   + _len_in(out_line, t) * out_lb_ft + _len_in(par_line, t) * par_lb_ft)
            cl.live_lb[f.level] = a_f * sl.live_floor_psf + a_r * sl.live_roof_psf
            cl.water_lb[f.level] = 0.0
            b, h = column_in[c.id]
            cl.self_lb[f.level] = b * h / 144 * K.CONCRETE_PCF * f.floor_height_ft

        # beams on grid lines between two neighbouring columns of this storey, under this slab
        ids = {(c.ix, c.iy): c.id for c in here}
        for (ix, iy), cid in ids.items():
            for dx, dy in ((1, 0), (0, 1)):
                nid = ids.get((ix + dx, iy + dy))
                if not nid:
                    continue
                a, b2 = cols[cid], cols[nid]
                mid = Point((a.x_ft + b2.x_ft) / 2, (a.y_ft + b2.y_ft) / 2)
                if not extent.buffer(0.3).covers(mid):
                    continue
                bw, bd = beam_size[_seg(a, b2)]
                span = abs(a.x_ft - b2.x_ft) + abs(a.y_ft - b2.y_ft)
                w = bw * max(bd - slab_in, 0) / 144 * K.CONCRETE_PCF * span
                sl.beams_lb += w
                out[cid].dead_lb[f.level] += w / 2
                out[nid].dead_lb[f.level] += w / 2

        # ground floor walls and plinth beams go straight onto the footings
        if k == 0:
            g_psf = inside_wall_lb(f) / fps[0].area if fps[0].area > 0 else 0.0
            g_line, g_lb_ft = fps[0].boundary, outside_wall_lb_ft(f)
            for c in here:
                t = _trib_rect(grid, c.ix, c.iy)
                out[c.id].ground_lb = _area(t.intersection(fps[0])) * g_psf + _len_in(g_line, t) * g_lb_ft
            for (ix, iy), cid in ids.items():
                for dx, dy in ((1, 0), (0, 1)):
                    nid = ids.get((ix + dx, iy + dy))
                    if not nid:
                        continue
                    a, b2 = cols[cid], cols[nid]
                    mid = Point((a.x_ft + b2.x_ft) / 2, (a.y_ft + b2.y_ft) / 2)
                    if not fps[0].buffer(0.3).covers(mid):
                        continue
                    bw, bd = beam_size[_seg(a, b2)]
                    span = abs(a.x_ft - b2.x_ft) + abs(a.y_ft - b2.y_ft)
                    w = bw * bd / 144 * K.CONCRETE_PCF * span
                    out[cid].ground_lb += w / 2
                    out[nid].ground_lb += w / 2

        # point loads on the top roof
        if is_top_roof:
            spot = _tank_spot(f)
            if services.overhead_tank_gal:
                lb = services.overhead_tank_gal * K.WATER_LB_PER_GAL * K.TANK_SHELL_FACTOR
                sl.point_loads.append({"what": "Overhead water tank (full)", "kind": "water", "lb": lb,
                                       "x_ft": round(spot[0], 1), "y_ft": round(spot[1], 1)})
                _share(grid, here, spot, lb, out, f.level, "water")
            if services.generator_kva and services.generator_on_roof:
                lb = K.GENERATOR_LB[0] + K.GENERATOR_LB[1] * services.generator_kva
                c = fps[k].centroid
                sl.point_loads.append({"what": "Generator on the roof", "kind": "dead", "lb": lb,
                                       "x_ft": round(c.x, 1), "y_ft": round(c.y, 1)})
                _share(grid, here, (c.x, c.y), lb, out, f.level, "dead")
        slabs.append(sl)
    return slabs, out


def _seg(a, b) -> tuple:
    return tuple(sorted([a.id, b.id]))


def _tank_spot(top: PlanFloor) -> tuple[float, float]:
    """Over the stair if there is one (the usual place in Karachi), else the middle of the roof."""
    st = [r for r in top.rooms if r.type.value == "stair"]
    if st:
        r = st[0]
        return r.x_ft + r.width_ft / 2, r.y_ft + r.length_ft / 2
    c = footprint(top).centroid
    return c.x, c.y


def _share(grid: Grid, here, spot, lb: float, out: dict[str, ColumnLoad], level: int, kind: str) -> None:
    """Split a point load equally between the columns at the corners of the bay it stands in."""
    x, y = spot
    xs, ys = grid.xs, grid.ys
    ix = max(i for i, v in enumerate(xs) if v <= x + 1e-6) if x >= xs[0] else 0
    iy = max(i for i, v in enumerate(ys) if v <= y + 1e-6) if y >= ys[0] else 0
    ids = {(c.ix, c.iy): c.id for c in here}
    near = [ids[k] for k in ((ix, iy), (ix + 1, iy), (ix, iy + 1), (ix + 1, iy + 1)) if k in ids]
    if not near:
        near = [min(here, key=lambda c: (c.x_ft - x) ** 2 + (c.y_ft - y) ** 2).id]
    for cid in near:
        target = out[cid].water_lb if kind == "water" else out[cid].dead_lb
        target[level] = target.get(level, 0.0) + lb / len(near)
