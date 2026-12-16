"""The downloadable PDF set (Phase 9, step 3). Pure Python: ReportLab (installs on Windows
without a compiler) and the built-in Helvetica font, so nothing else is needed.

Sheets, all A3 (420 x 297 mm), each with the same title block:
    A-000          cover: project, plot, totals, rules result, sheet list, site plan at 1:200
    A-101, A-102.. one floor plan per sheet at 1:100 (portrait or landscape, whichever fits;
                   a plot too big for A3 at 1:100 drops to 1:200 and the title block says so)
    A-201          door and window schedule
    S-101          column layout at 1:100 (the locked grid, columns with their sizes)
    S-102..        structure schedules, foundation, flags, assumptions and the engineer notice
    R-101..        the rules check report (every rule checked, failed first, clause and page)

Scale: shapes are placed in mm (sheet.py) and written with 1 mm = 72 / 25.4 pt, with no
scaling transform, so a 10 ft line at 1:100 is exactly 30.48 mm on the paper. The test
measures it in the finished PDF.
"""
from __future__ import annotations

import io
import math
from datetime import datetime, timezone

from reportlab.lib.pagesizes import A3, landscape, portrait
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas as rl_canvas

from app.export.plan_svg import (MARGIN_BOTTOM, MARGIN_LEFT, MARGIN_RIGHT, MARGIN_TOP, draw_floor, draw_north,
                                 draw_scale_bar, floor_title, plan_extent)
from app.export.sheet import (Arc, Circle, Frame, Line, Poly, Rect, Sheet, Text, fmt_ft)

PT = 72 / 25.4                  # points per mm
BORDER = 10.0                   # mm
TITLE_H = 30.0                  # mm, title block strip at the bottom
FONT, BOLD = "Helvetica", "Helvetica-Bold"
NOTICE = ("PRELIMINARY - NOT FOR CONSTRUCTION. Made by software from the plan, the Karachi rule pack and "
          "first structural estimates. A licensed architect and a structural engineer must check and sign "
          "before it is used for approval or building.")


def mm(v: float) -> float:
    return v * PT


def _hex(c: str):
    from reportlab.lib.colors import HexColor
    return HexColor(c)


def font_pt(size_mm: float) -> float:
    """Text height in the shapes is the capital height in mm; Helvetica caps are 0.72 em."""
    return size_mm / 0.72 * PT


# --------------------------------------------------------------------------- shapes -> PDF
def render(c: rl_canvas.Canvas, sh: Sheet) -> None:
    for s in sh.shapes:
        if isinstance(s, Line):
            c.setStrokeColor(_hex(s.color))
            c.setLineWidth(mm(s.width))
            c.setDash([mm(d) for d in s.dash] if s.dash else [])
            c.line(mm(s.x1), mm(s.y1), mm(s.x2), mm(s.y2))
        elif isinstance(s, Rect):
            _fill_stroke(c, s.fill, s.stroke, s.width, s.dash)
            c.rect(mm(s.x), mm(s.y), mm(s.w), mm(s.h), stroke=1 if s.stroke else 0, fill=1 if s.fill else 0)
        elif isinstance(s, Poly):
            _fill_stroke(c, s.fill, s.stroke, s.width, s.dash)
            p = c.beginPath()
            p.moveTo(mm(s.points[0][0]), mm(s.points[0][1]))
            for x, y in s.points[1:]:
                p.lineTo(mm(x), mm(y))
            if s.closed:
                p.close()
            c.drawPath(p, stroke=1 if s.stroke else 0, fill=1 if s.fill else 0)
        elif isinstance(s, Circle):
            _fill_stroke(c, s.fill, s.stroke, s.width, None)
            c.circle(mm(s.cx), mm(s.cy), mm(s.r), stroke=1 if s.stroke else 0, fill=1 if s.fill else 0)
        elif isinstance(s, Arc):
            c.setStrokeColor(_hex(s.color))
            c.setLineWidth(mm(s.width))
            c.setDash([mm(d) for d in s.dash] if s.dash else [])
            c.arc(mm(s.cx - s.r), mm(s.cy - s.r), mm(s.cx + s.r), mm(s.cy + s.r), s.start, s.extent)
        elif isinstance(s, Text):
            _text(c, s.x, s.y, s.text, s.size, s.anchor, s.rotate, s.bold, s.color)
    c.setDash([])


def _fill_stroke(c, fill, stroke, width, dash):
    if fill:
        c.setFillColor(_hex(fill))
    if stroke:
        c.setStrokeColor(_hex(stroke))
        c.setLineWidth(mm(width))
        c.setDash([mm(d) for d in dash] if dash else [])


def _text(c, x, y, text, size, anchor="start", rotate=0.0, bold=False, color="#000000"):
    c.setFillColor(_hex(color))
    f = BOLD if bold else FONT
    fs = font_pt(size)
    c.setFont(f, fs)
    if rotate:
        c.saveState()
        c.translate(mm(x), mm(y))
        c.rotate(rotate)
        _draw_anchor(c, 0, 0, text, anchor)
        c.restoreState()
    else:
        _draw_anchor(c, mm(x), mm(y), text, anchor)


def _draw_anchor(c, x, y, text, anchor):
    if anchor == "middle":
        c.drawCentredString(x, y, text)
    elif anchor == "end":
        c.drawRightString(x, y, text)
    else:
        c.drawString(x, y, text)


def text_w(text: str, size_mm: float, bold=False) -> float:
    return stringWidth(text, BOLD if bold else FONT, font_pt(size_mm)) / PT


# --------------------------------------------------------------------------- page furniture
class SetInfo:
    def __init__(self, project: str, date: str, pack: str, rev: str):
        self.project, self.date, self.pack, self.rev = project, date, pack, rev


def frame_and_title(sh: Sheet, info: SetInfo, number: str, title: str, scale: str, page: int, pages: int) -> None:
    W, H = sh.width, sh.height
    sh.add(Rect(BORDER, BORDER, W - 2 * BORDER, H - 2 * BORDER, stroke="#000000", width=0.5))
    y0 = BORDER
    sh.add(Line(BORDER, y0 + TITLE_H, W - BORDER, y0 + TITLE_H, width=0.35))
    # cells: notice | project | sheet title | scale/date | sheet no
    xs = [BORDER, BORDER + (W - 2 * BORDER) * 0.30, BORDER + (W - 2 * BORDER) * 0.52,
          BORDER + (W - 2 * BORDER) * 0.76, BORDER + (W - 2 * BORDER) * 0.88, W - BORDER]
    for x in xs[1:-1]:
        sh.add(Line(x, y0, x, y0 + TITLE_H, width=0.25))
    top = y0 + TITLE_H

    def label(x, y, t):
        sh.add(Text(x + 2, y, t, size=1.5, anchor="start", color="#555555"))

    # notice
    nx = xs[0] + 2
    lines = simpleSplit(NOTICE, BOLD, font_pt(1.7), mm(xs[1] - xs[0] - 4))
    for i, ln in enumerate(lines[:6]):
        sh.add(Text(nx, top - 5 - i * 3.1, ln, size=1.7, anchor="start", bold=True))
    sh.add(Text(nx, y0 + 3, f"Rules: {info.pack}", size=1.5, anchor="start", color="#333333"))
    # project
    label(xs[1], top - 4, "PROJECT")
    for i, ln in enumerate(simpleSplit(info.project, BOLD, font_pt(3.0), mm(xs[2] - xs[1] - 4))[:2]):
        sh.add(Text(xs[1] + 2, top - 10 - i * 4.6, ln, size=3.0, anchor="start", bold=True))
    sh.add(Text(xs[1] + 2, y0 + 7, "Drawn by: Naqsha (software)", size=1.7, anchor="start"))
    sh.add(Text(xs[1] + 2, y0 + 3, "Checked by: ____________________", size=1.7, anchor="start"))
    # sheet title
    label(xs[2], top - 4, "SHEET")
    for i, ln in enumerate(simpleSplit(title, BOLD, font_pt(3.2), mm(xs[3] - xs[2] - 4))[:3]):
        sh.add(Text(xs[2] + 2, top - 10.5 - i * 4.8, ln, size=3.2, anchor="start", bold=True))
    # scale, date, rev
    label(xs[3], top - 4, "SCALE")
    sh.add(Text(xs[3] + 2, top - 9.5, scale, size=2.6, anchor="start", bold=True))
    label(xs[3], top - 14, "DATE")
    sh.add(Text(xs[3] + 2, top - 19, info.date, size=2.2, anchor="start"))
    label(xs[3], top - 23, "PLAN")
    sh.add(Text(xs[3] + 2, y0 + 2.2, info.rev, size=1.8, anchor="start"))
    # number
    label(xs[4], top - 4, "SHEET NO.")
    sh.add(Text((xs[4] + xs[5]) / 2, top - 15, number, size=5.0, bold=True))
    sh.add(Text((xs[4] + xs[5]) / 2, y0 + 3.5, f"{page} of {pages}", size=2.0))


def drawing_area(sh: Sheet) -> tuple[float, float, float, float]:
    return BORDER + 4, BORDER + TITLE_H + 4, sh.width - BORDER - 4, sh.height - BORDER - 4


# --------------------------------------------------------------------------- tables
class Table:
    """A simple table: wraps text in each cell, splits over pages."""

    def __init__(self, headers: list[str], widths: list[float], rows: list[list[str]], size: float = 1.9,
                 bold_first: bool = False, shade: list[bool] | None = None):
        self.headers, self.widths, self.rows, self.size = headers, widths, rows, size
        self.bold_first = bold_first
        self.shade = shade or [False] * len(rows)
        self.lh = size * 1.55

    def _cell_lines(self, text: str, w: float, bold=False) -> list[str]:
        return simpleSplit(str(text), BOLD if bold else FONT, font_pt(self.size), mm(w - 2.4)) or [""]

    def row_h(self, row: list[str]) -> float:
        n = max(len(self._cell_lines(t, w, self.bold_first and i == 0)) for i, (t, w) in enumerate(zip(row, self.widths)))
        return n * self.lh + 1.6

    def split(self, first_h: float, next_h: float) -> list[list[int]]:
        """Row indexes per page: the first page has first_h mm free, later pages next_h."""
        pages, cur, free = [], [], first_h - self.row_h(self.headers)
        for i, r in enumerate(self.rows):
            h = self.row_h(r)
            if h > free and cur:
                pages.append(cur)
                cur, free = [], next_h - self.row_h(self.headers)
            cur.append(i)
            free -= h
        pages.append(cur)
        return pages

    def draw(self, sh: Sheet, x: float, top: float, idx: list[int]) -> float:
        y = top
        y = self._row(sh, x, y, self.headers, header=True)
        for i in idx:
            y = self._row(sh, x, y, self.rows[i], shade=self.shade[i])
        return y

    def _row(self, sh, x, top, row, header=False, shade=False) -> float:
        h = self.row_h(row)
        w = sum(self.widths)
        if header:
            sh.add(Rect(x, top - h, w, h, fill="#e6e6e6", stroke="#000000", width=0.15))
        elif shade:
            sh.add(Rect(x, top - h, w, h, fill="#fde8e8", stroke="#000000", width=0.12))
        else:
            sh.add(Rect(x, top - h, w, h, fill=None, stroke="#000000", width=0.12))
        cx = x
        for i, (t, cw) in enumerate(zip(row, self.widths)):
            bold = header or (self.bold_first and i == 0)
            for k, ln in enumerate(self._cell_lines(t, cw, bold)):
                sh.add(Text(cx + 1.2, top - 0.8 - self.size - k * self.lh, ln, size=self.size, anchor="start", bold=bold))
            if i:
                sh.add(Line(cx, top, cx, top - h, width=0.12))
            cx += cw
        return top - h


def paragraph(sh: Sheet, x: float, top: float, width: float, text: str, size: float = 2.0, bold=False) -> float:
    lh = size * 1.6
    for ln in simpleSplit(text, BOLD if bold else FONT, font_pt(size), mm(width)):
        sh.add(Text(x, top - size, ln, size=size, anchor="start", bold=bold))
        top -= lh
    return top - 1.0


# --------------------------------------------------------------------------- floor sheets
def fit_floor(plan: dict, corners) -> tuple[tuple[float, float], float, tuple]:
    """(page size in mm, scale, extent). 1:100 if it fits on A3 either way, else 1:200."""
    x0, y0, x1, y1 = plan_extent(plan, corners)
    for scale in (100, 200):
        k = 304.8 / scale
        need_w = MARGIN_LEFT + (x1 - x0) * k + MARGIN_RIGHT
        need_h = MARGIN_BOTTOM + (y1 - y0) * k + MARGIN_TOP
        for size in (landscape(A3), portrait(A3)):
            W, H = size[0] / PT, size[1] / PT
            aw, ah = W - 2 * BORDER - 8, H - 2 * BORDER - TITLE_H - 8
            if need_w <= aw and need_h <= ah:
                return (W, H), scale, (x0, y0, x1, y1)
    return (landscape(A3)[0] / PT, landscape(A3)[1] / PT), 200, (x0, y0, x1, y1)


def floor_sheet(plan, drawing, level, corners, edges, north) -> tuple[Sheet, int]:
    (W, H), scale, (x0, y0, x1, y1) = fit_floor(plan, corners)
    sh = Sheet(W, H)
    ax0, ay0, ax1, ay1 = drawing_area(sh)
    k = 304.8 / scale
    need_w = MARGIN_LEFT + (x1 - x0) * k + MARGIN_RIGHT
    need_h = MARGIN_BOTTOM + (y1 - y0) * k + MARGIN_TOP
    ox = ax0 + max(0.0, (ax1 - ax0 - need_w) / 2) + MARGIN_LEFT
    oy = ay0 + max(0.0, (ay1 - ay0 - need_h) / 2) + MARGIN_BOTTOM
    draw_floor(sh, Frame(x0, y0, ox, oy, scale), plan, drawing, level, corners, edges, north)
    return sh, scale


# --------------------------------------------------------------------------- the set
def build_set(*, project_name: str, plan: dict, drawing: dict, site: dict, report: dict,
              structure: dict | None, created: datetime | None = None) -> tuple[bytes, dict]:
    from app.site.models import Site
    s = Site.model_validate(site)
    corners = [tuple(p) for p in s.shape.corners]
    edges = [e.model_dump(mode="json") for e in s.edges]
    created = created or datetime.now(timezone.utc)
    info = SetInfo(project_name, created.strftime("%d %b %Y"), report.get("rule_pack", {}).get("label", ""),
                   drawing.get("plan_hash", "")[:12])
    sheets: list[tuple[Sheet, str, str, str]] = []          # (sheet, number, title, scale)

    levels = sorted(f["level"] for f in plan["floors"] if f["rooms"])
    floor_sheets = []
    for i, lv in enumerate(levels):
        sh, scale = floor_sheet(plan, drawing, lv, corners, edges, s.north_deg)
        floor_sheets.append((sh, f"A-{101 + i}", f"{floor_title(lv).title()} plan", f"1:{scale}"))

    sched = schedule_sheets(plan, drawing)
    struct = structure_sheets(plan, drawing, structure, corners) if structure else []
    rules = rules_sheets(report)
    cover_entries = [("A-000", "Cover, site plan and sheet list")] + [(n, t) for _, n, t, _ in floor_sheets] + \
                    [(n, t) for _, n, t, _ in sched] + [(n, t) for _, n, t, _ in struct] + [(n, t) for _, n, t, _ in rules]
    cover = cover_sheet(plan, drawing, s, corners, edges, report, structure, cover_entries, project_name)
    sheets = [cover] + floor_sheets + sched + struct + rules

    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, invariant=1, pageCompression=1)
    c.setTitle(f"{project_name} - drawing set")
    c.setAuthor("Naqsha")
    c.setSubject("Preliminary drawing set: plans, structure sheet, rules check report")
    c.setCreator("Naqsha Phase 9")
    for i, (sh, num, title, scale) in enumerate(sheets, 1):
        c.setPageSize((mm(sh.width), mm(sh.height)))
        frame_and_title(sh, info, num, title, scale, i, len(sheets))
        render(c, sh)
        c.showPage()
    c.save()
    meta = {"pages": len(sheets),
            "sheets": [{"number": n, "title": t, "scale": sc, "size": "A3 " + ("landscape" if sh.width > sh.height else "portrait")}
                       for sh, n, t, sc in sheets]}
    return buf.getvalue(), meta


# --------------------------------------------------------------------------- cover
def cover_sheet(plan, drawing, site, corners, edges, report, structure, entries, project_name):
    sh = Sheet(landscape(A3)[0] / PT, landscape(A3)[1] / PT)
    ax0, ay0, ax1, ay1 = drawing_area(sh)
    x = ax0 + 4
    top = ay1 - 4
    sh.add(Text(x, top - 8, project_name.upper(), size=7, anchor="start", bold=True))
    sh.add(Text(x, top - 16, "PRELIMINARY DRAWING SET  -  2D PLANS, STRUCTURE SHEET, RULES CHECK", size=3, anchor="start"))
    sm = report.get("summary", {})
    floors = [f for f in plan["floors"] if f["rooms"]]
    covered = sum(r["width_ft"] * r["length_ft"] for f in floors for r in f["rooms"])
    road = [e for e in edges if e.get("tag") == "road"]
    facts = [
        ("Plot", f"{fmt_ft(site.shape.width_ft)} x {fmt_ft(site.shape.depth_ft)}, "
                 f"{sm.get('plot_area_sqyd', site.shape.area_sqyd):,.0f} sq yd ({site.shape.area_sqft:,.0f} sq ft)"),
        ("Road", ", ".join(f"{e['road_width_ft']:g} ft" for e in road) or "-"),
        ("Floors", ", ".join(floor_title(f["level"]).title() for f in floors)),
        ("Covered area", f"{covered:,.0f} sq ft (rooms, all floors)"),
        ("Rules check", "PASSES every checked rule" if report.get("passed") else
         f"FAILS {report.get('counts', {}).get('rules_failed', 0)} rule(s): " + ", ".join(report.get("failed_rules", [])[:6])),
        ("Rule pack", report.get("rule_pack", {}).get("label", "")),
        ("Structure", (f"{len(structure.get('columns', []))} columns, foundation: "
                       f"{structure.get('foundation', {}).get('type', '-')}") if structure else "not worked out"),
    ]
    y = top - 26
    for k, v in facts:
        sh.add(Text(x, y, k.upper(), size=2.0, anchor="start", bold=True, color="#444444"))
        y = paragraph(sh, x + 38, y + 2.2, 120, v, size=2.2) - 1.2
    y -= 4
    sh.add(Text(x, y, "SHEETS", size=2.6, anchor="start", bold=True))
    t = Table(["No.", "Title"], [22, 110], [[n, tt] for n, tt in entries], size=2.0)
    y = t.draw(sh, x, y - 3, list(range(len(entries))))
    y -= 6
    sh.add(Text(x, y, "NOTES AND ASSUMPTIONS", size=2.6, anchor="start", bold=True))
    y -= 3
    for n in drawing.get("assumed", []) + drawing.get("notes", [])[:6]:
        y = paragraph(sh, x + 3, y, 128, "- " + n, size=1.9)
    # site plan at 1:200 on the right
    x0, y0, x1, y1 = plan_extent(plan, corners)
    k = 304.8 / 200
    w, h = (x1 - x0) * k, (y1 - y0) * k
    left = ax0 + 175
    ox = left + max(20.0, (ax1 - left - w) / 2)
    oy = ay0 + max(26.0, (ay1 - ay0 - h) / 2)
    fr = Frame(x0, y0, ox, oy, 200)
    sh.add(Poly([fr.p(*p) for p in corners], fill=None, stroke="#000000", width=0.3, dash=(4, 1, 0.5, 1)))
    ground = min(floors, key=lambda f: f["level"])
    for f in floors:
        for r in f["rooms"]:
            a, b = fr.p(r["x_ft"], r["y_ft"]), fr.p(r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"])
            if f is ground:
                sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], fill="#d9d9d9", stroke="#000000", width=0.18))
            else:
                sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], fill=None, stroke="#777777", width=0.1, dash=(1, 0.8)))
    from app.export.plan_svg import TAG_NAME
    n = len(corners)
    cxp = sum(p[0] for p in corners) / n
    cyp = sum(p[1] for p in corners) / n
    for i, e in enumerate(edges):
        (ex1, ey1), (ex2, ey2) = corners[i], corners[(i + 1) % n]
        mx, my = (ex1 + ex2) / 2, (ey1 + ey2) / 2
        dx, dy = mx - cxp, my - cyp
        ln = math.hypot(dx, dy) or 1
        tx, ty = fr.p(mx, my)
        ang = math.degrees(math.atan2(ey2 - ey1, ex2 - ex1))
        if ang > 90 or ang <= -90:
            ang += 180
        name = TAG_NAME.get(e.get("tag", "open"), "")
        if e.get("tag") == "road" and e.get("road_width_ft"):
            name += f" {e['road_width_ft']:g} FT"
        sh.add(Text(tx + dx / ln * 4, ty + dy / ln * 4 - 0.8, name, size=2.0, rotate=ang))
    sh.add(Text(ox, oy - 12, "SITE PLAN  1:200", size=3, anchor="start", bold=True))
    sh.add(Text(ox, oy - 17, "Grey: ground floor. Dashed: floors above. Dash-dot: plot line.", size=1.9, anchor="start"))
    draw_north(sh, ox + w + 14, oy + h - 6, site.north_deg)
    draw_scale_bar(sh, ox + w - 304.8 / 200 * 10, oy - 9, 200)
    return sh, "A-000", "Cover, site plan and sheet list", "1:200"


# --------------------------------------------------------------------------- schedules
def schedule_sheets(plan: dict, drawing: dict):
    names = {r["id"]: (r.get("name") or r["type"]) for f in plan["floors"] for r in f["rooms"]}
    names["outside"] = "Outside"
    drows = []
    for d in sorted(drawing.get("doors", []), key=lambda d: (d["level"], d["id"])):
        if d["kind"] == "open":
            continue
        kind = {"main": "Main door", "door": "Door", "arch": "Open arch"}.get(d["kind"], d["kind"])
        swing = names.get(d.get("swing_into"), "-") if d.get("swing_into") else "-"
        drows.append([d["id"], floor_title(d["level"]).title(), f"{names.get(d['from'], d['from'])} to {names.get(d['to'], d['to'])}",
                      kind, fmt_ft(d["width_ft"]), "7'-0\"", swing])
    wrows = []
    for w in sorted(drawing.get("windows", []), key=lambda w: (w["level"], w["room"], w["side"])):
        kind = {"window": "Window", "high": "High window", "vent": "Ventilator"}[w["kind"]]
        wrows.append([floor_title(w["level"]).title(), names.get(w["room"], w["room"]), w["side"], kind,
                      fmt_ft(w["width_ft"]), fmt_ft(w["sill_ft"]), fmt_ft(w["head_ft"]), f"{w['area_sqft']:g}", w.get("why", "")])
    out = []
    W, H = landscape(A3)[0] / PT, landscape(A3)[1] / PT
    dt = Table(["Door", "Floor", "Between", "Type", "Width", "Height", "Swings into"], [42, 26, 70, 24, 16, 16, 40], drows)
    wt = Table(["Floor", "Room", "Wall", "Type", "Width", "Sill", "Head", "Sq ft", "Why here"],
               [24, 40, 14, 24, 15, 15, 15, 13, 118], wrows)
    sh = Sheet(W, H)
    ax0, ay0, ax1, ay1 = drawing_area(sh)
    avail = ay1 - ay0 - 12
    dpages = dt.split(avail, avail)
    wpages = wt.split(avail, avail)
    # doors on the left half... both tables are wide; doors first, then windows, page by page
    pages = [("doors", p) for p in dpages] + [("windows", p) for p in wpages]
    for i, (what, idx) in enumerate(pages):
        sh = Sheet(W, H)
        ax0, ay0, ax1, ay1 = drawing_area(sh)
        title = "DOOR SCHEDULE" if what == "doors" else "WINDOW SCHEDULE"
        sh.add(Text(ax0 + 4, ay1 - 6, title, size=3.2, anchor="start", bold=True))
        (dt if what == "doors" else wt).draw(sh, ax0 + 4, ay1 - 10, idx)
        if what == "windows":
            sh.add(Text(ax0 + 4, ay0 + 2, "High windows and ventilators: sill 6'-0\" so nobody can look in. "
                        "Doors open into the room they serve.", size=1.9, anchor="start"))
        out.append((sh, f"A-{201 + i}", "Door and window schedule", "-"))
    return out


# --------------------------------------------------------------------------- structure
def structure_sheets(plan: dict, drawing: dict, st: dict, corners):
    out = []
    # S-101 column layout
    (W, H), scale, (x0, y0, x1, y1) = fit_floor(plan, corners)
    sh = Sheet(W, H)
    ax0, ay0, ax1, ay1 = drawing_area(sh)
    k = 304.8 / scale
    need_w = MARGIN_LEFT + (x1 - x0) * k + MARGIN_RIGHT
    need_h = MARGIN_BOTTOM + (y1 - y0) * k + MARGIN_TOP
    fr = Frame(x0, y0, ax0 + max(0.0, (ax1 - ax0 - need_w) / 2) + MARGIN_LEFT,
               ay0 + max(0.0, (ay1 - ay0 - need_h) / 2) + MARGIN_BOTTOM, scale)
    ground = min((f for f in plan["floors"] if f["rooms"]), key=lambda f: f["level"])
    for f in plan["floors"]:
        for r in f["rooms"]:
            a, b = fr.p(r["x_ft"], r["y_ft"]), fr.p(r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"])
            sh.add(Rect(a[0], a[1], b[0] - a[0], b[1] - a[1], fill=None, stroke="#9a9a9a",
                        width=0.13 if f is ground else 0.08, dash=None if f is ground else (1, 0.8)))
    grid = st.get("grid", {})
    xl, yl = grid.get("x_lines", []), grid.get("y_lines", [])
    if xl and yl:
        gx0, gx1 = xl[0]["at_ft"], xl[-1]["at_ft"]
        gy0, gy1 = yl[0]["at_ft"], yl[-1]["at_ft"]
        for g in xl:
            sh.add(Line(fr.x(g["at_ft"]), fr.y(gy0) - 4, fr.x(g["at_ft"]), fr.y(gy1) + 6, width=0.13, dash=(3, 1, 0.5, 1)),
                   Circle(fr.x(g["at_ft"]), fr.y(gy1) + 9, 3, fill="#ffffff", width=0.18),
                   Text(fr.x(g["at_ft"]), fr.y(gy1) + 8.1, g["label"], size=2.4, bold=True))
        for g in yl:
            sh.add(Line(fr.x(gx0) - 4, fr.y(g["at_ft"]), fr.x(gx1) + 6, fr.y(g["at_ft"]), width=0.13, dash=(3, 1, 0.5, 1)),
                   Circle(fr.x(gx1) + 9, fr.y(g["at_ft"]), 3, fill="#ffffff", width=0.18),
                   Text(fr.x(gx1) + 9, fr.y(g["at_ft"]) - 0.9, g["label"], size=2.4, bold=True))
        from app.export.plan_svg import dim_row
        dim_row(sh, fr, "x", [g["at_ft"] for g in xl], fr.y(gy0) - 10)
        dim_row(sh, fr, "y", [g["at_ft"] for g in yl], fr.x(gx0) - 10)
    for c in st.get("columns", []):
        size = c.get("size") or {}
        b, h = (size.get("b_in", 9)) / 12, (size.get("h_in", 12)) / 12
        p0, p1 = fr.p(c["x_ft"] - b / 2, c["y_ft"] - h / 2), fr.p(c["x_ft"] + b / 2, c["y_ft"] + h / 2)
        sh.add(Rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1], fill="#000000", stroke=None))
        sh.add(Text(p1[0] + 0.8, p1[1] + 0.6, f"{c['id']} {c.get('mark', '')}", size=1.6, anchor="start"))
    sh.add(Text(ax0 + 4, ay0 + 6, "COLUMN LAYOUT (all floors share this grid; columns stay locked when walls are moved)",
                size=2.4, anchor="start", bold=True))
    sh.add(Text(ax0 + 4, ay0 + 2, f"Scale 1:{scale}. Grey: ground floor rooms. Column marks: see S-102.", size=1.9, anchor="start"))
    out.append((sh, "S-101", "Column layout", f"1:{scale}"))

    # S-102.. schedules and notes
    W, H = landscape(A3)[0] / PT, landscape(A3)[1] / PT
    blocks = []
    cs = st.get("column_schedule", [])
    blocks.append(("COLUMN SCHEDULE", Table(["Mark", "Size (in)", "Bars", "Ties", "Columns"], [16, 22, 24, 40, 80],
                                            [[r["mark"], f"{r['b_in']} x {r['h_in']}", r.get("bars", ""), r.get("ties", ""),
                                              ", ".join(r.get("columns", []))] for r in cs])))
    cols = st.get("columns", [])
    blocks.append(("COLUMN LOADS AND FOOTINGS", Table(
        ["Column", "Mark", "Pu (kips)", "Service (kips)", "Footing", "Bars"], [18, 14, 20, 24, 38, 60],
        [[c["id"], c.get("mark", ""), f"{c.get('pu_kips', 0):g}", f"{c.get('service_kips', 0):g}",
          (f"{c['footing']['side_ft']:g} ft sq x {c['footing']['thick_in']:g} in" if c.get("footing") else "-"),
          (c.get("footing") or {}).get("bars", "")] for c in cols])))
    bs = st.get("beam_schedule", [])
    blocks.append(("BEAM SCHEDULE", Table(["Mark", "Size (in)", "Max span", "Count", "Beams"], [16, 22, 20, 14, 110],
                                          [[b["mark"], f"{b['width_in']:g} x {b['depth_in']:g}", f"{b['max_span_ft']:g} ft",
                                            str(b.get("count", "")), ", ".join(b.get("beams", []))] for b in bs])))
    slab, fnd = st.get("slab", {}), st.get("foundation", {})
    blocks.append(("SLAB AND FOUNDATION", Table(["Item", "Value"], [40, 142], [
        ["Slab", f"{slab.get('thick_in', '-')} in ({slab.get('rule', '')})"],
        ["Foundation", f"{fnd.get('type', '-')}, {fnd.get('depth_ft', '-')} ft deep; footings "
                       f"{fnd.get('footing_area_sqft', '-')} sq ft over {fnd.get('ground_floor_sqft', '-')} sq ft ground floor"],
        ["Bearing", f"{st.get('inputs', {}).get('bearing_tsf', '-')} tsf ({st.get('inputs', {}).get('bearing_source', '')})"],
        ["Total at base", f"{st.get('totals', {}).get('base_kips', '-')} kips"]])))
    flags = st.get("flags", [])
    blocks.append(("FLAGS FOR THE ENGINEER", Table(["Severity", "Element", "What"], [22, 30, 130],
                                                   [[f.get("severity", ""), f.get("element", ""), f.get("text", "")] for f in flags],
                                                   shade=[f.get("severity") == "engineer" for f in flags])))
    blocks.append(("ASSUMPTIONS", Table(["#", "Assumption"], [10, 172],
                                        [[str(i + 1), a] for i, a in enumerate(st.get("assumptions", []))])))
    sh_probe = Sheet(W, H)
    ax0, ay0, ax1, ay1 = drawing_area(sh_probe)
    colw = (ax1 - ax0 - 12) / 2
    col_top, col_bottom = ay1 - 22, ay0 + 4
    full = col_top - col_bottom
    placed = []                         # (page, column, top y, title, table, row indexes)
    page, col, y = 0, 0, col_top

    def next_column():
        nonlocal page, col, y
        col += 1
        if col > 1:
            page, col = page + 1, 0
        y = col_top

    for title, t in blocks:
        t.widths = [w * colw / sum(t.widths) for w in t.widths]
        whole = sum(t.row_h(r) for r in t.rows) + t.row_h(t.headers) + 7
        if whole > y - col_bottom and y < col_top and whole <= full:
            next_column()                                   # keep a short table in one piece
        parts = t.split(y - col_bottom - 7, full - 7)
        for n, idx in enumerate(parts):
            if n:
                next_column()
            need = sum(t.row_h(t.rows[i]) for i in idx) + t.row_h(t.headers) + 7
            placed.append((page, col, y, title + (" (cont.)" if n else ""), t, idx))
            y -= need + 4
    npages = max(p for p, *_ in placed) + 1
    for pi in range(npages):
        sh = Sheet(W, H)
        ax0, ay0, ax1, ay1 = drawing_area(sh)
        sh.add(Text(ax0 + 4, ay1 - 6, "STRUCTURE SHEET (PRELIMINARY)", size=3.4, anchor="start", bold=True))
        paragraph(sh, ax0 + 4, ay1 - 9, ax1 - ax0 - 8, st.get("notice", ""), size=1.9, bold=True)
        for p, c, y, title, t, idx in placed:
            if p != pi:
                continue
            x = ax0 + 4 + c * (colw + 4)
            sh.add(Text(x, y - 2.5, title, size=2.4, anchor="start", bold=True))
            t.draw(sh, x, y - 4.5, idx)
        out.append((sh, f"S-{102 + pi}", "Structure schedules and notes", "-"))
    return out


# --------------------------------------------------------------------------- rules report
def rules_sheets(report: dict):
    W, H = landscape(A3)[0] / PT, landscape(A3)[1] / PT
    rows, shade = [], []
    for r in report.get("results", []):
        rows.append(["FAIL" if r["status"] == "fail" else "pass", r.get("title", r["rule_id"]), r.get("message", ""),
                     f"{r.get('clause') or '-'} / p{r.get('page') or '-'}", r["rule_id"]])
        shade.append(r["status"] == "fail")
    t = Table(["Result", "Rule", "What was measured", "Clause / page", "Rule id"], [14, 42, 230, 30, 76], rows,
              size=1.8, bold_first=True, shade=shade)
    sh0 = Sheet(W, H)
    ax0, ay0, ax1, ay1 = drawing_area(sh0)
    head_h = 40
    pages = t.split(ay1 - ay0 - head_h, ay1 - ay0 - 14)
    out = []
    sm = report.get("summary", {})
    cnt = report.get("counts", {})
    for i, idx in enumerate(pages):
        sh = Sheet(W, H)
        ax0, ay0, ax1, ay1 = drawing_area(sh)
        x = ax0 + 4
        sh.add(Text(x, ay1 - 6, "RULES CHECK REPORT" + (" (continued)" if i else ""), size=3.4, anchor="start", bold=True))
        top = ay1 - 10
        if i == 0:
            verdict = ("PASSES every rule that was checked." if report.get("passed") else
                       f"FAILS {cnt.get('rules_failed', 0)} rule(s): {', '.join(report.get('failed_rules', []))}.")
            top = paragraph(sh, x, top, ax1 - ax0 - 8, verdict, size=2.6, bold=True)
            top = paragraph(sh, x, top, ax1 - ax0 - 8,
                            f"Rule pack {report.get('rule_pack', {}).get('label', '')} (sha256 "
                            f"{report.get('rule_pack', {}).get('sha256', '')}). Checked {report.get('checked_at', '')}. "
                            f"{cnt.get('rules', 0)} rules, {cnt.get('checks', 0)} checks, {cnt.get('flags', 0)} failing checks, "
                            f"{cnt.get('not_checked', 0)} rules not checked by software.", size=1.9)
            top = paragraph(sh, x, top, ax1 - ax0 - 8,
                            f"Plot {sm.get('plot_area_sqyd', 0):,.0f} sq yd, frontage {sm.get('frontage_ft', 0):g} ft. "
                            f"Footprint {sm.get('footprint_sqft', 0):,.0f} sq ft, total floor {sm.get('total_floor_sqft', 0):,.0f} "
                            f"sq ft, height {sm.get('height_ft', 0):g} ft, {sm.get('storeys', 0)} storeys.", size=1.9)
            top = paragraph(sh, x, top, ax1 - ax0 - 8, report.get("signoff", ""), size=1.9)
        t.draw(sh, x, top - 1, idx)
        out.append((sh, f"R-{101 + i}", "Rules check report", "-"))
    # not checked list on the last page if room, else its own page
    nc = report.get("not_checked", [])
    if nc:
        sh = Sheet(W, H)
        ax0, ay0, ax1, ay1 = drawing_area(sh)
        sh.add(Text(ax0 + 4, ay1 - 6, "RULES NOT CHECKED BY SOFTWARE (the architect checks these)", size=3.0, anchor="start", bold=True))
        nt = Table(["Rule id", "Why not checked"], [120, 250],
                   [[n.get("rule_id", ""), n.get("reason", n.get("why", n.get("note", "")) or "")] for n in nc], size=1.7)
        parts = nt.split(ay1 - ay0 - 14, ay1 - ay0 - 14)
        for j, idx in enumerate(parts):
            if j:
                sh = Sheet(W, H)
                ax0, ay0, ax1, ay1 = drawing_area(sh)
            nt.draw(sh, ax0 + 4, ay1 - 10, idx)
            out.append((sh, f"R-{101 + len(pages) + j}", "Rules not checked", "-"))
    return out
