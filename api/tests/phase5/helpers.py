"""Builders for the Phase 5 tests.

good_project(area) : a Project v1 that passes every rule for that plot size.
good_layout(area)  : a drawn plan + site that passes every rule for that plot size. Two
                     10 x 10 ft bedrooms: room "a" touches the front and left setback lines,
                     room "b" touches the rear and right setback lines.
"""
import copy
import json
from pathlib import Path

from app.rules.engine import load_pack

GOLDEN = Path(__file__).resolve().parents[1] / "golden"


def pack():
    return load_pack()


def setbacks_for(area):
    p = pack()
    out = {}
    for role in ("front", "rear", "side"):
        r = p.band(f"setback.{role}.", area)
        out[role] = float(r["value"]) if r else 0.0
    return out


def size_for(area, width=None):
    width = width or (20.0 if area < 100 else 30.0 if area < 300 else 45.0 if area < 1000 else 90.0)
    return width, round(area * 9 / width, 4)


def room(rtype, w, l, window):
    return {"type": rtype, "width_ft": w, "length_ft": l, "window_sqft": window}


ALL_ROOMS = [
    room("bedroom", 10, 12, 15), room("kitchen", 8, 8, 10), room("wc", 4, 4, 2.5),
    room("bath", 4, 4, 2.5), room("bath_wc", 5, 8, 3), room("store", 5, 6, 3),
    room("garage", 10, 18, 10), room("porch", 10, 10, 0), room("passage", 4, 10, 0),
]


def good_project(area, width=None, rooms=None, clear=9.5):
    p = pack()
    w, d = size_for(area, width)
    sb = setbacks_for(area)
    sqft = area * 9
    cov = p.band("coverage.footprint_max.", area)
    foot = round(0.9 * cov["value"] / 100 * sqft, 2)
    return {
        "schema_version": 1, "name": f"test {area}",
        "plot": {"area_sqyd": area, "width_ft": w, "depth_ft": d, "corner": False, "road_width_ft": 30},
        "setbacks_ft": {"front": sb["front"], "rear": sb["rear"], "left": sb["side"], "right": sb["side"]},
        "footprint_sqft": foot,
        "floors": [{"level": 0, "floor_height_ft": 10, "clear_height_ft": clear, "covered_area_sqft": foot,
                    "rooms": copy.deepcopy(rooms if rooms is not None else ALL_ROOMS)}],
        "stair": {"width_ft": 4, "riser_in": 6.5, "tread_in": 10},
        "parking_spaces": 1,
    }


def rect_site(w, d, front_road=30, right_road=None, rear_tag=None):
    edges = [{"tag": "road", "road_width_ft": front_road, "is_front": True}, {}, {}, {}]
    if right_road:
        edges[1] = {"tag": "road", "road_width_ft": right_road}
    if rear_tag:
        edges[2] = {"tag": rear_tag}
    return {"plot": {"mode": "rect", "width_ft": w, "depth_ft": d}, "edges": edges}


def plan_room(rid, x, y, w=10, l=10, rtype="bedroom", window=15, **kw):
    return {"id": rid, "type": rtype, "x_ft": x, "y_ft": y, "width_ft": w, "length_ft": l, "window_sqft": window, **kw}


def good_layout(area, width=None, site=None):
    w, d = size_for(area, width)
    sb = setbacks_for(area)
    site = site or rect_site(w, d)
    plan = {
        "floors": [{"level": 0, "floor_height_ft": 10, "clear_height_ft": 9.5, "rooms": [
            plan_room("a", sb["side"], sb["front"]),
            plan_room("b", w - sb["side"] - 10, d - sb["rear"] - 10),
        ]}],
        "stair": {"width_ft": 4, "riser_in": 6.5, "tread_in": 10},
        "parking_spaces": 1,
    }
    return plan, site


def move(plan, rid, dx=0.0, dy=0.0):
    plan = copy.deepcopy(plan)
    for f in plan["floors"]:
        for r in f["rooms"]:
            if r["id"] == rid:
                r["x_ft"] += dx
                r["y_ft"] += dy
    return plan


def golden(kind):
    return [(p.name, json.loads(p.read_text())) for p in sorted((GOLDEN / kind).glob("*.json"))]
