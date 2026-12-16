"""Worked hand calculations for the 10 Phase 7 cases.

This is written the way an engineer works on paper, NOT with the app's code (it imports
nothing from app/structure): rectangles only, tributary areas from half bays, walls from the
room perimeters, column weight from an assumed 9 x 12 in column. It writes:

    hand_calcs.json   the expected column loads the tests compare against (within 10%)
    HAND-CALCS.md     every step for every case, for the engineer to check by hand

IMPORTANT: these were prepared by the software author, not by an engineer. They need the
engineer's review. When the engineer has checked a case, put their numbers in
hand_calcs.json (and set "reviewed_by"), and the test then compares the app with THEIR numbers.

Run from the api folder:   uv run python tests/golden/structure/hand_calc.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent

# ---- the numbers used (same list as HAND-CALCS.md, section "Loads used")
SLAB_IN = 5.0                     # all bays <= 16 ft: ACI 8.3.1.2 gives < 5 in, so the 5 in minimum
CONC = 150.0
SLAB_PSF = SLAB_IN / 12 * CONC    # 62.5
FINISH = 25.0
ROOF_FINISH = 40.0
LIVE = 40.0
LIVE_ROOF = 40.0
W9 = 100.0                        # psf of wall face, 9 in brick + plaster
W45 = 55.0                        # 4.5 in brick + plaster
PARAPET_H = 3.0
COL_SELF_LB_FT = 9 * 12 / 144 * CONC   # 112.5 lb per ft of height, 9 x 12 in column
WATER_LB_GAL = 10.0 * 1.15
SOLAR_LB_KW = 70 * 5.0
GEN_LB = (400.0, 60.0)


def beam(span):
    d = max(12, math.ceil(span - 1e-9))          # span/12: ft of span = inches of depth
    w = 12 if d > 18 else 9
    return w, d


def rect_of(rooms):
    x0 = min(r["x_ft"] for r in rooms); y0 = min(r["y_ft"] for r in rooms)
    x1 = max(r["x_ft"] + r["width_ft"] for r in rooms); y1 = max(r["y_ft"] + r["length_ft"] for r in rooms)
    return (x0, y0, x1, y1)


def area(r):
    return max(r[2] - r[0], 0) * max(r[3] - r[1], 0)


def inter(a, b):
    return (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))


def perim(r):
    return 2 * ((r[2] - r[0]) + (r[3] - r[1]))


def sides(r):
    """the 4 sides of a rectangle as ((x0,y0),(x1,y1))"""
    x0, y0, x1, y1 = r
    return [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x0, y1), (x1, y1)), ((x0, y0), (x0, y1))]


def seg_len_in(seg, t):
    """length of an axis-aligned segment inside rectangle t (edges included)"""
    (ax, ay), (bx, by) = seg
    if ay == by:
        if not (t[1] - 1e-9 <= ay <= t[3] + 1e-9):
            return 0.0
        return max(0.0, min(bx, t[2]) - max(ax, t[0]))
    if not (t[0] - 1e-9 <= ax <= t[2] + 1e-9):
        return 0.0
    return max(0.0, min(by, t[3]) - max(ay, t[1]))


def minus_overlap(seg, r):
    """parts of a side of the lower roof that are NOT under the upper floor's matching side"""
    (ax, ay), (bx, by) = seg
    out = []
    if ay == by:
        if abs(r[1] - ay) < 1e-9 or abs(r[3] - ay) < 1e-9:
            lo, hi = max(ax, r[0]), min(bx, r[2])
            if hi > lo:
                if lo > ax: out.append(((ax, ay), (lo, ay)))
                if bx > hi: out.append(((hi, ay), (bx, ay)))
                return out
    else:
        if abs(r[0] - ax) < 1e-9 or abs(r[2] - ax) < 1e-9:
            lo, hi = max(ay, r[1]), min(by, r[3])
            if hi > lo:
                if lo > ay: out.append(((ax, ay), (ax, lo)))
                if by > hi: out.append(((ax, hi), (ax, by)))
                return out
    return [seg]


def floor_walls(rooms):
    fp = rect_of(rooms)
    total = sum(2 * (r["width_ft"] + r["length_ft"]) for r in rooms)
    outside = perim(fp)
    inside = (total - outside) / 2
    return fp, outside, inside


def solve(case):
    floors = [f for f in case["plan"]["floors"] if f["rooms"]]
    if case["future_floor"]:
        top = floors[-1]
        floors = floors + [{**top, "level": top["level"] + 1}]
    xs, ys = case["hand_grid"]["x"], case["hand_grid"]["y"]
    n = len(floors)
    fps = [rect_of(f["rooms"]) for f in floors]
    walls = [floor_walls(f["rooms"]) for f in floors]
    sv = case["services"]

    def has(level_idx, x, y):
        r = fps[level_idx]
        return r[0] - 1e-6 <= x <= r[2] + 1e-6 and r[1] - 1e-6 <= y <= r[3] + 1e-6

    cols = {}
    for iy, y in enumerate(ys):
        for ix, x in enumerate(xs):
            on = [k for k in range(n) if has(k, x, y)]
            if on:
                cols[(ix, iy)] = {"id": f"{chr(65 + iy)}{ix + 1}", "x": x, "y": y, "storeys": list(range(max(on) + 1))}

    def trib(ix, iy):
        x0 = (xs[ix - 1] + xs[ix]) / 2 if ix > 0 else xs[ix]
        x1 = (xs[ix] + xs[ix + 1]) / 2 if ix < len(xs) - 1 else xs[ix]
        y0 = (ys[iy - 1] + ys[iy]) / 2 if iy > 0 else ys[iy]
        y1 = (ys[iy] + ys[iy + 1]) / 2 if iy < len(ys) - 1 else ys[iy]
        return (x0, y0, x1, y1)

    slabs = []
    for k in range(n):
        f = floors[k]
        above = k + 1 < n
        fa = fps[k + 1] if above else None
        floor_area = area(fa) if above else 0.0
        roof_area = area(fps[k]) - floor_area
        inside_psf = walls[k + 1][2] * W45 * floors[k + 1]["clear_height_ft"] / floor_area if above else 0.0
        out_lb_ft = W9 * floors[k + 1]["clear_height_ft"] if above else 0.0
        parapet = []
        if roof_area > 0:
            for s in sides(fps[k]):
                parapet += minus_overlap(s, fa) if above else [s]
        solar_psf = (sv.get("solar_kw") or 0) * SOLAR_LB_KW / roof_area if k == n - 1 and roof_area else 0.0
        slabs.append({"k": k, "floor_area": floor_area, "roof_area": roof_area,
                      "floor_dead": SLAB_PSF + FINISH + inside_psf, "roof_dead": SLAB_PSF + ROOF_FINISH + solar_psf,
                      "inside_psf": inside_psf, "out_lb_ft": out_lb_ft, "parapet": parapet, "solar_psf": solar_psf,
                      "inside_ft": walls[k + 1][2] if above else 0.0, "outside_ft": walls[k + 1][1] if above else 0.0})

    # tank (over the stair of the top storey) and roof generator: shared by the bay's corner columns
    top_rooms = floors[-1]["rooms"]
    st = [r for r in top_rooms if r["type"] == "stair"]
    if st:
        tx, ty = st[0]["x_ft"] + st[0]["width_ft"] / 2, st[0]["y_ft"] + st[0]["length_ft"] / 2
    else:
        r = fps[-1]; tx, ty = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2
    gx, gy = (fps[-1][0] + fps[-1][2]) / 2, (fps[-1][1] + fps[-1][3]) / 2

    def bay_cols(px, py):
        ix = max(i for i, v in enumerate(xs) if v <= px + 1e-6)
        iy = max(i for i, v in enumerate(ys) if v <= py + 1e-6)
        return [cols[k]["id"] for k in ((ix, iy), (ix + 1, iy), (ix, iy + 1), (ix + 1, iy + 1))
                if k in cols and (n - 1) in cols[k]["storeys"]]

    tank_lb = (sv.get("overhead_tank_gal") or 0) * WATER_LB_GAL
    gen_lb = GEN_LB[0] + GEN_LB[1] * (sv.get("generator_kva") or 0) if case["generator_on_roof"] and sv.get("generator_kva") else 0.0
    tank_cols = bay_cols(tx, ty) if tank_lb else []
    gen_cols = bay_cols(gx, gy) if gen_lb else []

    results = {}
    for (ix, iy), c in cols.items():
        t = trib(ix, iy)
        D = L = W = 0.0
        steps = []
        for k in c["storeys"]:
            s = slabs[k]
            a_f = area(inter(t, fps[k + 1])) if k + 1 < n else 0.0
            a_r = area(inter(t, fps[k])) - a_f
            out_len = sum(seg_len_in(sd, t) for sd in sides(fps[k + 1])) if k + 1 < n else 0.0
            par_len = sum(seg_len_in(sd, t) for sd in s["parapet"])
            # beams: to each neighbour column that exists in this storey, half the beam
            bl = 0.0
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nb = cols.get((ix + dx, iy + dy))
                if nb and k in nb["storeys"]:
                    span = abs(nb["x"] - c["x"]) + abs(nb["y"] - c["y"])
                    w, d = beam(span)
                    bl += w * (d - SLAB_IN) / 144 * CONC * span / 2
            d_k = a_f * s["floor_dead"] + a_r * s["roof_dead"] + out_len * s["out_lb_ft"] + par_len * PARAPET_H * W45 + bl
            l_k = a_f * LIVE + a_r * LIVE_ROOF
            selfw = COL_SELF_LB_FT * floors[k]["floor_height_ft"]
            w_k = 0.0
            extra = ""
            if k == n - 1 and c["id"] in tank_cols:
                w_k += tank_lb / len(tank_cols); extra += f" + tank {tank_lb / len(tank_cols):,.0f} lb (water)"
            if k == n - 1 and c["id"] in gen_cols:
                d_k += gen_lb / len(gen_cols); extra += f" + generator {gen_lb / len(gen_cols):,.0f} lb"
            D += d_k + selfw; L += l_k; W += w_k
            steps.append({"storey": k, "floor_area": round(a_f, 2), "roof_area": round(a_r, 2), "outside_wall_ft": round(out_len, 2),
                          "parapet_ft": round(par_len, 2), "beams_lb": round(bl), "dead_lb": round(d_k), "live_lb": round(l_k),
                          "self_lb": round(selfw), "water_lb": round(w_k), "extra": extra})
        pu = (1.2 * D + 1.6 * L + 1.2 * W) / 1000
        results[c["id"]] = {"pu_kips": round(pu, 1), "dead_kips": round(D / 1000, 2), "live_kips": round(L / 1000, 2),
                            "water_kips": round(W / 1000, 2), "trib": t, "steps": steps}
    return floors, slabs, results


def md_case(case, floors, slabs, res) -> str:
    names = ["Ground floor", "First floor", "Second floor", "Third floor", "Fourth floor"]
    out = [f"## Case {case['name']}", "", case["description"] + ".", ""]
    out.append(f"Grid lines x: {case['hand_grid']['x']} ft, y: {case['hand_grid']['y']} ft. "
               f"Storeys: {len(floors)}{' (the top one is the floor to add later)' if case['future_floor'] else ''}. "
               f"Services: {json.dumps(case['services'])}" + (", generator on the roof." if case["generator_on_roof"] else "."))
    out += ["", "**Slab loads (per storey, the slab on top of it):**", "",
            "| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |",
            "|---|---|---|---|---|---|---|"]
    for s in slabs:
        out.append(f"| {names[s['k']]} | {s['floor_area']:g} | {s['roof_area']:g} | {s['floor_dead']:.1f} "
                   f"(62.5 + 25 + {s['inside_psf']:.1f}) | {s['roof_dead']:.1f} | {s['inside_ft']:g} ft x 55 x 9.5 / area "
                   f"= {s['inside_psf']:.1f} psf | {s['out_lb_ft']:g} |")
    out += ["", "**Column loads (factored, at the ground storey):**", "",
            "| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |",
            "|---|---|---|---|---|---|"]
    for cid, r in sorted(res.items()):
        out.append(f"| {cid} | {tuple(round(v, 2) for v in r['trib'])} | {r['dead_kips']} | {r['live_kips']} | {r['water_kips']} | **{r['pu_kips']}** |")
    # one column worked in full
    cid = max(res, key=lambda k: res[k]["pu_kips"])
    r = res[cid]
    out += ["", f"**Worked in full: column {cid} (the heaviest).**", ""]
    for st in r["steps"]:
        out.append(f"- {names[st['storey']]}: floor part {st['floor_area']} sq ft, roof part {st['roof_area']} sq ft, "
                   f"outside wall {st['outside_wall_ft']} ft, parapet {st['parapet_ft']} ft, beams {st['beams_lb']:,} lb "
                   f"→ dead {st['dead_lb']:,} lb, live {st['live_lb']:,} lb; column weight {st['self_lb']:,} lb{st['extra']}")
    out.append(f"- Total: D = {r['dead_kips']} k, L = {r['live_kips']} k, W = {r['water_kips']} k → "
               f"Pu = 1.2 x {r['dead_kips']} + 1.6 x {r['live_kips']} + 1.2 x {r['water_kips']} = **{r['pu_kips']} kips**")
    out.append("")
    return "\n".join(out)


HEADER = """# Phase 7 hand calculations (10 cases, 2 to 4 storeys)

> **Needs the engineer's review.** These were worked out by the software author the way an
> engineer does it on paper (rectangles, half bays, 1.2D + 1.6L), not by a licensed engineer.
> Please check every case. Where you get a different number, write yours into
> `hand_calcs.json` (and your name in `reviewed_by`); the test then compares the app with your
> numbers. The app must stay within 10%.

## Loads used

| Item | Value | Where from |
|---|---|---|
| Load factors | 1.2 dead + 1.6 live; water 1.2 | ACI 318-19 5.3.1 |
| Slab | 5 in = 62.5 psf (150 pcf) | 5 in minimum; ACI 8.3.1.2 gives less for these bays |
| Floor finish | 25 psf | assumed |
| Roof treatment | 40 psf | assumed (Karachi roof insulation + tiles) |
| Live load | 40 psf floors, 40 psf roof | ASCE 7 residential; roof assumed used |
| Inside walls | 4.5 in brick, 55 psf of wall x 9.5 ft, spread over the floor | assumed |
| Outside walls | 9 in brick, 100 psf of wall x 9.5 ft = 950 lb per ft, on the edge columns | assumed |
| Parapet | 3 ft of 4.5 in brick = 165 lb per ft | assumed |
| Beams | depth = span / 12 (at least 12 in), 9 in wide; weight below the slab, half to each end | roadmap |
| Column weight | 9 x 12 in = 112.5 lb per ft x 10.5 ft storey | assumed size for the hand check |
| Tank | 10 lb per gallon + 15%, over the stair, shared by the 4 columns of that bay | assumed |
| Solar | 5 psf x 70 sq ft per kW, spread over the roof | assumed |
| Generator on roof | 400 + 60 lb per kVA, middle of the roof, shared by that bay's columns | assumed |

How a column load is found, storey by storey from the top: tributary area (half way to the next
grid line each side) x floor or roof load, plus outside wall or parapet length inside that
rectangle x its weight per foot, plus half of every beam that frames into the column, plus the
column's own weight. Ground-floor walls sit on plinth beams and go to the footing, not the column.

Inside wall length of a floor = (sum of all room perimeters − outside perimeter) / 2.

"""


def main():
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))["cases"]
    out, md = {"reviewed_by": None, "note": "Prepared by the software author. Needs the engineer's review.", "cases": {}}, [HEADER]
    for c in cases:
        floors, slabs, res = solve(c)
        out["cases"][c["name"]] = {"columns": {k: {"pu_kips": v["pu_kips"]} for k, v in sorted(res.items())},
                                   "grid": c["hand_grid"]}
        md.append(md_case(c, floors, slabs, res))
    (HERE / "hand_calcs.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    (HERE / "HAND-CALCS.md").write_text("\n".join(md), encoding="utf-8")
    print(f"{len(cases)} cases written")


if __name__ == "__main__":
    main()
