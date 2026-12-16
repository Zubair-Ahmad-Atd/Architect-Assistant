"""Helpers for the Phase 8 tests."""
from __future__ import annotations

import json
import time
from pathlib import Path

from app.layout.generate import generate
from app.layout.program import from_project

GOLDEN = Path(__file__).resolve().parents[1] / "golden" / "good"
SOLVER_S = 30.0          # the roadmap's solver limit
JOB_S = 60.0             # the roadmap's job limit


def golden_files() -> list[Path]:
    return sorted(GOLDEN.glob("*.json"))


def site_for(p: dict, tags: dict | None = None, north: float = 0) -> dict:
    """A golden Project v1 -> a Phase 3 site: road in front (side 1); a corner plot also has a
    30 ft road on the left (side 4); the other sides are neighbours' buildings."""
    pl = p["plot"]
    edges = [{"tag": "road", "road_width_ft": pl["road_width_ft"], "is_front": True},
             {"tag": "building"}, {"tag": "building"}, {"tag": "building"}]
    if pl.get("corner"):
        edges[3] = {"tag": "road", "road_width_ft": 30}
    for i, t in (tags or {}).items():
        edges[i] = t
    return {"plot": {"mode": "rect", "width_ft": pl["width_ft"], "depth_ft": pl["depth_ft"]}, "edges": edges,
            "north_deg": north}


def run_golden(path: Path) -> dict:
    p = json.loads(path.read_text(encoding="utf-8"))
    t = time.monotonic()
    out = generate(site_for(p), from_project(p), parking=p.get("parking_spaces", 0), seconds=SOLVER_S)
    out["elapsed"] = time.monotonic() - t
    out["name"] = path.stem
    out["site"] = site_for(p)
    return out


def golden_results() -> list[dict]:
    """Solves all 20 golden plots once (about 30 s each). Run pytest with -s to see each one."""
    files = golden_files()
    out = []
    print(f"\nSolving {len(files)} golden plots, about 30 s each (one-time, shared by the tests)...", flush=True)
    for i, f in enumerate(files, 1):
        r = run_golden(f)
        print(f"  {i:2d}/{len(files)} {f.stem}: {len(r['options'])} options in {r['elapsed']:.0f} s", flush=True)
        out.append(r)
    return out


def rect(r: dict) -> tuple[float, float, float, float]:
    return r["x_ft"], r["y_ft"], r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"]


def contains(r: dict, x: float, y: float, eps: float = 1e-6) -> bool:
    x0, y0, x1, y1 = rect(r)
    return x0 - eps <= x <= x1 + eps and y0 - eps <= y <= y1 + eps


def strictly_inside(r: dict, x: float, y: float, tol: float = 0.26) -> bool:
    x0, y0, x1, y1 = rect(r)
    return x0 + tol < x < x1 - tol and y0 + tol < y < y1 - tol


def all_options(golden: list[dict]):
    for g in golden:
        for o in g["options"]:
            yield g, o


def small_case(width=30, depth=60, rooms=None, floors=2, tags=None, north=0.0):
    """A small two-floor house for the side-rule tests (fast to solve)."""
    from app.layout.program import from_project as fp
    rooms = rooms or [
        [("drawing", 12, 13), ("kitchen", 8, 10), ("bath_wc", 5, 8), ("lounge", 12, 14), ("bedroom", 12, 13)],
        [("bedroom", 12, 13), ("bedroom", 11, 12), ("bath_wc", 5, 8), ("bath_wc", 5, 7.5)],
    ][:floors]
    proj = {"plot": {"width_ft": width, "depth_ft": depth, "road_width_ft": 40},
            "floors": [{"level": i, "rooms": [{"type": t, "width_ft": w, "length_ft": l} for t, w, l in fl]}
                       for i, fl in enumerate(rooms)],
            "stair": {"width_ft": 4, "riser_in": 6.5, "tread_in": 10}}
    return site_for(proj, tags, north), fp(proj)
