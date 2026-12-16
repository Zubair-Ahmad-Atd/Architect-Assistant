"""Helpers for the Phase 7 tests."""
import json
import random
from pathlib import Path

from app.rules.plan import Plan
from app.structure.compute import run_structure

GOLDEN = Path(__file__).resolve().parents[1] / "golden" / "structure"


def cases() -> list[dict]:
    return json.loads((GOLDEN / "cases.json").read_text(encoding="utf-8"))["cases"]


def hand() -> dict:
    return json.loads((GOLDEN / "hand_calcs.json").read_text(encoding="utf-8"))


def run_case(c: dict, **over) -> dict:
    kw = dict(ground=c["ground"], services=c["services"], future_floor=c["future_floor"],
              generator_on_roof=c["generator_on_roof"])
    kw.update(over)
    return run_structure(Plan.model_validate(c["plan"]), **kw)


def grid_plan(xs, ys, storeys=2, types=None) -> dict:
    floors = []
    for lv in range(storeys):
        rooms = []
        for j, (y0, y1) in enumerate(zip(ys, ys[1:])):
            for i, (x0, x1) in enumerate(zip(xs, xs[1:])):
                t = (types or {}).get((i, j), "bedroom")
                rooms.append({"id": f"r{lv}-{i}-{j}", "type": t, "x_ft": x0, "y_ft": y0,
                              "width_ft": x1 - x0, "length_ft": y1 - y0})
        floors.append({"level": lv, "rooms": rooms})
    return {"plan_version": 1, "floors": floors}


def random_plan(seed: int) -> dict:
    """A made-up house: random room widths and depths (6 to 20 ft) tiling a rectangle,
    2 to 4 storeys, sometimes a smaller top floor."""
    rnd = random.Random(seed)

    def cuts(total_min, total_max):
        v, out = 0.0, [0.0]
        target = rnd.uniform(total_min, total_max)
        while v < target:
            v += rnd.choice([6, 7.5, 8, 10, 11, 12, 13, 14, 15, 16, 18, 20])
            out.append(v)
        return out

    xs = cuts(18, 45)
    ys = [y + 10 for y in cuts(25, 60)]
    storeys = rnd.randint(2, 4)
    p = grid_plan(xs, ys, storeys)
    if storeys > 2 and rnd.random() < 0.4 and len(ys) > 2:          # smaller top floor
        keep = ys[-2]
        p["floors"][-1]["rooms"] = [r for r in p["floors"][-1]["rooms"] if r["y_ft"] + r["length_ft"] <= keep]
    return p


def rect_site(w, d, front_road=40, tags=None):
    edges = [{"tag": "road", "road_width_ft": front_road, "is_front": True}, {}, {}, {}]
    for i, t in (tags or {}).items():
        edges[i] = {"tag": t}
    return {"plot": {"mode": "rect", "width_ft": w, "depth_ft": d}, "edges": edges}
