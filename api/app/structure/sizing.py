"""Preliminary sizes (Phase 7, step 3): beams, slab, columns, footings. No database, no AI.

All formulas are the simple first-estimate ones from ACI 318-19 (used by the Building Code of
Pakistan) and the roadmap. They size for gravity only. Earthquake and wind are flagged for
the engineer, never designed here.

Beam    depth = span / 12 (roadmap), at least 12 in, 9 in wide (12 in when deeper than 18 in).
Slab    two-way panels: ACI 318-19 Table 8.3.1.2 (beams on all sides):
        h = ln (0.8 + fy/200,000) / (36 + 9 beta), ln = long clear span, beta = long/short;
        one-way panels (long > 2 x short): span / 24 (one end continuous, Table 7.3.1.1);
        never under 5 in. One thickness for the whole building (the thickest panel).
Column  axial: Pu x moment allowance <= 0.65 x 0.80 x [0.85 f'c (Ag - Ast) + fy Ast], 1% steel
        (ACI 318-19 22.4.2 and 10.3.6.2). Moment allowance 1.10 inside, 1.25 edge, 1.50 corner.
        One size from the footing to the top (the ground-storey load decides it), never under 9 x 12 in.
Footing square pad. Area = 1.10 x service load / allowable bearing. Thickness from punching
        shear (two-way, ACI 318-19 22.6.5.2, 4 sqrt(f'c)) and beam shear (one-way, 2 sqrt(f'c)).
        Bottom bars from bending at the column face, at least 0.0018 x b x h.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from app.structure import constants as K
from app.structure.grid import Grid


def up(v: float, step: float) -> float:
    return math.ceil(v / step - 1e-9) * step


# ---------------------------------------------------------------------------- beams
@dataclass
class Beam:
    line: str             # grid line, e.g. "B" or "2"
    between: str          # e.g. "B1-B2"
    span_ft: float
    width_in: float
    depth_in: float


def beam_for(span_ft: float) -> tuple[float, float]:
    d = max(K.BEAM_MIN_IN[1], up(span_ft * 12 / K.BEAM_SPAN_OVER_DEPTH, 1))
    w = 12.0 if d > K.BEAM_WIDE_ABOVE_IN else float(K.BEAM_MIN_IN[0])
    return w, float(d)


def size_beams(grid: Grid) -> tuple[list[Beam], dict[tuple, tuple[float, float]]]:
    ids = {(c.ix, c.iy): c for c in grid.columns}
    beams, sizes = [], {}
    for (ix, iy), c in sorted(ids.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        for dx, dy in ((1, 0), (0, 1)):
            n = ids.get((ix + dx, iy + dy))
            if not n:
                continue
            span = abs(n.x_ft - c.x_ft) + abs(n.y_ft - c.y_ft)
            w, d = beam_for(span)
            line = grid.y_lines[iy].label if dx else grid.x_lines[ix].label
            beams.append(Beam(line, f"{c.id}-{n.id}", round(span, 2), w, d))
            sizes[tuple(sorted([c.id, n.id]))] = (w, d)
    return beams, sizes


# ---------------------------------------------------------------------------- slab
def size_slab(grid: Grid, fy_psi: float) -> tuple[float, dict]:
    """One slab thickness (in) for all floors, and the panel that decides it."""
    worst = (K.SLAB_MIN_IN, {"panel": None, "rule": f"minimum {K.SLAB_MIN_IN:g} in"})
    for a, b in zip(grid.xs, grid.xs[1:]):
        for c, d in zip(grid.ys, grid.ys[1:]):
            lx, ly = b - a, d - c
            short, long_ = sorted((lx, ly))
            if long_ > 2 * short:                                 # one-way
                h = short * 12 / 24
                rule = f"one-way, span {short:g} ft / 24"
            else:
                beta = long_ / short
                ln = long_ * 12 - K.BEAM_MIN_IN[0]                # clear span, inches
                h = ln * (0.8 + fy_psi / 200_000) / (36 + 9 * beta)
                rule = f"two-way {lx:g} x {ly:g} ft, ACI 8.3.1.2"
            h = up(h, 0.5)
            if h > worst[0]:
                worst = (h, {"panel": f"{lx:g} x {ly:g} ft", "rule": rule})
    return worst[0], worst[1]


# ---------------------------------------------------------------------------- columns
def column_capacity_kips(b: float, h: float, fc: float, fy: float) -> float:
    ag = b * h
    ast = K.COLUMN_RHO * ag
    return K.PHI_COLUMN * 0.80 * (0.85 * fc * (ag - ast) + fy * ast) / 1000


def size_column(pu_kips: float, kind: str, fc: float, fy: float) -> dict:
    need = pu_kips * K.COLUMN_MOMENT_FACTOR[kind]
    for b, h in K.COLUMN_SIZES_IN:
        cap = column_capacity_kips(b, h, fc, fy)
        if cap >= need:
            break
    else:
        b, h = K.COLUMN_SIZES_IN[-1]
        cap = column_capacity_kips(b, h, fc, fy)
    ast = K.COLUMN_RHO * b * h
    n = max(4, math.ceil(ast / K.BAR_AREA_SQIN["#5"]))
    n += n % 2
    return {"b_in": b, "h_in": h, "capacity_kips": round(cap, 1), "design_kips": round(need, 1),
            "bars": f"{n} #5", "steel_sqin": round(n * K.BAR_AREA_SQIN["#5"], 2), "ok": cap >= need}


# ---------------------------------------------------------------------------- footings
def size_footing(service_kips: float, factored_kips: float, col_b_in: float, col_h_in: float,
                 q_allow_psf: float, fc: float, fy: float) -> dict:
    area = K.FOOTING_EXTRA * service_kips * 1000 / q_allow_psf
    side = max(K.FOOTING_MIN_FT, up(math.sqrt(area), 0.25))
    a_sqft = side * side
    qu = factored_kips * 1000 / a_sqft                   # psf, factored soil pressure
    c1, c2 = col_b_in / 12, col_h_in / 12
    root = math.sqrt(fc)
    d_in = 6.0
    while d_in < 60:
        d = d_in / 12
        b0 = 2 * (c1 + d) + 2 * (c2 + d)                 # ft
        vu2 = qu * (a_sqft - (c1 + d) * (c2 + d))        # lb
        phi_vc2 = K.PHI_SHEAR * 4 * root * b0 * 12 * d_in
        cant = (side - min(c1, c2)) / 2                 # longest overhang
        vu1 = qu * side * max(cant - d, 0)
        phi_vc1 = K.PHI_SHEAR * 2 * root * side * 12 * d_in
        if vu2 <= phi_vc2 and vu1 <= phi_vc1:
            break
        d_in += 0.5
    h_in = max(K.FOOTING_MIN_THICK_IN, up(d_in + K.FOOTING_COVER_IN, 3))
    d_in = h_in - K.FOOTING_COVER_IN
    cant = (side - min(c1, c2)) / 2
    mu = qu * side * cant ** 2 / 2 * 12                  # lb-in
    as_flex = mu / (0.9 * fy * 0.9 * d_in)
    as_min = 0.0018 * side * 12 * h_in
    as_need = max(as_flex, as_min)                       # sq in across the full width
    bars = max(4, math.ceil(as_need / 0.31))
    spacing = min(12.0, math.floor((side * 12 - 6) / max(bars - 1, 1) * 2) / 2)
    return {"side_ft": side, "thick_in": h_in, "area_sqft": round(a_sqft, 2),
            "service_kips": round(service_kips, 1), "soil_psf": round(service_kips * 1000 * K.FOOTING_EXTRA / a_sqft),
            "bars": f"#5 @ {spacing:g} in each way", "steel_sqin": round(as_need, 2)}


def presumed_bearing(ground: dict | None) -> tuple[float, str, bool]:
    """(allowable bearing tsf, where it came from, is it presumed)."""
    g = ground or {}
    if g.get("bearing_tsf"):
        src = "soil report" if g.get("source") == "report" else "typed in the Ground step"
        return float(g["bearing_tsf"]), src, False
    soil = g.get("soil_type") or "unknown"
    return K.PRESUMED_TSF.get(soil, 0.5), f"presumed for {soil} (no soil test)", True


def as_dict(x) -> dict:
    return asdict(x)
