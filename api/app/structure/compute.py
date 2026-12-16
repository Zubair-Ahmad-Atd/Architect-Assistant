"""Puts grid, loads and sizing together into one structure sheet (Phase 7). No database, no AI.

run_structure(...) takes the drawn plan (Phase 5), ground and services (Phase 4), the site
(Phase 3, for the weakest side) and whether a floor will be added later (Phase 6), and returns
everything the structure sheet shows. The same inputs always give the same answer.
"""
from __future__ import annotations

from app.rules.plan import Plan, PlanFloor, PlanRoom
from app.structure import constants as K
from app.structure.grid import Grid, build_grid, side_scores_for
from app.structure.loads import Services, compute_loads, walls_of
from app.structure.sizing import (presumed_bearing, size_beams, size_column, size_footing, size_slab)

FLOOR_NAMES = {-1: "Basement", 0: "Ground floor", 1: "First floor", 2: "Second floor", 3: "Third floor",
               4: "Fourth floor"}


def floor_name(level: int) -> str:
    return FLOOR_NAMES.get(level, f"Floor {level}")


def future_floor_of(plan: Plan) -> PlanFloor:
    """The later floor: the top floor's rooms copied one level up (ASSUMED same layout)."""
    top = max((f for f in plan.floors if f.rooms), key=lambda f: f.level)
    rooms = [PlanRoom(**{**r.model_dump(), "id": f"{r.id}-later"[:40]}) for r in top.rooms]
    return PlanFloor(level=top.level + 1, floor_height_ft=top.floor_height_ft,
                     clear_height_ft=top.clear_height_ft, rooms=rooms)


def _analyse(plan: Plan, grid: Grid, floors: list[PlanFloor], services: Services, fc: float, fy: float):
    beams, beam_sizes = size_beams(grid)
    slab_in, slab_rule = size_slab(grid, fy)
    col_in = {c.id: tuple(K.COLUMN_MIN_IN) for c in grid.columns}
    for _ in range(5):                                   # column weight depends on its size
        slabs, loads = compute_loads(grid, floors, services, slab_in, beam_sizes, col_in)
        sizes = {}
        for c in grid.columns:
            pu = loads[c.id].factored_at(c.levels[0])
            sizes[c.id] = size_column(pu, c.kind, fc, fy)
        new = {cid: (s["b_in"], s["h_in"]) for cid, s in sizes.items()}
        if new == col_in:
            break
        col_in = new
    return beams, slab_in, slab_rule, slabs, loads, sizes


def run_structure(plan: Plan, ground: dict | None = None, services: dict | None = None, site=None,
                  future_floor: bool = False, generator_on_roof: bool = False,
                  fc: float = 3000, fy: float = 60000, footing_depth_ft: float = 5.0,
                  seismic_zone: str | None = None) -> dict:
    plan_floors = sorted([f for f in plan.floors if f.rooms], key=lambda f: f.level)
    if not plan_floors:
        raise ValueError("The plan has no rooms yet. Place the rooms in the City rules step first.")
    sv = services or {}
    svc = Services(overhead_tank_gal=float(sv.get("overhead_tank_gal") or 0), solar_kw=float(sv.get("solar_kw") or 0),
                   generator_kva=float(sv.get("generator_kva") or 0), generator_on_roof=generator_on_roof)
    later = future_floor_of(plan) if future_floor else None
    floors = plan_floors + ([later] if later else [])
    scores = side_scores_for(site) if site is not None else None
    grid = build_grid(plan, scores, extra_floor=later)

    beams, slab_in, slab_rule, slabs, loads, sizes = _analyse(plan, grid, floors, svc, fc, fy)
    now_loads = None
    if later:   # the same grid and sizes, without the later floor: to show what it adds
        _, _, _, _, now_loads, _ = _analyse(plan, grid, plan_floors, svc, fc, fy)

    # ---------------------------------------------------------------- foundation
    g = ground or {}
    tsf, bearing_src, presumed = presumed_bearing(g)
    wt = g.get("water_table_ft")
    q_allow = tsf * K.TSF_TO_PSF
    flags: list[dict] = []
    if wt is not None and wt <= footing_depth_ft:
        q_allow *= 0.5
        flags.append({"code": "footing_in_water", "severity": "engineer", "element": "foundation",
                      "text": f"Water table at {wt:g} ft is at or above the footing bottom ({footing_depth_ft:g} ft): "
                              f"allowable bearing halved to {q_allow / K.TSF_TO_PSF:g} tsf for this estimate. "
                              f"Dewatering and the real bearing are for the engineer."})

    footings = {}
    for c in grid.columns:
        s = sizes[c.id]
        footings[c.id] = size_footing(loads[c.id].service_base(), loads[c.id].factored_footing(),
                                      s["b_in"], s["h_in"], q_allow, fc, fy)

    ground_area = walls_of(plan_floors[0])[2]
    pad_area = sum(f["area_sqft"] for f in footings.values())
    overlaps = []
    byxy = {(c.ix, c.iy): c for c in grid.columns}
    for (ix, iy), c in byxy.items():
        for dx, dy in ((1, 0), (0, 1)):
            n = byxy.get((ix + dx, iy + dy))
            if n:
                gap = abs(n.x_ft - c.x_ft) + abs(n.y_ft - c.y_ft)
                if (footings[c.id]["side_ft"] + footings[n.id]["side_ft"]) / 2 > gap - 0.5:
                    overlaps.append(f"{c.id}-{n.id}")
    ratio = pad_area / ground_area if ground_area else 0
    if ratio > 0.5:
        ftype = "raft"
        flags.append({"code": "raft", "severity": "engineer", "element": "foundation",
                      "text": f"Footings cover {ratio:.0%} of the ground floor: a raft (mat) foundation is "
                              f"likely better. The engineer decides."})
    elif overlaps:
        ftype = "isolated + combined"
        flags.append({"code": "combined_footings", "severity": "warning", "element": ", ".join(overlaps),
                      "text": f"Footings almost touch at {', '.join(overlaps)}: use combined footings there."})
    else:
        ftype = "isolated"

    basement = any(f.level < 0 for f in plan.floors)
    if wt is not None and wt <= K.HIGH_WATER_TABLE_FT:
        flags.append({"code": "basement_water", "severity": "engineer" if basement else "warning",
                      "element": "basement",
                      "text": (f"Water table is high ({wt:g} ft below ground). "
                               + ("The plan has a basement: the engineer must design waterproofing (tanking) "
                                  "and uplift." if basement else
                                  "Do not plan a basement here unless the engineer designs waterproofing "
                                  "(tanking) and uplift."))})
    elif wt is None and not g.get("water_table_not_found"):
        flags.append({"code": "water_table_unknown", "severity": "info", "element": "foundation",
                      "text": "Water table depth is not known. Fill it in the Ground step (from the soil report)."})
    if presumed:
        flags.append({"code": "bearing_presumed", "severity": "warning", "element": "foundation",
                      "text": f"No soil test: footings use a presumed {tsf:g} tsf ({bearing_src}). "
                              f"Get a soil investigation before the engineer finalises them."})

    zone = seismic_zone or g.get("seismic_zone")
    flags.append({"code": "earthquake", "severity": "engineer", "element": "frame",
                  "text": f"Earthquake: seismic zone {zone or 'not known'} (Building Code of Pakistan, "
                          f"BCP-SP 2007). NOT designed here. The engineer must design the frame, joints "
                          f"and column ties for earthquake (ACI 318-19 chapter 18)."})
    flags.append({"code": "wind", "severity": "engineer", "element": "frame",
                  "text": "Wind: NOT designed here. Karachi is on the coast; the engineer must check wind on "
                          "the frame, parapets, the water tank stand and solar frames."})
    open_ground = [r for r in plan_floors[0].rooms if r.type.value in ("porch", "garage")]
    if open_ground and len(plan_floors) > 1:
        flags.append({"code": "soft_storey", "severity": "engineer", "element": "ground floor",
                      "text": "The ground floor has a car porch/garage with rooms above: an open ground floor "
                              "can act as a soft storey in an earthquake. The engineer must check it."})
    if later:
        flags.append({"code": "future_floor", "severity": "info", "element": floor_name(later.level),
                      "text": f"A floor to add later ({floor_name(later.level)}) is included: every column and "
                              f"footing is sized for it now. Its rooms are assumed to match the floor below."})
    if svc.overhead_tank_gal:
        flags.append({"code": "tank_place", "severity": "info", "element": "roof",
                      "text": "The overhead tank is assumed over the stair (or the middle of the roof if there "
                              "is no stair). Move it in the plan and the engineer checks its stand."})
    if svc.generator_kva and not svc.generator_on_roof:
        flags.append({"code": "generator_pad", "severity": "info", "element": "ground",
                      "text": f"Generator ({svc.generator_kva:g} kVA) on the ground: on its own pad, not on the "
                              f"columns. Keep it away from bedrooms."})
    flags.extend(grid.flags)
    for c in grid.columns:
        if not sizes[c.id]["ok"]:
            flags.append({"code": "column_too_big", "severity": "engineer", "element": c.id,
                          "text": f"Column {c.id} needs more than the largest size here ({sizes[c.id]['b_in']}x"
                                  f"{sizes[c.id]['h_in']} in). The engineer must design it."})
    if grid.core and grid.core.get("ok") is False:
        wrong = [r for r in grid.core["rooms"] if not r["on_weak_side"]]
        flags.append({"code": "core_side", "severity": "info", "element": "layout",
                      "text": grid.core["text"] + f" {len(wrong)} of them are on the other half; Phase 8 "
                              f"will place them there."})

    # ---------------------------------------------------------------- tables
    levels = [f.level for f in floors]
    cols_out = []
    for c in grid.columns:
        ld = loads[c.id]
        row = {
            "id": c.id, "x_ft": c.x_ft, "y_ft": c.y_ft, "kind": c.kind, "levels": c.levels,
            "inside_rooms": c.inside_rooms,
            "pu_kips": round(ld.factored_at(c.levels[0]), 1),
            "pu_by_storey": [{"level": lv, "name": floor_name(lv), "kips": round(ld.factored_at(lv), 1)} for lv in c.levels],
            "trib_sqft": {str(k): v for k, v in ld.trib.items()},
            "service_kips": round(ld.service_base(), 1),
            "size": sizes[c.id], "footing": footings[c.id],
        }
        if now_loads is not None:
            row["pu_kips_without_later"] = round(now_loads[c.id].factored_at(c.levels[0]), 1)
        cols_out.append(row)

    # column schedule: one type per size
    types: dict[tuple, list[str]] = {}
    for c in cols_out:
        types.setdefault((c["size"]["b_in"], c["size"]["h_in"], c["size"]["bars"]), []).append(c["id"])
    schedule = [{"mark": f"C{i + 1}", "b_in": b, "h_in": h, "bars": bars, "ties": "#3 @ 6 in (by engineer)",
                 "columns": ids} for i, ((b, h, bars), ids) in enumerate(sorted(types.items()))]
    mark = {cid: s["mark"] for s in schedule for cid in s["columns"]}
    for c in cols_out:
        c["mark"] = mark[c["id"]]

    btypes: dict[tuple, list[str]] = {}
    for b in beams:
        btypes.setdefault((b.width_in, b.depth_in), []).append(b.between)
    beam_schedule = [{"mark": f"B{i + 1}", "width_in": w, "depth_in": d,
                      "max_span_ft": max(x.span_ft for x in beams if (x.width_in, x.depth_in) == (w, d)),
                      "count": len(ids), "beams": ids} for i, ((w, d), ids) in enumerate(sorted(btypes.items()))]

    per_floor = []
    for sl in slabs:
        here = [c for c in grid.columns if sl.over_level in c.levels]
        per_floor.append({**sl.to_dict(), "storey_name": floor_name(sl.over_level),
                          "columns": len(here),
                          "storey_total_kips": round(sum(loads[c.id].factored_at(sl.over_level) for c in here), 1)})

    total_now = sum(r.get("pu_kips_without_later", r["pu_kips"]) for r in cols_out)
    return {
        "notice": K.NOTICE,
        "inputs": {
            "floors": [floor_name(lv) for lv in levels], "future_floor": bool(later),
            "bearing_tsf": tsf, "bearing_source": bearing_src, "bearing_presumed": presumed,
            "allowable_psf": round(q_allow), "water_table_ft": wt, "seismic_zone": zone,
            "fc_psi": fc, "fy_psi": fy, "footing_depth_ft": footing_depth_ft,
            "services": {"overhead_tank_gal": svc.overhead_tank_gal, "solar_kw": svc.solar_kw,
                         "generator_kva": svc.generator_kva, "generator_on_roof": svc.generator_on_roof},
        },
        "grid": grid.to_dict(),
        "columns": cols_out,
        "column_schedule": schedule,
        "beams": [b.__dict__ for b in beams],
        "beam_schedule": beam_schedule,
        "slab": {"thick_in": slab_in, **slab_rule},
        "loads_per_floor": per_floor,
        "foundation": {"type": ftype, "depth_ft": footing_depth_ft, "footing_area_sqft": round(pad_area, 1),
                       "ground_floor_sqft": round(ground_area, 1), "ratio": round(ratio, 2)},
        "totals": {"base_kips": round(sum(r["pu_kips"] for r in cols_out), 1),
                   "base_kips_without_later": round(total_now, 1)},
        "flags": flags,
        "assumptions": assumptions(),
    }


def assumptions() -> list[str]:
    return [
        "Loads: 1.2 dead + 1.6 live (ACI 318-19); water in the tank x 1.2. No live load reduction.",
        f"Concrete {K.CONCRETE_PCF:g} pcf; floor finish {K.FLOOR_FINISH_PSF:g} psf; roof treatment {K.ROOF_FINISH_PSF:g} psf (assumed).",
        f"Live load {K.LIVE_FLOOR_PSF:g} psf on floors, {K.LIVE_ROOF_PSF:g} psf on the roof (used roof, assumed).",
        f"Walls: outside 9 in brick {K.WALL_9IN_PSF:g} psf of wall, inside 4.5 in {K.WALL_4_5IN_PSF:g} psf (assumed), full room height, no openings taken off; spread over the floor.",
        f"Parapet {K.PARAPET_HEIGHT_FT:g} ft of 4.5 in brick on roof edges; solar {K.SOLAR_PSF:g} psf over {K.SOLAR_SQFT_PER_KW:g} sq ft per kW.",
        f"Tank: {K.WATER_LB_PER_GAL:g} lb per gallon + {round((K.TANK_SHELL_FACTOR - 1) * 100)}% for the tank and stand.",
        "Columns: 1% steel, 0.65 x 0.80 axial capacity, x1.10 / 1.25 / 1.50 for inside / edge / corner columns (bending allowance).",
        "Beams: depth = span / 12, at least 12 in; slab at least 5 in.",
        "Footings: square pads, +10% for their own weight and soil; 1 tsf = 2000 psf.",
        "Earthquake and wind: not designed, flagged for the engineer.",
    ]
