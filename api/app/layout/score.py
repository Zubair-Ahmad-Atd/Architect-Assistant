"""Four scores for every option, 0 to 100, higher is better (Phase 8, step 3). No AI.

area      How much of the built floor is real rooms (not passage, cupboards or left-over space),
          how close the rooms are to the sizes asked for, and how roomy the living rooms are.
cost      A first cost estimate in rupees (ASSUMED rates below; Phase 14 replaces them with a
          proper bill of quantities). Scored against the budget from the Needs brief when there
          is one, otherwise against the cost of the same rooms with no passage or waste.
daylight  For every habitable room and kitchen: the Phase 3 sun score of the side its window
          faces (an airwell counts 4 of 10), plus 1 for a second outside wall (cross breeze).
privacy   For every bedroom: the Phase 3 privacy and quiet scores of its window side, less 2
          when the window faces a road, less 1 when it shares a wall with the drawing room,
          less 1 for a ground floor bedroom on the front.

The user's weights (default area 30, cost 25, daylight 25, privacy 20) give the total used to
put the options in order: total = sum(weight x score) / sum(weights).
"""
from __future__ import annotations

DEFAULT_WEIGHTS = {"area": 30, "cost": 25, "daylight": 25, "privacy": 20}
CRITERIA = tuple(DEFAULT_WEIGHTS)

# ASSUMED first-estimate rates (Karachi, late 2026). Phase 14 replaces these with a BOQ.
RATE_PKR_PER_SQFT = 7_000          # grey structure + ordinary finishes, per sq ft of covered area
TOILET_PKR = 300_000               # fittings, tiles, waterproofing per toilet
KITCHEN_PKR = 400_000              # counter, sink, tiles, plumbing per kitchen
OUTER_WALL_PKR_PER_FT = 4_000      # extra for each running ft of outside wall, per floor
AIRWELL_PKR = 250_000              # waterproofing, grille and drain for an airwell
AIRWELL_SUN = 4.0

USEFUL_SKIP = {"passage", "other"}
HAB = {"bedroom", "living", "drawing", "dining", "lounge", "servant"}
HAB_KINDS = {"sleep", "work", "learn", "hall", "unit"}      # any-use rooms people spend the day in
USEFUL_KINDS = {"work", "learn", "hall", "hub", "unit", "shop", "service", "parking", "sleep"}


def _hab(r: dict) -> bool:
    return r["type"] in HAB or r.get("kind") in HAB_KINDS


def clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


def _area(r: dict) -> float:
    return r["width_ft"] * r["length_ft"]


def cost_estimate(plan: dict, outlines_sqft: dict[int, float], perimeters_ft: dict[int, float],
                  airwell: bool) -> int:
    built = sum(sum(_area(r) for r in f["rooms"]) for f in plan["floors"])
    toilets = sum(1 for f in plan["floors"] for r in f["rooms"] if r["type"] in ("wc", "bath", "bath_wc"))
    kitchens = sum(1 for f in plan["floors"] for r in f["rooms"] if r["type"] == "kitchen")
    walls = sum(perimeters_ft.values())
    total = (built * RATE_PKR_PER_SQFT + toilets * TOILET_PKR + kitchens * KITCHEN_PKR
             + walls * OUTER_WALL_PKR_PER_FT + (AIRWELL_PKR if airwell else 0))
    return int(round(total, -4))


def score_option(plan: dict, targets: dict[str, float], sides: dict, light: dict[str, list[str]],
                 parents: dict[str, str | None], outlines_sqft: dict[int, float],
                 perimeters_ft: dict[int, float], airwell: bool, front: str,
                 budget_pkr: int | None) -> dict:
    """targets: room id -> target area; sides: box side -> Phase 3 scores and tag;
    light: room id -> sides its window faces."""
    rooms = [(f["level"], r) for f in plan["floors"] for r in f["rooms"]]

    # ---- area
    built = sum(_area(r) for _, r in rooms)
    useful = sum(_area(r) for _, r in rooms if r["type"] not in USEFUL_SKIP or r.get("kind") in USEFUL_KINDS
                 or "lift" in (r.get("name") or "").lower())
    outline = sum(outlines_sqft.values())
    efficiency = useful / outline if outline else 0.0
    devs = [abs(_area(r) - targets[r["id"]]) / targets[r["id"]] for _, r in rooms if targets.get(r["id"])]
    fit = 1 - (sum(devs) / len(devs) / 0.10 if devs else 0)
    hab_t = sum(targets.get(r["id"], 0) for _, r in rooms if _hab(r))
    hab_a = sum(_area(r) for _, r in rooms if _hab(r) and targets.get(r["id"]))
    roomy = (hab_a / hab_t - 0.9) / 0.2 if hab_t else 0.5
    area = 0.45 * clamp((efficiency - 0.6) / 0.3 * 100) + 0.30 * clamp(fit * 100) + 0.25 * clamp(roomy * 100)

    # ---- cost
    cost = cost_estimate(plan, outlines_sqft, perimeters_ft, airwell)
    ideal = sum(targets.values()) * RATE_PKR_PER_SQFT
    if budget_pkr:
        c_score = clamp((1.3 - cost / budget_pkr) / 0.4 * 100)
        basis = "budget"
    else:
        ref = cost / ideal if ideal else 1.5
        c_score = clamp((1.8 - ref) / 0.6 * 100)
        basis = "rooms_only"

    # ---- daylight
    vals, why_light = [], []
    for lv, r in rooms:
        if (not _hab(r) and r["type"] != "kitchen") or lv < 0:
            continue
        got = light.get(r["id"], [])
        suns = [AIRWELL_SUN if s == "airwell" else sides[s]["scores"]["sun"] for s in got]
        v = max(suns) if suns else 0.0
        if len([s for s in got if s != "airwell"]) >= 2:
            v += 1.0
        w = 0.5 if r["type"] == "kitchen" else 1.0
        vals.append((min(10.0, v), w))
    daylight = clamp(10 * sum(v * w for v, w in vals) / sum(w for _, w in vals)) if vals else 50.0

    # ---- privacy
    drawing = [r for _, r in rooms if r["type"] == "drawing"]
    pv = []
    for lv, r in rooms:
        if r["type"] != "bedroom" and r.get("kind") != "sleep":
            continue
        got = [s for s in light.get(r["id"], []) if s != "airwell"]
        if got:
            v = max((sides[s]["scores"]["privacy"] + sides[s]["scores"]["noise"]) / 2 for s in got)
            if any(sides[s]["tag"] == "road" for s in got):
                v -= 2
        else:
            v = 8.0                         # airwell only: private but dim (daylight pays for it)
        if any(d is not r and _touch(r, d) for d in drawing if _level(plan, d) == lv):
            v -= 1
        if lv == 0 and front in got:
            v -= 1
        pv.append(max(0.0, min(10.0, v)))
    privacy = clamp(10 * sum(pv) / len(pv)) if pv else 60.0

    return {
        "scores": {"area": round(area, 1), "cost": round(c_score, 1), "daylight": round(daylight, 1),
                   "privacy": round(privacy, 1)},
        "cost_pkr": cost,
        "cost_basis": basis,
        "measures": {"built_sqft": round(built, 1), "useful_sqft": round(useful, 1),
                     "outline_sqft": round(outline, 1), "efficiency": round(efficiency, 3),
                     "size_fit": round(fit, 3)},
    }


def _level(plan: dict, room: dict) -> int:
    for f in plan["floors"]:
        if any(r is room for r in f["rooms"]):
            return f["level"]
    return -99


def _touch(a: dict, b: dict) -> bool:
    from app.layout.doors import shared_wall
    sw = shared_wall(a, b)
    return sw is not None and sw[3] - sw[2] >= 1.0


def total(scores: dict, weights: dict | None = None) -> float:
    w = {**DEFAULT_WEIGHTS, **(weights or {})}
    s = sum(max(0.0, float(w[k])) for k in CRITERIA)
    if s <= 0:
        return 0.0
    return round(sum(max(0.0, float(w[k])) * scores[k] for k in CRITERIA) / s, 2)


def rank(options: list[dict], weights: dict | None = None) -> list[dict]:
    """Options in order, best first, each with its weighted total. Ties: lower label first."""
    out = [{**o, "total": total(o["scores"], weights)} for o in options]
    out.sort(key=lambda o: (-o["total"], o["label"]))
    for i, o in enumerate(out):
        o["rank"] = i + 1
    return out
