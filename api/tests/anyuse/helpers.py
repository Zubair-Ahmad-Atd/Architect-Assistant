"""Helpers for the any-use layout tests: requirements built from the catalogue defaults."""
from __future__ import annotations

from app.requirements.catalogue import use_of


def floor(level: int, use: str) -> dict:
    u = use_of(use)
    spaces = [{"key": s["key"], "name": s["name"], "count": s["count"], "area_sqft": s["area_sqft"],
               "unit": s["unit"]} for s in u["spaces"] if s["on"]]
    return {"level": level, "use": use, "spaces": spaces}


def requirements(uses: list[str], basements: int = 0) -> dict:
    """uses[0] is the lowest floor (the deepest basement when basements > 0)."""
    levels = range(-basements, len(uses) - basements)
    return {"basements": basements, "floors_above": len(uses) - basements,
            "floors": [floor(lv, u) for lv, u in zip(levels, uses)]}


def site(width: float = 50, depth: float = 90) -> dict:
    return {"plot": {"mode": "rect", "width_ft": width, "depth_ft": depth},
            "edges": [{"tag": "road", "road_width_ft": 60, "is_front": True}, {"tag": "building"},
                      {"tag": "building"}, {"tag": "building"}],
            "north_deg": 0}
