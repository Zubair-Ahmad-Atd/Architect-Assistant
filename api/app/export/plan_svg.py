"""Floor plans with dimensions (Phase 9, step 3), drawn as sheet shapes (sheet.py).

draw_floor(...)   adds one floor plan to a Sheet at a given scale: walls (9 in outside,
                  4.5 in inside), columns, doors with their swing, windows (high windows
                  dashed), the stair, open-to-sky areas, the ramp, the plot line with side
                  names, column grid bubbles, room names and sizes, three dimension strings
                  below and to the left (rooms, overall, plot with setbacks), north arrow
                  and a 10 ft scale bar.
floor_svg(...)    the same floor as a stand-alone SVG at 1:100 (mm units), for the screen.
to_svg(sheet)     any Sheet as SVG text.

Coordinates in: plot feet, y up (the Phase 3/5 convention). Out: mm on paper, y up.
"""
from __future__ import annotations

import math
from html import escape

from shapely.geometry import Polygon, box
from shapely.ops import unary_union

from app.export.sheet import (Arc, Circle, Frame, Line, Poly, Rect, Sheet, Text, chain, fmt_ft, fmt_in, inches)

OUTER_T = 0.75        # ft, 9 in brick wall
INNER_T = 0.375       # ft, 4.5 in partition
WALL_FILL = "#3a3a3a"
THIN = 0.13
MED = 0.25
DIM_GAP = 7.0         # mm between dimension rows
FLOOR_TITLE = {-1: "BASEMENT", 0: "GROUND FLOOR", 1: "FIRST FLOOR", 2: "SECOND FLOOR", 3: "THIRD FLOOR",
               4: "FOURTH FLOOR"}
TAG_NAME = {"road": "ROAD", "park": "PARK", "building": "NEIGHBOUR", "mosque": "MOSQUE", "school": "SCHOOL",
            "nala": "NALA (DRAIN)", "open": "OPEN PLOT"}


def floor_title(level: int) -> str:
    return FLOOR_TITLE.get(level, f"FLOOR {level}")


def _rect(r):
    return r["x_ft"], r["y_ft"], r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"]


def _inside_any(boxes, x, y) -> bool:
    return any(b[0] < x < b[2] and b[1] < y < b[3] for b in boxes)


def wall_pieces(floor: dict) -> list[dict]:
    """Every wall of one floor once: {axis, line, s, e, outer}. A wall between two rooms is an
    inner wall; with a room on one side only, an outer wall. Open sides of a porch get none."""
    rooms = floor["rooms"]
    boxes = [_rect(r) for r in rooms]
    porch = [_rect(r) for r in rooms if r["type"] == "porch"]
    solid = [_rect(r) for r in rooms if r["type"] != "porch"]
    lines: dict[tuple[str, float], list[float]] = {}
    for x0, y0, x1, y1 in boxes:
        for key, a, b in ((("x", round(x0, 4)), y0, y1), (("x", round(x1, 4)), y0, y1),
                          (("y", round(y0, 4)), x0, x1), (("y", round(y1, 4)), x0, x1)):
            lines.setdefault(key, []).extend([a, b])
    out = []
    for (axis, line), ends in lines.items():
        cuts = sorted(set(round(v, 4) for v in ends))
        for a, b in zip(cuts, cuts[1:]):
            m = (a + b) / 2
            d = 0.05
            if axis == "x":
                lo, hi = (line - d, m), (line + d, m)
            else:
                lo, hi = (m, line - d), (m, line + d)
            s_lo, s_hi = _inside_any(solid, *lo), _inside_any(solid, *hi)
            p_lo, p_hi = _inside_any(porch, *lo), _inside_any(porch, *hi)
            if not (s_lo or s_hi):
                continue                      # porch edge or nothing: no wall
            outer = not (s_lo and s_hi) and not (p_lo or p_hi)
            if not (s_lo and s_hi) and (p_lo or p_hi):
                outer = True                  # wall between a room and the porch
            out.append({"axis": axis, "line": line, "s": a, "e": b, "outer": outer})
    # merge touching pieces of the same kind
    out.sort(key=lambda w: (w["axis"], w["line"], w["outer"], w["s"]))
    merged = []
    for w in out:
        m = merged[-1] if merged else None
        if m and m["axis"] == w["axis"] and abs(m["line"] - w["line"]) < 1e-6 and m["outer"] == w["outer"] \
                and abs(m["e"] - w["s"]) < 1e-6:
            m["e"] = w["e"]
        else:
            merged.append(dict(w))
    return merged


def _cut(s: float, e: float, holes: list[tuple[float, float]]) -> list[tuple[float, float]]:
    parts = [(s, e)]
    for a, b in holes:
        nxt = []
        for p, q in parts:
            if b <= p or a >= q:
                nxt.append((p, q))
                continue
            if a > p:
                nxt.append((p, a))
            if b < q:
                nxt.append((b, q))
        parts = nxt
    return [(p, q) for p, q in parts if q - p > 1e-3]


def draw_floor(sh: Sheet, fr: Frame, plan: dict, drawing: dict, level: int, site_corners: list | None = None,
               edges: list | None = None, north_deg: float = 0.0, dims: bool = True, labels: bool = True,
               grid_bubbles: bool = True, scale_bar: bool = True, title: bool = True) -> None:
    floor = next(f for f in plan["floors"] if f["level"] == level)
    rooms = floor["rooms"]
    doors = [d for d in drawing.get("doors", []) if d["level"] == level]
    windows = [w for w in drawing.get("windows", []) if w["level"] == level]

    # plot line and what is on each side
    if site_corners:
        ring = [fr.p(x, y) for x, y in site_corners]
        sh.add(Poly(ring, fill=None, stroke="#000000", width=THIN, dash=(4, 1, 0.5, 1)))
        if edges:
            n = len(site_corners)
            cx = sum(p[0] for p in site_corners) / n
            cy = sum(p[1] for p in site_corners) / n
            for i, e in enumerate(edges):
                (x1, y1), (x2, y2) = site_corners[i], site_corners[(i + 1) % n]
                mx, my = (x1 + x2) / 2, (y1 + y2) / 2
                dx, dy = mx - cx, my - cy
                ln = math.hypot(dx, dy) or 1
                tx, ty = fr.p(mx, my)
                ang = math.degrees(math.atan2(y2 - y1, x2 - x1))
                if ang > 90 or ang <= -90:
                    ang += 180
                off = 2.5
                name = TAG_NAME.get(e.get("tag", "open"), str(e.get("tag", "")).upper())
                if e.get("tag") == "road" and e.get("road_width_ft"):
                    name += f" ({e['road_width_ft']:g} ft wide)"
                sh.add(Text(tx + dx / ln * off, ty + dy / ln * off - 0.8, name, size=1.8, rotate=ang,
                            color="#555555"))

    # holes in the floor (airwell / open to sky)
    fp = unary_union([box(*_rect(r)) for r in rooms]) if rooms else Polygon()
    for poly in getattr(fp, "geoms", [fp]):
        for hole in getattr(poly, "interiors", []):
            hb = Polygon(hole).bounds
            a, b = fr.p(hb[0], hb[1]), fr.p(hb[2], hb[3])
            sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], stroke="#000000", width=THIN, dash=(1.5, 1)),
                   Line(a[0], a[1], b[0], b[1], width=THIN), Line(a[0], b[1], b[0], a[1], width=THIN))
            if labels and hb[2] - hb[0] >= 4 and hb[3] - hb[1] >= 4:
                sh.add(Text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 1.5, "OPEN TO SKY", size=1.6))

    # porches: dashed outline (slab above)
    for r in rooms:
        if r["type"] == "porch":
            x0, y0, x1, y1 = _rect(r)
            a, b = fr.p(x0, y0), fr.p(x1, y1)
            sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], stroke="#000000", width=THIN, dash=(2, 1)))

    # stair
    for r in rooms:
        if r["type"] == "stair":
            _draw_stair(sh, fr, r, plan.get("stair") or {}, doors)

    # walls with the openings cut out
    openings: dict[tuple[str, float], list[tuple[float, float]]] = {}
    for o in doors + windows:
        if not o.get("points"):
            continue
        openings.setdefault((o["axis"], round(o["line"], 4)), []).append((o["at_ft"], o["at_ft"] + o["width_ft"]))
    for w in wall_pieces(floor):
        t = OUTER_T if w["outer"] else INNER_T
        holes = openings.get((w["axis"], round(w["line"], 4)), [])
        s, e = w["s"] - t / 2, w["e"] + t / 2
        for a, b in _cut(s, e, holes):
            if w["axis"] == "x":
                p0, p1 = fr.p(w["line"] - t / 2, a), fr.p(w["line"] + t / 2, b)
            else:
                p0, p1 = fr.p(a, w["line"] - t / 2), fr.p(b, w["line"] + t / 2)
            sh.add(Rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1], fill=WALL_FILL, stroke=None))
    outer_lines = {(w["axis"], round(w["line"], 4)): w["outer"] for w in wall_pieces(floor)}

    # windows
    for wd in windows:
        t = OUTER_T if outer_lines.get((wd["axis"], round(wd["line"], 4)), True) else INNER_T
        a, b, line = wd["at_ft"], wd["at_ft"] + wd["width_ft"], wd["line"]
        dash = (0.8, 0.6) if wd["kind"] in ("high", "vent") else None
        if wd["axis"] == "x":
            p0, p1 = fr.p(line - t / 2, a), fr.p(line + t / 2, b)
            sh.add(Rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1], fill="#ffffff", stroke="#000000", width=THIN, dash=dash))
            for k in (-1, 1):
                x = fr.x(line + k * t / 6)
                sh.add(Line(x, p0[1], x, p1[1], width=THIN, dash=dash))
            lx, ly, rot = fr.x(line) + (2.2 if wd["side"] == "right" else -2.2), (p0[1] + p1[1]) / 2, 90
        else:
            p0, p1 = fr.p(a, line - t / 2), fr.p(b, line + t / 2)
            sh.add(Rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1], fill="#ffffff", stroke="#000000", width=THIN, dash=dash))
            for k in (-1, 1):
                y = fr.y(line + k * t / 6)
                sh.add(Line(p0[0], y, p1[0], y, width=THIN, dash=dash))
            lx, ly, rot = (p0[0] + p1[0]) / 2, fr.y(line) + (1.6 if wd["side"] == "top" else -2.8), 0
        if labels and wd["kind"] in ("high", "vent"):
            sh.add(Text(lx, ly, "HW" if wd["kind"] == "high" else "V", size=1.4, rotate=rot, color="#333333"))

    # doors
    for d in doors:
        if not d.get("points"):
            continue
        a, w, line = d["at_ft"], d["width_ft"], d["line"]
        if d["kind"] == "arch":
            t = INNER_T
            for k in (-1, 1):
                if d["axis"] == "x":
                    x = fr.x(line + k * t / 2)
                    sh.add(Line(x, fr.y(a), x, fr.y(a + w), width=THIN, dash=(1, 0.7)))
                else:
                    y = fr.y(line + k * t / 2)
                    sh.add(Line(fr.x(a), y, fr.x(a + w), y, width=THIN, dash=(1, 0.7)))
            continue
        if "hinge" not in d:
            continue
        hinge_at = a if d["hinge"] == 0 else a + w
        other = 1 if d["hinge"] == 0 else -1
        s = d["swing_dir"]
        if d["axis"] == "x":
            hx, hy = line, hinge_at
            leaf = (s, 0.0)
            jamb = (0.0, other)
        else:
            hx, hy = hinge_at, line
            leaf = (0.0, s)
            jamb = (other, 0.0)
        p = fr.p(hx, hy)
        tip = fr.p(hx + leaf[0] * w, hy + leaf[1] * w)
        sh.add(Line(p[0], p[1], tip[0], tip[1], width=MED if d["kind"] == "main" else THIN + 0.05))
        a1 = math.degrees(math.atan2(leaf[1], leaf[0]))
        a2 = math.degrees(math.atan2(jamb[1], jamb[0]))
        ext = ((a2 - a1 + 540) % 360) - 180
        sh.add(Arc(p[0], p[1], fr.len(w), a1, ext, width=THIN, dash=(0.6, 0.5)))
        if d["kind"] == "main" and labels:
            mx, my = fr.p((d["points"][0][0] + d["points"][1][0]) / 2, (d["points"][0][1] + d["points"][1][1]) / 2)
            off = -1 if s > 0 else 1
            if d["axis"] == "x":
                sh.add(Text(mx + off * 4.5, my - 0.8, "ENTRY", size=1.6, rotate=90, bold=True))
            else:
                sh.add(Text(mx, my + off * 3.5 - 0.8, "ENTRY", size=1.6, bold=True))

    # columns (locked)
    for c in drawing.get("columns", []):
        bw, bh = c.get("b_in", 9) / 12, c.get("h_in", 12) / 12
        cx, cy = c["x_ft"], c["y_ft"]
        if not any(r["x_ft"] - 0.3 <= cx <= r["x_ft"] + r["width_ft"] + 0.3 and r["y_ft"] - 0.3 <= cy <= r["y_ft"] + r["length_ft"] + 0.3
                   for r in rooms):
            continue
        p0, p1 = fr.p(cx - bw / 2, cy - bh / 2), fr.p(cx + bw / 2, cy + bh / 2)
        sh.add(Rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1], fill="#000000", stroke=None))

    # ramp (ground floor)
    ramp = drawing.get("ramp")
    if ramp and ramp.get("fits") and level == min(f["level"] for f in plan["floors"]):
        for key in ("landing", "run"):
            x0, y0, x1, y1 = ramp[key]
            a, b = fr.p(x0, y0), fr.p(x1, y1)
            sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], stroke="#000000", width=THIN))
        x0, y0, x1, y1 = ramp["run"]
        ux, uy = ramp["up"]
        cxm, cym = (x0 + x1) / 2, (y0 + y1) / 2
        half = (abs(x1 - x0) if ux else abs(y1 - y0)) / 2 - 1
        p_from = fr.p(cxm - ux * half, cym - uy * half)
        p_to = fr.p(cxm + ux * half, cym + uy * half)
        sh.add(Line(p_from[0], p_from[1], p_to[0], p_to[1], width=THIN))
        _arrow_head(sh, p_from, p_to)
        if labels:
            rot = 0 if ux else 90
            sh.add(Text(fr.x(cxm) + (0 if ux else -1.6), fr.y(cym) + (1.0 if ux else 0), f"RAMP {ramp['slope']} UP",
                        size=1.6, rotate=rot))

    # room names and sizes
    if labels:
        for r in rooms:
            if r["type"] == "other" and r["id"].split("-")[-1].startswith("cup"):
                continue
            x0, y0, x1, y1 = _rect(r)
            cx, cy = fr.p((x0 + x1) / 2, (y0 + y1) / 2)
            small = min(r["width_ft"], r["length_ft"]) < 7
            name = (r.get("name") or r["type"].replace("_", " ")).upper()
            if r["type"] == "stair":
                cy += fr.len(r["length_ft"]) / 2 - 3.5 if r["length_ft"] >= r["width_ft"] else 0
            size = f"{fmt_ft(r['width_ft'])} x {fmt_ft(r['length_ft'])}"
            vertical = small and r["length_ft"] > r["width_ft"] * 1.4
            rot = 90 if vertical else 0
            s1, s2 = (1.7, 1.4) if small else (2.3, 1.8)
            if r["type"] == "stair":
                continue
            if vertical:
                sh.add(Text(cx - 0.6, cy, name, size=s1, bold=True, rotate=90),
                       Text(cx + s2 + 0.4, cy, size, size=s2, rotate=90))
            else:
                sh.add(Text(cx, cy + 0.6, name, size=s1, bold=True), Text(cx, cy - s2 - 0.6, size, size=s2))

    rooms_x = sorted({v for r in rooms for v in (r["x_ft"], r["x_ft"] + r["width_ft"])})
    rooms_y = sorted({v for r in rooms for v in (r["y_ft"], r["y_ft"] + r["length_ft"])})
    if site_corners:
        px0, py0 = min(p[0] for p in site_corners), min(p[1] for p in site_corners)
        px1, py1 = max(p[0] for p in site_corners), max(p[1] for p in site_corners)
    else:
        px0, py0, px1, py1 = rooms_x[0], rooms_y[0], rooms_x[-1], rooms_y[-1]

    # grid bubbles (top and right)
    grid = drawing.get("grid") or plan.get("grid")
    if grid and grid_bubbles:
        from app.structure.grid import letters
        top = fr.y(py1) + 6
        right = fr.x(px1) + 6
        for i, x in enumerate(grid.get("x_ft", [])):
            sh.add(Line(fr.x(x), fr.y(rooms_y[0]) - 1, fr.x(x), top - 2.5, width=0.09, dash=(3, 1, 0.5, 1), color="#777777"),
                   Circle(fr.x(x), top, 2.5, fill="#ffffff", width=THIN), Text(fr.x(x), top - 0.8, str(i + 1), size=2))
        for i, y in enumerate(grid.get("y_ft", [])):
            sh.add(Line(fr.x(rooms_x[0]) - 1, fr.y(y), right - 2.5, fr.y(y), width=0.09, dash=(3, 1, 0.5, 1), color="#777777"),
                   Circle(right, fr.y(y), 2.5, fill="#ffffff", width=THIN), Text(right, fr.y(y) - 0.8, letters(i), size=2))

    if dims and rooms:
        bx0, bx1, by0, by1 = rooms_x[0], rooms_x[-1], rooms_y[0], rooms_y[-1]
        base_y = fr.y(min(py0, by0)) - 9
        dim_row(sh, fr, "x", rooms_x, base_y)
        dim_row(sh, fr, "x", [bx0, bx1], base_y - DIM_GAP)
        dim_row(sh, fr, "x", sorted({px0, bx0, bx1, px1}), base_y - 2 * DIM_GAP)
        base_x = fr.x(min(px0, bx0)) - 9
        dim_row(sh, fr, "y", rooms_y, base_x)
        dim_row(sh, fr, "y", [by0, by1], base_x - DIM_GAP)
        dim_row(sh, fr, "y", sorted({py0, by0, by1, py1}), base_x - 2 * DIM_GAP)

    if title:
        sh.add(Text(fr.x(px0) - 3 * DIM_GAP - 9, fr.y(min(py0, rooms_y[0] if rooms else py0)) - 3 * DIM_GAP - 13,
                    f"{floor_title(level)} PLAN", size=3.2, anchor="start", bold=True))
        sh.add(Text(fr.x(px0) - 3 * DIM_GAP - 9, fr.y(min(py0, rooms_y[0] if rooms else py0)) - 3 * DIM_GAP - 18,
                    f"SCALE 1:{fr.scale:g}", size=2.2, anchor="start"))
    if scale_bar:
        draw_scale_bar(sh, fr.x(px1) - fr.len(10), fr.y(min(py0, rooms_y[0] if rooms else py0)) - 3 * DIM_GAP - 15, fr.scale)
        draw_north(sh, fr.x(px1) + 14, fr.y(py1) + 2, north_deg)


def dim_row(sh: Sheet, fr: Frame, axis: str, positions: list[float], at_mm: float) -> list[tuple[float, float, str]]:
    """One dimension string. axis "x": a horizontal string at y = at_mm; "y": vertical at x = at_mm."""
    segs = chain(positions)
    if not segs:
        return segs
    first, last = segs[0][0], segs[-1][1]
    if axis == "x":
        sh.add(Line(fr.x(first) - 1.5, at_mm, fr.x(last) + 1.5, at_mm, width=THIN))
    else:
        sh.add(Line(at_mm, fr.y(first) - 1.5, at_mm, fr.y(last) + 1.5, width=THIN))
    ticks = sorted({round(a, 4) for a, _, _ in segs} | {round(last, 4)})
    for t in ticks:
        if axis == "x":
            x = fr.x(t)
            sh.add(Line(x, at_mm - 1.2, x, at_mm + 2.0, width=0.09),
                   Line(x - 0.8, at_mm - 0.8, x + 0.8, at_mm + 0.8, width=MED))
        else:
            y = fr.y(t)
            sh.add(Line(at_mm - 2.0, y, at_mm + 1.2, y, width=0.09),
                   Line(at_mm - 0.8, y - 0.8, at_mm + 0.8, y + 0.8, width=MED))
    for i, (a, b, label) in enumerate(segs):
        span = fr.len(b - a)
        size = 1.8 if span >= len(label) * 1.25 else 1.4
        lift = 0.8 if span >= len(label) * 1.0 or i % 2 == 0 else -2.6
        if axis == "x":
            sh.add(Text((fr.x(a) + fr.x(b)) / 2, at_mm + lift, label, size=size))
        else:
            sh.add(Text(at_mm - lift, (fr.y(a) + fr.y(b)) / 2, label, size=size, rotate=90))
    return segs


def draw_scale_bar(sh: Sheet, x: float, y: float, scale: float) -> None:
    """A bar exactly 10 ft long at this scale (30.48 mm at 1:100), marked every foot to 5."""
    mm_ft = 304.8 / scale
    sh.add(Line(x, y, x + 10 * mm_ft, y, width=0.35))
    for i in range(0, 5):
        if i % 2 == 0:
            sh.add(Rect(x + i * mm_ft, y, mm_ft, 1.2, fill="#000000", stroke=None))
    sh.add(Rect(x, y, 10 * mm_ft, 1.2, fill=None, stroke="#000000", width=THIN))
    for i in (0, 1, 2, 3, 4, 5, 10):
        sh.add(Line(x + i * mm_ft, y - 0.8, x + i * mm_ft, y + 1.2, width=THIN))
    for i in (0, 5, 10):
        sh.add(Text(x + i * mm_ft, y - 3.0, str(i), size=1.8))
    sh.add(Text(x + 10 * mm_ft + 2, y - 3.0, "ft", size=1.8, anchor="start"))


def draw_north(sh: Sheet, cx: float, cy: float, north_deg: float) -> None:
    """North arrow. north_deg: where north points, clockwise from up (Phase 3)."""
    sh.add(Circle(cx, cy, 6, fill=None, width=THIN))
    a = math.radians(90 - north_deg)
    tip = (cx + 5.5 * math.cos(a), cy + 5.5 * math.sin(a))
    left = (cx + 2.2 * math.cos(a + 2.5), cy + 2.2 * math.sin(a + 2.5))
    right = (cx + 2.2 * math.cos(a - 2.5), cy + 2.2 * math.sin(a - 2.5))
    tail = (cx - 4.5 * math.cos(a), cy - 4.5 * math.sin(a))
    sh.add(Poly([tip, left, tail, right], fill="#000000", stroke="#000000", width=THIN))
    sh.add(Text(cx + 8.5 * math.cos(a), cy + 8.5 * math.sin(a) - 1, "N", size=2.6, bold=True))


def _arrow_head(sh: Sheet, p_from, p_to) -> None:
    ang = math.atan2(p_to[1] - p_from[1], p_to[0] - p_from[0])
    a1 = (p_to[0] - 1.6 * math.cos(ang - 0.4), p_to[1] - 1.6 * math.sin(ang - 0.4))
    a2 = (p_to[0] - 1.6 * math.cos(ang + 0.4), p_to[1] - 1.6 * math.sin(ang + 0.4))
    sh.add(Poly([p_to, a1, a2], fill="#000000", stroke=None))


def _draw_stair(sh: Sheet, fr: Frame, r: dict, stair: dict, doors: list[dict]) -> None:
    """A dog-leg stair: two flights side by side along the long side, landing at the far end."""
    x0, y0, x1, y1 = _rect(r)
    long_y = (y1 - y0) >= (x1 - x0)
    tread = (stair.get("tread_in") or 10) / 12
    short = (x1 - x0) if long_y else (y1 - y0)
    land = min(short / 2, 4.5)
    # start at the end nearer the door into the stair
    d = next((d for d in doors if d.get("to") == r["id"] or d.get("from") == r["id"]), None)
    near_start = True
    if d and d.get("points"):
        mx = (d["points"][0][0] + d["points"][1][0]) / 2
        my = (d["points"][0][1] + d["points"][1][1]) / 2
        near_start = (my - y0 < y1 - my) if long_y else (mx - x0 < x1 - mx)
    if long_y:
        L0, L1 = (y0, y1 - land) if near_start else (y0 + land, y1)
        mid = (x0 + x1) / 2
        sh.add(Line(fr.x(mid), fr.y(L0), fr.x(mid), fr.y(L1), width=MED))
        sh.add(Line(fr.x(x0), fr.y(L1 if near_start else L0), fr.x(x1), fr.y(L1 if near_start else L0), width=THIN))
        v = L0
        while v <= L1 + 1e-6:
            sh.add(Line(fr.x(x0), fr.y(v), fr.x(x1), fr.y(v), width=0.09))
            v += tread
        ax = (x0 + mid) / 2
        a, b = (fr.p(ax, L0 + 0.5), fr.p(ax, L1 - 0.3)) if near_start else (fr.p(ax, L1 - 0.5), fr.p(ax, L0 + 0.3))
        sh.add(Line(a[0], a[1], b[0], b[1], width=THIN))
        _arrow_head(sh, a, b)
        sh.add(Text(a[0] + 2.4, a[1] + 0.2, "UP", size=1.5, bold=True, anchor="start"))
    else:
        L0, L1 = (x0, x1 - land) if near_start else (x0 + land, x1)
        mid = (y0 + y1) / 2
        sh.add(Line(fr.x(L0), fr.y(mid), fr.x(L1), fr.y(mid), width=MED))
        sh.add(Line(fr.x(L1 if near_start else L0), fr.y(y0), fr.x(L1 if near_start else L0), fr.y(y1), width=THIN))
        v = L0
        while v <= L1 + 1e-6:
            sh.add(Line(fr.x(v), fr.y(y0), fr.x(v), fr.y(y1), width=0.09))
            v += tread
        ay = (y0 + mid) / 2
        a, b = (fr.p(L0 + 0.5, ay), fr.p(L1 - 0.3, ay)) if near_start else (fr.p(L1 - 0.5, ay), fr.p(L0 + 0.3, ay))
        sh.add(Line(a[0], a[1], b[0], b[1], width=THIN))
        _arrow_head(sh, a, b)
        sh.add(Text(a[0], a[1] + 1.2, "UP", size=1.5, bold=True))
    if long_y:
        ly = (y1 - land / 2) if near_start else (y0 + land / 2)
        cx, cy = fr.p((x0 + x1) / 2, ly)
    else:
        lx = (x1 - land / 2) if near_start else (x0 + land / 2)
        cx, cy = fr.p(lx, (y0 + y1) / 2)
    sh.add(Text(cx, cy - 0.8, "STAIR", size=1.6, bold=True, rotate=0 if long_y else 90))


# --------------------------------------------------------------------------- stand-alone SVG
MARGIN_LEFT, MARGIN_BOTTOM, MARGIN_TOP, MARGIN_RIGHT = 46.0, 56.0, 16.0, 26.0


def plan_extent(plan: dict, site_corners: list | None) -> tuple[float, float, float, float]:
    xs = [v for f in plan["floors"] for r in f["rooms"] for v in (r["x_ft"], r["x_ft"] + r["width_ft"])]
    ys = [v for f in plan["floors"] for r in f["rooms"] for v in (r["y_ft"], r["y_ft"] + r["length_ft"])]
    if site_corners:
        xs += [p[0] for p in site_corners]
        ys += [p[1] for p in site_corners]
    return min(xs), min(ys), max(xs), max(ys)


def floor_svg(plan: dict, drawing: dict, level: int, site: dict | None = None, scale: float = 100) -> str:
    corners, edges, north = _site_bits(site)
    x0, y0, x1, y1 = plan_extent(plan, corners)
    k = 304.8 / scale
    w = MARGIN_LEFT + (x1 - x0) * k + MARGIN_RIGHT
    h = MARGIN_BOTTOM + (y1 - y0) * k + MARGIN_TOP
    sh = Sheet(w, h)
    fr = Frame(x0, y0, MARGIN_LEFT, MARGIN_BOTTOM, scale)
    draw_floor(sh, fr, plan, drawing, level, corners, edges, north)
    return to_svg(sh)


def _site_bits(site: dict | None):
    if not site:
        return None, None, 0.0
    from app.site.models import Site
    s = Site.model_validate(site)
    return [tuple(p) for p in s.shape.corners], [e.model_dump(mode="json") for e in s.edges], s.north_deg


def _style(stroke, width, dash, fill="none") -> str:
    out = f'fill="{fill or "none"}"'
    if stroke:
        out += f' stroke="{stroke}" stroke-width="{width:.3f}"'
        if dash:
            out += f' stroke-dasharray="{" ".join(f"{d:g}" for d in dash)}"'
    return out


def to_svg(sh: Sheet) -> str:
    H = sh.height

    def Y(y):
        return H - y

    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{sh.width:.2f}mm" height="{sh.height:.2f}mm" '
             f'viewBox="0 0 {sh.width:.3f} {sh.height:.3f}" font-family="Helvetica, Arial, sans-serif">',
             f'<rect x="0" y="0" width="{sh.width:.3f}" height="{sh.height:.3f}" fill="#ffffff"/>']
    for s in sh.shapes:
        if isinstance(s, Line):
            parts.append(f'<line x1="{s.x1:.3f}" y1="{Y(s.y1):.3f}" x2="{s.x2:.3f}" y2="{Y(s.y2):.3f}" '
                         f'{_style(s.color, s.width, s.dash)}/>')
        elif isinstance(s, Rect):
            parts.append(f'<rect x="{s.x:.3f}" y="{Y(s.y + s.h):.3f}" width="{s.w:.3f}" height="{s.h:.3f}" '
                         f'{_style(s.stroke, s.width, s.dash, s.fill)}/>')
        elif isinstance(s, Poly):
            p = " ".join(f"{x:.3f},{Y(y):.3f}" for x, y in s.points)
            tag = "polygon" if s.closed else "polyline"
            parts.append(f'<{tag} points="{p}" {_style(s.stroke, s.width, s.dash, s.fill)}/>')
        elif isinstance(s, Circle):
            parts.append(f'<circle cx="{s.cx:.3f}" cy="{Y(s.cy):.3f}" r="{s.r:.3f}" {_style(s.stroke, s.width, None, s.fill)}/>')
        elif isinstance(s, Arc):
            a1 = math.radians(s.start)
            a2 = math.radians(s.start + s.extent)
            x1, y1 = s.cx + s.r * math.cos(a1), s.cy + s.r * math.sin(a1)
            x2, y2 = s.cx + s.r * math.cos(a2), s.cy + s.r * math.sin(a2)
            sweep = 0 if s.extent > 0 else 1          # y is flipped in SVG
            large = 1 if abs(s.extent) > 180 else 0
            parts.append(f'<path d="M {x1:.3f} {Y(y1):.3f} A {s.r:.3f} {s.r:.3f} 0 {large} {sweep} {x2:.3f} {Y(y2):.3f}" '
                         f'{_style(s.color, s.width, s.dash)}/>')
        elif isinstance(s, Text):
            anchor = {"start": "start", "middle": "middle", "end": "end"}[s.anchor]
            fs = s.size / 0.72
            rot = f' transform="rotate({-s.rotate:g} {s.x:.3f} {Y(s.y):.3f})"' if s.rotate else ""
            weight = ' font-weight="bold"' if s.bold else ""
            parts.append(f'<text x="{s.x:.3f}" y="{Y(s.y):.3f}" font-size="{fs:.3f}" text-anchor="{anchor}" '
                         f'fill="{s.color}"{weight}{rot}>{escape(s.text)}</text>')
    parts.append("</svg>")
    return "\n".join(parts)


__all__ = ["draw_floor", "floor_svg", "to_svg", "wall_pieces", "dim_row", "draw_scale_bar", "plan_extent",
           "floor_title", "fmt_in", "inches"]
