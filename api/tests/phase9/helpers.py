"""Helpers for the Phase 9 tests."""
from __future__ import annotations

import io
import json
import math
from pathlib import Path

from app.layout.openings import build_drawing

PLANS = Path(__file__).resolve().parents[1] / "golden" / "plans"
ELDERLY = {"brief": {"household": {"elderly": True}}}


def plan_files() -> list[Path]:
    return sorted(PLANS.glob("*.json"))


def load(name_or_path) -> dict:
    p = name_or_path if isinstance(name_or_path, Path) else PLANS / f"{name_or_path}.json"
    return json.loads(p.read_text(encoding="utf-8"))


def built(name_or_path, brief=None) -> tuple[dict, dict, dict]:
    """(plan, drawing, site) for one sample plan."""
    d = load(name_or_path)
    plan, drawing = build_drawing(d["plan"], d["site"], brief, hints=d["parents"])
    return plan, drawing, d["site"]


def rect_site(w, d, tags=None, north=0.0):
    edges = [{"tag": "road", "road_width_ft": 40, "is_front": True}, {"tag": "building"}, {"tag": "building"},
             {"tag": "building"}]
    for i, t in (tags or {}).items():
        edges[i] = t
    return {"plot": {"mode": "rect", "width_ft": w, "depth_ft": d}, "edges": edges, "north_deg": north}


def one_floor(rooms: list[tuple]) -> dict:
    """rooms: (id, type, x, y, w, l)"""
    return {"plan_version": 1, "floors": [{"level": 0, "rooms": [
        {"id": i, "type": t, "name": i, "x_ft": x, "y_ft": y, "width_ft": w, "length_ft": l, "window_sqft": 0}
        for i, t, x, y, w, l in rooms]}]}


# --------------------------------------------------------------------------- reading the PDF back
def pdf_segments(pdf: bytes, page: int) -> list[tuple[float, float, float, float]]:
    """Every straight line (moveto + lineto) drawn on a page, in mm on the paper, with the
    graphics state (cm, q, Q) followed, so no scaling can hide in the file."""
    from pypdf import PdfReader
    from pypdf.generic import ContentStream
    reader = PdfReader(io.BytesIO(pdf))
    pg = reader.pages[page]
    content = ContentStream(pg.get_contents(), reader)
    ctm = [1, 0, 0, 1, 0, 0]
    stack = []
    cur = None
    out = []

    def mul(m, n):
        a, b, c, d, e, f = m
        a2, b2, c2, d2, e2, f2 = n
        return [a * a2 + b * c2, a * b2 + b * d2, c * a2 + d * c2, c * b2 + d * d2, e * a2 + f * c2 + e2,
                e * b2 + f * d2 + f2]

    def tr(x, y):
        a, b, c, d, e, f = ctm
        return a * x + c * y + e, b * x + d * y + f

    k = 25.4 / 72
    for ops, op in content.operations:
        if op == b"q":
            stack.append(list(ctm))
        elif op == b"Q":
            ctm = stack.pop()
        elif op == b"cm":
            ctm = mul([float(v) for v in ops], ctm)
        elif op == b"m":
            cur = tr(float(ops[0]), float(ops[1]))
        elif op == b"l" and cur is not None:
            nxt = tr(float(ops[0]), float(ops[1]))
            out.append((cur[0] * k, cur[1] * k, nxt[0] * k, nxt[1] * k))
            cur = nxt
    return out


def seg_len(s) -> float:
    return math.hypot(s[2] - s[0], s[3] - s[1])
