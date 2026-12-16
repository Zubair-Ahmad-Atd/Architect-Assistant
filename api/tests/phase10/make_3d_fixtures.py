"""Phase 10, step 1: 3D test fixtures for the web app.

The 3D model is drawn in the browser from the SAME project data as the 2D plans: projects.plan,
projects.drawing (Phase 9) and projects.structure (Phase 7), plus the saved services (tanks,
solar) and site (plot corners, north). No new API is needed. This script makes that data for
every golden plan in tests/golden/plans, exactly as the server would store it, so the web tests
(web/lib/phase10/scene3d.test.ts) can build the 3D scene from real data without a server.

Each fixture also carries "expect2d": every wall piece, door and window that the 2D drawing
(app/export/plan_svg.py) draws, with the solid wall parts left after the openings are cut out.
The web test checks that each of them appears exactly once in 3D (the automatic 2D/3D compare).

Run from the api folder (it writes into ..\\web\\lib\\phase10\\fixtures):

    uv run python tests/phase10/make_3d_fixtures.py

tests/phase10/test_fixtures.py fails if the fixtures are out of date (for example after a
change to the door/window placement), so run this again and copy the new files to web.
"""
from __future__ import annotations

import copy
import json
import os
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[2]
if str(API) not in sys.path:          # run as a file from the api folder
    sys.path.insert(0, str(API))

from app.export.plan_svg import INNER_T, OUTER_T, _cut, wall_pieces
from app.layout.openings import build_drawing
from app.rules.plan import Plan
from app.site.models import Site
from app.structure.compute import run_structure

PLANS = API / "tests" / "golden" / "plans"
WEB_DIR = Path(os.environ.get("NAQSHA_WEB", API.parent / "web"))
OUT = WEB_DIR / "lib" / "phase10" / "fixtures"

# Different floor heights, services and needs, so the 3D code meets more than one case.
# floor_heights: level -> (floor-to-floor ft, clear ft). Phase 5 defaults are 10.5 and 9.5.
VARIANTS = {
    "120-20x54-G+1-a": {"services": {"overhead_tank_gal": 400, "solar_kw": 0}},
    "120-24x45-G+2-f": {"services": {"overhead_tank_gal": 500, "solar_kw": 3},
                        "floor_heights": {0: (11.0, 10.0), 1: (10.5, 9.5), 2: (10.0, 9.0)}},
    "240-40x54-G+1-corner-f": {"services": {"overhead_tank_gal": 600, "solar_kw": 5}},
    "400-40x90-G+1-c": {"services": {"overhead_tank_gal": 1000, "solar_kw": 10},
                        "floor_heights": {0: (12.0, 11.0), 1: (11.0, 10.0)}},
    "e2e-240-40x54-G+1": {"services": {"overhead_tank_gal": 500, "solar_kw": 2},
                          "brief": {"household": {"elderly": True}}},
}

# Only the parts of projects.structure that the 3D view reads.
STRUCTURE_KEYS = ("slab", "inputs")


def r4(v: float) -> float:
    return round(v, 4)


def expect_2d(plan: dict, drawing: dict) -> dict:
    """What the 2D drawing shows, per floor (same code as the SVG/PDF)."""
    floors = []
    for f in sorted(plan["floors"], key=lambda f: f["level"]):
        lv = f["level"]
        doors = [d for d in drawing["doors"] if d["level"] == lv]
        wins = [w for w in drawing["windows"] if w["level"] == lv]
        holes: dict[tuple[str, float], list[tuple[float, float]]] = {}
        for o in doors + wins:
            if o.get("points"):
                holes.setdefault((o["axis"], round(o["line"], 4)), []).append((o["at_ft"], o["at_ft"] + o["width_ft"]))
        walls = []
        for w in wall_pieces(f):
            t = OUTER_T if w["outer"] else INNER_T
            parts = _cut(w["s"] - t / 2, w["e"] + t / 2, holes.get((w["axis"], round(w["line"], 4)), []))
            walls.append({"axis": w["axis"], "line": r4(w["line"]), "s": r4(w["s"]), "e": r4(w["e"]),
                          "outer": w["outer"], "solid": [[r4(a), r4(b)] for a, b in parts]})
        floors.append({"level": lv, "walls": walls,
                       "doors": sorted(d["id"] for d in doors if d.get("points")),
                       "windows": sorted(w["id"] for w in wins)})
    return {"floors": floors}


def make(name: str) -> dict:
    src = json.loads((PLANS / f"{name}.json").read_text(encoding="utf-8"))
    v = VARIANTS.get(name, {})
    plan_in = copy.deepcopy(src["plan"])
    for f in plan_in["floors"]:
        fh = v.get("floor_heights", {}).get(f["level"])
        if fh:
            f["floor_height_ft"], f["clear_height_ft"] = fh
    site = Site.model_validate(src["site"])
    plan, drawing = build_drawing(plan_in, site, v.get("brief"), hints=src.get("parents"))
    services = v.get("services", {})
    structure = run_structure(Plan.model_validate(plan), None, services, site)
    drawing = {k: val for k, val in drawing.items() if k != "history"}
    return {
        "name": name,
        "note": "Made by api/tests/phase10/make_3d_fixtures.py from tests/golden/plans. Do not edit by hand.",
        "site": {"corners": [[r4(x), r4(y)] for x, y in site.shape.corners],
                 "north_deg": site.north_deg,
                 "front": [i for i, e in enumerate(site.edges) if e.is_front]},
        "services": services,
        "plan": plan,
        "drawing": drawing,
        "structure": {k: structure[k] for k in STRUCTURE_KEYS} | {
            "columns": [{"id": c["id"], "x_ft": c["x_ft"], "y_ft": c["y_ft"], "levels": c["levels"],
                         "size": {"b_in": c["size"]["b_in"], "h_in": c["size"]["h_in"]}} for c in structure["columns"]],
            "loads_per_floor": [{"over_level": s["over_level"], "point_loads": s["point_loads"]}
                                for s in structure["loads_per_floor"]],
        },
        "expect2d": expect_2d(plan, drawing),
    }


def all_fixtures() -> dict[str, dict]:
    return {p.stem: make(p.stem) for p in sorted(PLANS.glob("*.json"))}


def dumps(d: dict) -> str:
    return json.dumps(d, indent=1, sort_keys=True) + "\n"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, d in all_fixtures().items():
        (OUT / f"{name}.json").write_text(dumps(d), encoding="utf-8")
        print(f"wrote {OUT / (name + '.json')}")


if __name__ == "__main__":
    sys.exit(main())
