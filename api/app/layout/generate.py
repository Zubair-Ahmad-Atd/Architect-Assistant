"""Five plan options for a project (Phase 8, steps 1 to 3 put together). Runs in the worker.

For each of the five option kinds (Balanced, Most daylight, Most private, Roomy, Lowest cost):
  1. solve the layout model (model.py), asking it to differ from the options already found;
  2. turn the result into a Plan v1 (the Phase 5 drawn-plan format, projects.plan);
  3. run it through the Phase 5 rules checker: an option that fails any rule is NOT kept;
  4. build the Phase 7 column grid on it: an option with a column inside a room is not kept;
  5. place the doors clear of the columns and walk from the front door to every room: an option
     with a room that cannot be reached is not kept;
  6. score it (score.py).
The solver gets `seconds` in total (30 s by default) shared by the five options.
"""
from __future__ import annotations

import re
import time
from dataclasses import replace
from typing import Callable

from shapely.geometry import box as sbox
from shapely.ops import unary_union

from app.layout.context import U, Context, build_context, to_u
from app.layout.doors import allowed_parents, place_doors, reachable
from app.layout.model import BIG_BAND_FT, FLAVOURS, Infeasible, LayoutModel, Solution
from app.structure.constants import BAY_MAX_FT
from app.layout.program import AREA_TOL, Room, drop_order
from app.layout.spaces import signature
from app.layout.score import DEFAULT_WEIGHTS, rank, score_option
from app.rules.engine import check_plan
from app.rules.plan import Plan
from app.site.models import Site
from app.structure.grid import build_grid, choose_lines, side_scores_for

LABELS = "ABCDE"
SHARES = [0.28, 0.18, 0.18, 0.18, 0.18]          # share of the solver time per option
FLOOR_HEIGHT_FT = 10.5
CLEAR_HEIGHT_FT = 9.5
RISER_MAX_IN = 6.75
NET_SHARE = 0.82          # any-use floors: rooms may take about 82% of the floor; the rest is lobby,
                          # corridors and walls (the catalogue's circulation factor 1.2). ASSUMED.


def fit_programme(ctx: Context, floors: dict[int, list[Room]], city_rules: bool = True) -> list[str]:
    """Drop optional rooms (store, laundry, prayer, study, dining) while a floor cannot hold its
    rooms at 10% under their target size. Returns what was dropped."""
    dropped = []
    box_sqft = (ctx.box_ft[2] - ctx.box_ft[0]) * (ctx.box_ft[3] - ctx.box_ft[1])

    def need(rooms):
        return sum(r.area0 * (1 - AREA_TOL) for r in rooms if r.type != "passage") + 3.5 * 8

    for lv in sorted(floors):
        rooms = floors[lv]
        cov = ctx.coverage_cap_sqft if city_rules else box_sqft
        cap = box_sqft * NET_SHARE if lv < 0 else min(cov, box_sqft) * (NET_SHARE if any(
            r.kind for r in rooms) else 1.0)
        pools = [r for r in rooms if r.pool]
        if pools and need(rooms) > cap:          # seats / cars / guests: shrink the open area first
            other = need([r for r in rooms if not r.pool])
            have = sum(r.area0 * (1 - AREA_TOL) for r in pools)
            k = max(0.35 if city_rules else 0.6, (cap - other) / have) if have else 1.0
            if not city_rules:                   # an open area never below 120 sq ft
                k = max(k, min(1.0, max(120.0 / max(r.area0, 1.0) for r in pools)))
            if k < 1.0:
                for r in pools:
                    old = r.area0
                    r.w0, r.l0 = r.w0 * k ** 0.5, r.l0 * k ** 0.5
                    dropped.append(f"{r.name} ({_fl(lv)}): made {round(100 * (1 - r.area0 / old))}% smaller "
                                   f"({old:,.0f} -> {r.area0:,.0f} sq ft) to fit the floor")
        if not city_rules and need(rooms) > cap:     # any use: every room a little smaller first
            dropped += _scale_floor(rooms, lv, cap, need)
        while not city_rules and need(rooms) > cap:  # then one room at a time, least needed first
            gone = _least_needed(rooms)
            if gone is None:
                break
            for r in [r for r in rooms if r is gone or r.owner == gone.id]:
                rooms.remove(r)
            dropped.append(f"{gone.name} ({_fl(lv)}): left out, the floor is too small for everything asked "
                           f"(about {box_sqft:,.0f} sq ft can be built on each floor)")
        if not city_rules and need(rooms) > cap:    # what is left still too big: its biggest room smaller
            flex = [r for r in rooms if not r.fixed and not r.shared and r.type != "passage"]
            if flex:
                big = max(flex, key=lambda r: r.area0)
                want = max(120.0, big.area0 - (need(rooms) - cap) / (1 - AREA_TOL) - 2)
                k = (want / big.area0) ** 0.5
                dropped.append(f"{big.name} ({_fl(lv)}): made {round(100 * (1 - k * k))}% smaller "
                               f"({big.area0:,.0f} -> {want:,.0f} sq ft) to fit the plot")
                big.w0, big.l0 = round(big.w0 * k, 2), round(big.l0 * k, 2)
        while city_rules and need(rooms) > cap:
            cands = sorted([r for r in rooms if drop_order(r) < 99], key=drop_order)
            if not cands:
                break
            rooms.remove(cands[0])
            dropped.append(f"{cands[0].name} ({_fl(lv)}): the floor is too small")
    far = ctx.far_total_sqft if city_rules else float("inf")
    while sum(need(r) for lv, r in floors.items() if lv >= 0) > far:
        cands = sorted([(drop_order(r), -lv, r) for lv, rs in floors.items() if lv >= 0 for r in rs
                        if drop_order(r) < 99],
                       key=lambda t: (t[0], t[1]))
        if not cands:
            break
        _, nlv, r = cands[0]
        floors[-nlv].remove(r)
        dropped.append(f"{r.name}: the total floor area (FAR) is used up")
    return dropped


MIN_SCALE = 0.75          # any use: rooms may be made at most 25% smaller before one is left out
HOUSE_DROP = {"dining": 4, "drawing": 50, "wc": 55, "servant": 45, "lounge": 60, "bedroom": 70}


def _base(name: str) -> str:
    return re.sub(r"\s*\d+$", "", name).strip()


def _scale_floor(rooms: list[Room], lv: int, cap: float, need) -> list[str]:
    """Make every room that may change size smaller by the same share (at most 25%)."""
    flex = [r for r in rooms if not r.fixed and not r.shared and r.type != "passage"]
    fixed = need([r for r in rooms if r not in flex])
    have = sum(r.area0 * (1 - AREA_TOL) for r in flex)
    if not flex or have <= 0:
        return []
    k = max(MIN_SCALE, min(1.0, (cap - fixed) / have))
    if k >= 0.995:
        return []
    for r in flex:
        r.w0, r.l0 = round(r.w0 * k ** 0.5, 2), round(r.l0 * k ** 0.5, 2)
    return [f"All rooms on the {_fl(lv)} made {round(100 * (1 - k))}% smaller to fit the plot"]


def _least_needed(rooms: list[Room]) -> Room | None:
    """The room to leave out next when a floor cannot hold everything asked (any use). Never the
    lobby, stair, lift, an attached bath on its own, the last toilet or the last kitchen. A second
    copy of a room ("Shop unit 4", "Bedroom 2") goes before the only one of its kind."""
    base_n: dict[str, int] = {}
    for r in rooms:
        base_n[_base(r.name)] = base_n.get(_base(r.name), 0) + 1
    wet_n = sum(1 for r in rooms if r.wet == "toilet" and not r.owner)
    kit_n = sum(1 for r in rooms if r.type == "kitchen")
    best, key = None, None
    for i, r in enumerate(rooms):
        if r.shared or r.type in ("passage", "stair") or r.owner or r.hub_rank == 0:
            continue
        if (r.wet == "toilet" and wet_n <= 1) or (r.type == "kitchen" and kit_n <= 1):
            continue
        dup = base_n[_base(r.name)] > 1
        rank = drop_order(r)
        if rank >= 99:
            rank = HOUSE_DROP.get(r.type, 98) if r.kind is None else 97
        if not dup and r.kind in ("hall", "unit", "shop", "parking", "learn", "sleep") and \
                sum(1 for x in rooms if x.kind == r.kind) <= 1:
            continue                               # the last of the floor's main rooms stays (made smaller)
        k = (rank - (30 if dup else 0), -i)
        if key is None or k < key:
            best, key = r, k
    return best


def _fl(lv: int) -> str:
    if lv < 0:
        return f"basement {-lv}"
    return "ground floor" if lv == 0 else f"floor {lv}"


# ---------------------------------------------------------------- typical floors
def compress(floors: dict[int, list[Room]]) -> tuple[dict[int, list[Room]], dict[int, list[int]]]:
    """Floors above the ground that are the same as the floor just below them are planned once
    and repeated (a 'typical floor'): a 15-storey block of flats is solved as 2 or 3 floors.
    Returns (floors to solve, {solved level: [levels that copy it]})."""
    out: dict[int, list[Room]] = {}
    copies: dict[int, list[int]] = {}
    prev_lv, prev_sig = None, None
    for lv in sorted(floors):
        sig = signature(floors[lv])
        if lv >= 2 and prev_lv is not None and prev_lv >= 1 and sig == prev_sig:
            copies.setdefault(prev_lv, []).append(lv)
            continue
        out[lv] = floors[lv]
        prev_lv, prev_sig = lv, sig
        copies.setdefault(lv, [])
    return out, copies


def _relevel(rid: str | None, a: int, b: int) -> str | None:
    pre = f"L{a}-"
    return f"L{b}-" + rid[len(pre):] if rid and rid.startswith(pre) else rid


def expand(sol: Solution, copies: dict[int, list[int]]) -> Solution:
    """The solved typical floors written out on every level that copies them."""
    if not any(copies.values()):
        return sol
    rooms = dict(sol.rooms)
    outline, lit, gaps = dict(sol.outline), dict(sol.lit), dict(sol.gaps)
    for lv, more in copies.items():
        for lv2 in more:
            rooms[lv2] = [replace(p, room=replace(p.room, id=_relevel(p.room.id, lv, lv2), level=lv2,
                                                   owner=_relevel(p.room.owner, lv, lv2)),
                                  parent=_relevel(p.parent, lv, lv2), light=list(p.light)) for p in sol.rooms[lv]]
            outline[lv2], lit[lv2], gaps[lv2] = sol.outline[lv], sol.lit[lv], sol.gaps[lv]
    levels = sorted(rooms)
    return replace(sol, levels=levels, rooms={lv: rooms[lv] for lv in levels},
                   outline={lv: outline[lv] for lv in levels}, lit={lv: lit[lv] for lv in levels},
                   gaps={lv: gaps[lv] for lv in levels})


def stair_spec(sol: Solution) -> dict | None:
    for rooms in sol.rooms.values():
        for p in rooms:
            if p.room.type == "stair":
                short = min(p.w, p.h) * U
                n = -(-FLOOR_HEIGHT_FT * 12 // RISER_MAX_IN)
                return {"width_ft": max(3.0, (short - 0.5) / 2), "riser_in": round(FLOOR_HEIGHT_FT * 12 / n, 2),
                        "tread_in": 10.0}
    return None


def to_plan(ctx: Context, sol: Solution, parking: int, heights: dict[int, float] | None = None) -> tuple:
    floors, parents, light, targets, hubs, owners = [], {}, {}, {}, {}, {}
    ptypes: dict[str, tuple] = {}
    col_ok: set[tuple[int, str]] = set()
    ids: dict[tuple[int, str], str] = {}
    for lv in sol.levels:
        for p in sol.rooms[lv]:
            ids[(lv, p.room.id)] = f"L{lv}-{p.room.shared}" if p.room.shared else p.room.id
    for lv in sol.levels:
        rooms = []
        for p in sol.rooms[lv]:
            rid = ids[(lv, p.room.id)]
            rooms.append({
                "id": rid, "type": p.room.type, "name": p.room.name,
                "x_ft": ctx.x_ft(p.x), "y_ft": ctx.y_ft(p.y), "width_ft": p.w * U, "length_ft": p.h * U,
                "window_sqft": p.window_sqft,
            })
            opened = p.room.why.startswith("column allowed")
            k = p.room.kind or ("room" if opened else None)
            if k:
                rooms[-1]["kind"] = k + ("_open" if opened else "")
            if p.room.parent_types:
                ptypes[rid] = tuple(p.room.parent_types)
            if p.room.column_ok:
                col_ok.add((lv, p.room.name, p.room.why.startswith("column allowed")))
            parents[rid] = ids.get((lv, p.parent)) if p.parent else None
            if p.parent and (lv, p.parent) not in ids:
                parents[rid] = p.parent
            light[rid] = list(p.light)
            if p.room.hub_rank is not None:
                hubs[rid] = p.room.hub_rank
            if p.room.owner and (lv, p.room.owner) in ids:
                owners[rid] = ids[(lv, p.room.owner)]
            if p.room.area0 > 0 and p.room.type != "passage":
                targets[rid] = p.room.area0
        fh = (heights or {}).get(lv, FLOOR_HEIGHT_FT)
        floors.append({"level": lv, "floor_height_ft": fh, "clear_height_ft": fh - (FLOOR_HEIGHT_FT - CLEAR_HEIGHT_FT),
                       "rooms": rooms})
        use = next((p.room.use for p in sol.rooms[lv] if p.room.use), None)
        if use and any(p.room.kind for p in sol.rooms[lv]):
            floors[-1]["use"] = use
    plan = {"plan_version": 1, "floors": floors, "parking_spaces": parking}
    st = stair_spec(sol)
    if st:
        plan["stair"] = st
    return plan, parents, light, targets, hubs, owners, ptypes, col_ok


def _ft_rect(ctx: Context, r: tuple[int, int, int, int]) -> list[float]:
    x0, y0, x1, y1 = r
    return [ctx.x_ft(x0), ctx.y_ft(y0), ctx.x_ft(x1), ctx.y_ft(y1)]


def open_spaces(ctx: Context, sol: Solution, plan: dict) -> list[dict]:
    """Left-over space inside each floor's outline that no room uses (reported, drawn hatched)."""
    out = []
    for f in plan["floors"]:
        lv = f["level"]
        x0, y0, x1, y1 = _ft_rect(ctx, sol.outline[lv])
        rooms = [sbox(r["x_ft"], r["y_ft"], r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"]) for r in f["rooms"]]
        if sol.airwell:
            ax, ay, aw, ah = sol.airwell
            rooms.append(sbox(ctx.x_ft(ax), ctx.y_ft(ay), ctx.x_ft(ax + aw), ctx.y_ft(ay + ah)))
        left = sbox(x0, y0, x1, y1).difference(unary_union(rooms))
        for g in getattr(left, "geoms", [left]):
            if g.is_empty or g.area < 0.5:
                continue
            bx = g.bounds
            out.append({"level": lv, "area_sqft": round(g.area, 1),
                        "bounds": [round(v, 2) for v in bx]})
    return out


def column_lines(ctx: Context, sol: Solution, plan: dict, exclude: set[float] | None = None) -> dict:
    """Column lines that come with the plan: the band lines one way (full walls on every floor),
    and walls the other way chosen like Phase 7 (bays 10-16 ft), never through a corridor."""
    f = ctx.front
    across = "y" if f in ("bottom", "top") else "x"           # band lines run along this axis value
    def band_ft(v):
        if f == "bottom":
            return ctx.y_ft(v)
        if f == "top":
            return ctx.y_ft(ctx.H - v)
        if f == "left":
            return ctx.x_ft(v)
        return ctx.x_ft(ctx.W - v)
    bands = sorted(round(band_ft(v), 2) for v in sol.bands)
    other = "x" if across == "y" else "y"
    blocked = []
    for fl in plan["floors"]:
        for r in fl["rooms"]:
            lo = r["y_ft"] if across == "y" else r["x_ft"]
            hi = lo + (r["length_ft"] if across == "y" else r["width_ft"])
            if any(lo + 0.3 < b < hi - 0.3 for b in bands):              # crosses a band line
                a = r["x_ft"] if other == "x" else r["y_ft"]
                blocked.append((a, a + (r["width_ft"] if other == "x" else r["length_ft"])))
    raw: dict[float, dict] = {}
    for fl in plan["floors"]:
        for r in fl["rooms"]:
            a = r["x_ft"] if other == "x" else r["y_ft"]
            span = r["width_ft"] if other == "x" else r["length_ft"]
            wall = r["length_ft"] if other == "x" else r["width_ft"]
            for p in (a, a + span):
                if any(lo + 0.3 < p < hi - 0.3 for lo, hi in blocked):
                    continue
                if exclude and any(abs(p - e) < 0.3 for e in exclude):
                    continue
                c = raw.setdefault(round(p, 2), {"at": round(p, 2), "wall": 0.0, "must": False})
                c["wall"] += wall
    o = sol.outline[min(sol.outline)]
    ends = (ctx.x_ft(o[0]), ctx.x_ft(o[2])) if other == "x" else (ctx.y_ft(o[1]), ctx.y_ft(o[3]))
    for e in ends:
        raw.setdefault(round(e, 2), {"at": round(e, 2), "wall": 0.0, "must": True})["must"] = True
    cands = sorted(raw.values(), key=lambda c: c["at"])
    bay = BIG_BAND_FT if (sol.frame or {}).get("big") else BAY_MAX_FT
    lines = [round(a, 2) for a, _, _ in choose_lines(cands, bay)]
    return {"x_ft": lines, "y_ft": bands} if other == "x" else {"x_ft": bands, "y_ft": lines}


def _front_wall(ctx: Context, plan: dict) -> tuple[str, float]:
    """(axis, line) of the ground floor lobby's front wall, for the main door."""
    ground = next((f for f in plan["floors"] if f["level"] == 0), plan["floors"][0])
    lob = next(r for r in ground["rooms"] if r["id"].endswith("-lobby"))
    return {"bottom": ("y", lob["y_ft"]), "top": ("y", lob["y_ft"] + lob["length_ft"]),
            "left": ("x", lob["x_ft"]), "right": ("x", lob["x_ft"] + lob["width_ft"])}[ctx.front]


def _fname(lv: int) -> str:
    from app.layout.spaces import floor_label
    return floor_label(lv)


def finish(ctx: Context, sol: Solution, flavour, label: str, parking: int, budget_pkr: int | None,
           site: Site, side_list: list[dict], heights: dict[int, float] | None = None,
           strict_rules: bool = True) -> dict:
    plan, parents, light, targets, hubs, owners, ptypes, col_ok = to_plan(ctx, sol, parking, heights)
    others = allowed_parents(plan, hubs, owners, ptypes)
    from app.structure.grid import _fname as grid_fname      # the names the grid uses
    ok_names = {f"{name} ({grid_fname(lv)})" for lv, name, _ in col_ok}
    forced = {f"{name} ({grid_fname(lv)})" for lv, name, f in col_ok if f}
    report = check_plan(plan, site).to_dict()
    exclude: set[float] = set()
    for _ in range(5):                  # move a column line off a wall a door needs, up to 4 times
        plan["grid"] = column_lines(ctx, sol, plan, exclude)
        grid = build_grid(Plan.model_validate(plan), side_list)
        cols = [(c.x_ft, c.y_ft) for c in grid.columns]
        in_rooms = [{"column": c.id, "rooms": [n for n in c.inside_rooms if n not in ok_names]}
                    for c in grid.columns if c.inside_rooms]
        in_rooms = [c for c in in_rooms if c["rooms"]]          # columns inside open halls/parking are fine
        allowed_in = sorted({n for c in grid.columns for n in c.inside_rooms if n in ok_names})
        doors, door_problems, blocked = place_doors(plan, parents, sol.entrance, _front_wall(ctx, plan), cols, others)
        if not door_problems:
            break
        band_axis = "y" if ctx.front in ("bottom", "top") else "x"
        new = set()
        for axis, line, s, e in blocked:
            if axis == band_axis:       # the wall runs along a band line: columns there come from cross lines
                new |= {c for c in (plan["grid"]["x_ft"] if band_axis == "y" else plan["grid"]["y_ft"]) if s - 0.5 <= c <= e + 0.5}
        new -= exclude
        if not new:
            break
        exclude |= new
    ok_reach, missed = reachable(plan, doors)
    outlines = {lv: (o[2] - o[0]) * (o[3] - o[1]) * U * U for lv, o in sol.outline.items()}
    perims = {lv: 2 * ((o[2] - o[0]) + (o[3] - o[1])) * U for lv, o in sol.outline.items()}
    sc = score_option(plan, targets, {k: s.to_dict() for k, s in ctx.sides.items()}, light, parents,
                      outlines, perims, sol.airwell is not None, ctx.front, budget_pkr)
    problems, advice = [], []
    if not report["passed"]:
        msg = "fails the rules check: " + ", ".join(report["failed_rules"])
        (problems if strict_rules else advice).append(msg)
    no_window = [p.room.name for lv in sol.levels if lv >= 0 for p in sol.rooms[lv]
                 if p.room.vent_kind and not p.light and p.room.type != "passage"]
    covered = (sol.frame or {}).get("covered") or []
    if covered:
        advice.append("the airwell is roofed over on: " + ", ".join(_fname(lv) for lv in covered)
                      + " (a skylight or a court that starts higher up)")
    forced_in = [n for n in allowed_in if n in forced]
    if forced_in:
        advice.append("a column stands inside (the floor below sets the column lines): " + ", ".join(forced_in[:12]))
    if sol.dropped:
        from collections import Counter
        cnt = Counter(sol.dropped)
        advice.append("made smaller or left out to fit: " + "; ".join(
            (f"{k} (x{n})" if n > 1 else k) for k, n in list(cnt.items())[:10]))
    if no_window:
        advice.append("no window (needs fans / AC fresh air): " + ", ".join(sorted(set(no_window))[:12]))
    if in_rooms and strict_rules:
        problems.append("column inside a room: " + ", ".join(c["column"] for c in in_rooms))
    elif in_rooms:                               # any use: still a plan, the engineer moves a wall or a column
        names = sorted({n for c in in_rooms for n in c["rooms"]})
        advice.append("a column stands inside these rooms (move a wall, or the engineer uses a transfer beam): "
                      + ", ".join(names[:12]))
    problems += door_problems
    if not ok_reach:
        problems.append("cannot reach: " + ", ".join(missed))
    toilets_axis = "x" if ctx.toilet_axes() == ["x"] else "y" if ctx.toilet_axes() == ["y"] else "any"
    return {
        "label": label, "variant": flavour.key, "variant_label": flavour.label,
        "plan": plan, **sc,
        "check": {"passed": report["passed"], "failed_rules": report["failed_rules"], "counts": report["counts"],
                  "rule_pack": report["rule_pack"]["label"], "summary": report["summary"]},
        "structure": {"x_lines_ft": [gl.at_ft for gl in grid.x_lines], "y_lines_ft": [gl.at_ft for gl in grid.y_lines],
                      "columns": [{"id": c.id, "x_ft": c.x_ft, "y_ft": c.y_ft} for c in grid.columns],
                      "columns_in_rooms": in_rooms},
        "doors": doors, "reachable": ok_reach,
        "stacks": [{"kind": s["kind"], "x_ft": ctx.x_ft(s["x"]), "y_ft": ctx.y_ft(s["y"])} for s in sol.stacks],
        "airwell": None if sol.airwell is None else {
            "x_ft": ctx.x_ft(sol.airwell[0]), "y_ft": ctx.y_ft(sol.airwell[1]),
            "width_ft": sol.airwell[2] * U, "length_ft": sol.airwell[3] * U},
        "outline": {str(lv): _ft_rect(ctx, o) for lv, o in sol.outline.items()},
        "open_spaces": open_spaces(ctx, sol, plan),
        "bands_ft": [b * U for b in sol.bands],
        "light": light, "parents": parents,
        "wc_seat_axis": toilets_axis,
        "solve": {"status": sol.status, "seconds": round(sol.wall_time, 2), "relaxed": sol.relaxed},
        "problems": problems, "advice": advice,
        "typical_floors": {},
    }


RELAX_STEPS = ((), ("drawing_front", "stair_weak"),
               ("drawing_front", "stair_weak", "light_soft", "front_soft", "all_soft"))
SOLVER_VERSION = "any-use 6 (16 Dec 2026)"   # shown on every job, to check which code ran
EMERGENCY_S = 30.0                             # any use, nothing found: one last try with this many seconds
FLAT_SECONDS = 12.0
FLATS_TOTAL_S = 60.0                           # at most this long, all options together, inside the flats                            # extra time per option to plan the inside of the flats
MAX_TRIMS = 4                                  # at most this many "smaller" steps per floor
_P = ("stair_weak", "drawing_front")           # the stair is pinned already; no drawing room above ground
PINNED_STEPS = (_P, _P + ("light_soft", "front_soft"), _P + ("light_soft", "front_soft", "span_all", "all_soft"),
                _P + ("light_soft", "front_soft", "span_all", "airwell_free", "all_soft"))


def _solve_steps(ctx, floors, fl, previous, steps, budget, deadline, threads, pins=None, diversity=1.0,
                 city_rules=True):
    """Try the model with each set of relaxations in turn. Returns (solution or None, why)."""
    why, model = None, None
    end = min(deadline, time.monotonic() + budget)     # all the steps together keep to the budget
    for k, relax in enumerate(steps):
        if k and time.monotonic() > end - 0.5:
            break
        try:
            model = LayoutModel(ctx, {lv: list(rs) for lv, rs in floors.items()}, fl, previous=previous,
                                relax=set(relax), diversity=diversity if k == 0 else diversity * 0.5, pins=pins,
                                city_rules=city_rules)
        except Infeasible as e:
            why = str(e)
            continue
        part = budget * (0.5 if len(steps) == 3 and k == 0 else 1.0) if steps is not PINNED_STEPS \
            else budget / (len(steps) - k)
        sol = model.solve(max(1.0, min(part, end - time.monotonic())), threads)
        if sol is not None:
            return sol, None
        why = f"no plan found ({model.status})"
        if time.monotonic() > deadline - 1:
            break
    return None, why


def solve_by_floor(ctx, floors, fl, previous, budget, deadline, threads, city_rules=True, solo=False):
    """Any use, two or more floors: the ground floor is planned first (with the stair, lift,
    airwell and the band / column lines), then every floor above it, bottom up, and every
    basement, top down, each on the same column lines, stair, lift and drain stacks. Each floor is
    a small model, so a 20-storey building takes about as long per floor as a house.
    Returns (merged solution or None, why)."""
    levels = sorted(floors)
    anchor = 0 if 0 in floors else levels[0]
    big = any(r.kind is not None and r.use not in (None, "house") for rs in floors.values() for r in rs)
    order = [anchor] + [lv for lv in levels if lv > anchor] + sorted((lv for lv in levels if lv < anchor), reverse=True)
    need = max(sum(r.area0 * (1 - AREA_TOL) for r in rs if r.type != "passage") + 40 for rs in floors.values())
    min_outline = int(need / 0.9 / (U * U))       # 90%: room for the lobby and walls
    # a building of several uses takes the full buildable width (the plot is too precious to leave a strip)
    full_width = (0, ctx.W if ctx.front in ("bottom", "top") else ctx.H)
    shares = {lv: (2.0 if lv == anchor else 1.0) for lv in order}
    # the ground floor is planned together with the biggest floor above it, so the column lines
    # suit both (a small clinic on the ground must not set lines a big office above cannot use)
    def _need(rs):
        return sum(r.area0 for r in rs if r.type != "passage")
    ups = [lv for lv in levels if lv > anchor and signature(floors[lv]) != signature(floors[anchor])]
    partner = max(ups, key=lambda lv: (_need(floors[lv]), -lv)) if ups and not solo else None
    used: dict[int, list[Room]] = {}
    went_solo = solo
    total_share = sum(shares.values())
    parts: dict[int, Solution] = {}
    cut: list[str] = []
    base = None
    stacks: list = []
    opt_end = min(deadline, time.monotonic() + budget)
    for i, lv in enumerate(order):
        if deadline - time.monotonic() < 0.5:
            return None, "out of solver time"
        # this option's own time; a floor still gets a few seconds when the option ran over
        left = min(deadline - time.monotonic(), max(opt_end - time.monotonic(), 4.0))
        rest = sum(shares[x] for x in order[i:] if x not in parts) or 1.0
        b = max(1.0, left * shares[lv] / rest) if lv != anchor else max(1.0, budget * shares[lv] / total_share)
        if lv in parts:
            continue                       # solved together with the ground floor
        if lv == anchor:
            pair = {lv: floors[lv]}
            if partner is not None:
                pair[partner] = floors[partner]
            b = max(1.0, budget * (shares[lv] + (shares[partner] if partner is not None else 0)) / total_share)
            sol, why = _solve_steps(ctx, pair, fl, previous, RELAX_STEPS, min(b, budget * (0.4 if partner is not None else 0.5)),
                                    deadline, threads,
                                    pins={"n_floors": len(levels), "anyuse": True, "big": big,
                                          "min_outline": min_outline, "fu": full_width},
                                    city_rules=city_rules)
            if sol is None and partner is not None and time.monotonic() < deadline - 2:
                # the ground floor and the floor above could not share column lines: the ground alone
                sol, why = _solve_steps(ctx, {lv: floors[lv]}, fl, previous, RELAX_STEPS[-1:],
                                        max(1.0, budget * 0.2), deadline, threads,
                                        pins={"n_floors": len(levels), "anyuse": True, "big": big,
                                              "fu": full_width}, city_rules=city_rules)
                if sol is not None:
                    pair = {lv: floors[lv]}
                went_solo = True
            rooms = list(floors[lv])
            tries = 0
            while sol is None and tries < 2 * MAX_TRIMS and time.monotonic() < deadline - 1.5:
                tries += 1                        # still nothing: a little smaller each time
                rooms2, what = _trim(rooms, lv, scale=True)
                if not what:
                    break
                rooms = rooms2
                cut.append(what)
                sol, why = _solve_steps(ctx, {lv: rooms}, fl, previous, RELAX_STEPS[-1:],
                                        max(1.0, budget * 0.1), deadline, threads,
                                        pins={"n_floors": len(levels), "anyuse": True, "big": big,
                                              "fu": full_width}, city_rules=city_rules)
                if sol is not None:
                    pair = {lv: rooms}
            if sol is None:
                return None, f"{_fname(lv)}: {why}"
            base = sol.frame
            stacks = list(base["stacks"])
            used.update({x: list(rs) for x, rs in pair.items()})
            for x in pair:
                parts[x] = _one(sol, x)
            continue
        else:
            near = [x for x in parts if (x < lv if lv > anchor else x > lv)]
            nb = max(near) if lv > anchor else min(near)
            pins = {"d": base["d"], "used": base["used"], "fu": base["fu"], "shared": base["shared"],
                    "airwell": base["airwell"] if lv > anchor else None,      # a basement roofs the airwell over "stacks": stacks, "big": base["big"], "anyuse": True,
                    "n_floors": len(levels),
                    ("below_on" if lv > anchor else "above_on"): parts[nb].frame["on"][nb]}
            if partner is not None and partner in parts and anchor < lv < partner:
                pins["above_on"] = parts[partner].frame["on"][partner]
            rooms = list(floors[lv])
            t_end = time.monotonic() + b
            free = {"shared": base["shared"], "fu": base["fu"], "big": base["big"], "anyuse": True,
                    "n_floors": len(levels)}
            own_lines = f"{_fname(lv)} has its own column lines (an engineer to line them up or use transfer beams)"
            sol, why = _solve_steps(ctx, {lv: rooms}, fl, [], PINNED_STEPS, b * 0.5, deadline, threads, pins=pins,
                                    city_rules=city_rules)
            if sol is None and time.monotonic() < deadline - 1.5:
                # it does not sit on the column lines below: this floor gets its own lines, only the
                # stair and lift stay put (the engineer carries its columns on transfer beams)
                sol, why = _solve_steps(ctx, {lv: rooms}, fl, [], (PINNED_STEPS[-1],),
                                        max(1.0, min(b * 0.5, t_end - time.monotonic())), deadline, threads,
                                        pins=free, city_rules=city_rules)
                if sol is not None:
                    cut.append(own_lines)
            tries = 0
            full_need = sum(r.area0 for r in rooms if r.type != "passage" and not r.shared)
            while sol is None and tries < 2 * MAX_TRIMS and time.monotonic() < min(deadline, t_end + b) - 0.5:
                tries += 1
                # still too tight: make it a little smaller, but never strip it bare (at most half goes)
                rooms2, what = _trim(rooms, lv, scale=True)
                if not what or sum(r.area0 for r in rooms2 if r.type != "passage" and not r.shared) < 0.5 * full_need:
                    break
                rooms = rooms2
                cut.append(what)
                left_b = max(1.0, min(t_end + b, deadline) - time.monotonic())
                sol, why = _solve_steps(ctx, {lv: rooms}, fl, [], PINNED_STEPS[-1:], left_b / 3, deadline, threads,
                                        pins=pins, city_rules=city_rules)
                if sol is None and time.monotonic() < deadline - 1.5:
                    sol, why = _solve_steps(ctx, {lv: rooms}, fl, [], PINNED_STEPS[-1:], left_b / 3, deadline,
                                            threads, pins=free, city_rules=city_rules)
                    if sol is not None:
                        cut.append(own_lines)
            if sol is None:
                return None, f"{_fname(lv)}: {why}"
            kinds = {s_[0] for s_ in stacks}
            stacks += [s_ for s_ in sol.frame["stacks"] if s_[0] not in kinds]
            used[lv] = list(rooms)
        parts[lv] = sol
    a = parts[anchor]
    seen, all_stacks = set(), []
    for lv in levels:
        for st in parts[lv].stacks:
            key = (st["kind"], st["x"], st["y"])
            if key not in seen:
                seen.add(key)
                all_stacks.append(st)
    relaxed = sorted(set(a.relaxed) | {r for lv, p in parts.items() if lv != anchor for r in p.relaxed if r not in _P})
    frame = dict(a.frame)
    frame["on"] = {lv: parts[lv].frame["on"][lv] for lv in levels}
    frame["rooms_used"], frame["solo"] = used, went_solo      # later options start from what fitted
    if a.airwell is not None:
        frame["covered"] = [lv for lv in levels if parts[lv].frame["airwell"] is None]
    return Solution(levels, {lv: parts[lv].rooms[lv] for lv in levels}, {lv: parts[lv].outline[lv] for lv in levels},
                    a.airwell, all_stacks, a.bands, {lv: parts[lv].lit[lv] for lv in levels}, a.entrance,
                    {lv: parts[lv].gaps[lv] for lv in levels},
                    "FEASIBLE" if any(p.status != "OPTIMAL" for p in parts.values()) else "OPTIMAL",
                    sum(p.objective for p in parts.values()), sum(p.wall_time for p in parts.values()),
                    relaxed=relaxed, frame=frame, dropped=cut), None


def _one(sol: Solution, lv: int) -> Solution:
    """One floor of a solution, with its own frame (for floors pinned to it)."""
    fr = dict(sol.frame)
    fr["on"] = {lv: sol.frame["on"][lv]}
    return replace(sol, levels=[lv], rooms={lv: sol.rooms[lv]}, outline={lv: sol.outline[lv]}, lit={lv: sol.lit[lv]},
                   gaps={lv: sol.gaps[lv]}, frame=fr)


def _trim(rooms: list[Room], lv: int, scale: bool = False) -> tuple[list[Room], str | None]:
    """One step smaller: an open area (seats, cars ...) 15% smaller, else (scale=True) every room
    10% smaller while they are above 75% of what was asked, else the least needed room out."""
    pools = [r for r in rooms if r.pool and r.area0 > 180]
    if scale and not pools:
        flex = [r for r in rooms if not r.fixed and not r.shared and r.type != "passage"]
        if flex and all(r.area0 > 0.8 * getattr(r, "_asked", r.area0) for r in flex):
            k = 0.9 ** 0.5
            out = []
            for r in rooms:
                if r in flex:
                    n = replace(r, w0=round(r.w0 * k, 2), l0=round(r.l0 * k, 2))
                    object.__setattr__(n, "_asked", getattr(r, "_asked", r.area0))
                    out.append(n)
                else:
                    out.append(r)
            return out, f"All rooms on the {_fl(lv)} made 10% smaller to fit"
        gone = _least_needed(rooms)
        if gone is None and flex:                  # only the floor's main room is left: it gets smaller
            big = max(flex, key=lambda r: r.area0)
            asked = getattr(big, "_asked", big.area0)
            if big.area0 > 0.55 * asked and big.area0 > 150:
                k = 0.9 ** 0.5
                n = replace(big, w0=round(big.w0 * k, 2), l0=round(big.l0 * k, 2))
                object.__setattr__(n, "_asked", asked)
                return [n if r is big else r for r in rooms], f"{big.name} ({_fl(lv)}) made 10% smaller to fit"
        if gone is None:
            return rooms, None
        return [r for r in rooms if r is not gone and r.owner != gone.id], f"{gone.name} ({_fl(lv)}) left out to fit"
    if pools:
        big = max(pools, key=lambda r: r.area0)
        k = 0.85 ** 0.5
        new = replace(big, w0=round(big.w0 * k, 2), l0=round(big.l0 * k, 2))
        return [new if r is big else r for r in rooms], f"{big.name} ({_fl(lv)}) made 15% smaller to fit"
    cands = sorted((r for r in rooms if drop_order(r) < 99), key=lambda r: (drop_order(r), -r.area0))
    if not cands:
        return rooms, None
    gone = cands[0]
    return [r for r in rooms if r is not gone and r.owner != gone.id], f"{gone.name} ({_fl(lv)}) left out to fit"


def generate(site: dict | Site, floors: dict[int, list[Room]], *, parking: int = 0, budget_pkr: int | None = None,
             weights: dict | None = None, seconds: float = 30.0, threads: int = 8,
             progress: Callable[[int, str], None] | None = None, count: int = 5,
             heights: dict[int, float] | None = None, strict_rules: bool = True,
             notes: list[str] | None = None) -> dict:
    """strict_rules=False (any-use requirements): a City rules failure is advice on the option,
    not a reason to throw it away (the owner put the Karachi rules aside for now)."""
    t0 = time.monotonic()
    say = progress or (lambda pct, msg: None)
    site = site if isinstance(site, Site) else Site.model_validate(site)
    ctx = build_context(site)
    dropped = fit_programme(ctx, floors, strict_rules)
    floors, copies = compress(floors)
    typical = {str(lv): more for lv, more in copies.items() if more}
    anyuse = any(r.kind for rs in floors.values() for r in rs)
    steps = RELAX_STEPS if anyuse else RELAX_STEPS[:2]
    by_floor = anyuse and len(floors) >= 2
    side_list = side_scores_for(site)
    kept, rejected, previous = [], [], []
    learned: dict = {}
    spare: list[dict] = []
    deadline = t0 + seconds
    # everything (solving, the flats inside, the last try) ends by this time; tasks.py allows it
    hard_end = deadline + EMERGENCY_S + FLATS_TOTAL_S
    queue = [(i, fl, False) for i, fl in enumerate(FLAVOURS[:count])]
    for qi, (i, fl, again) in enumerate(queue):
        left = deadline - time.monotonic()
        if left < 1.0:
            rejected.append({"variant": fl.key, "why": "out of solver time"})
            continue
        share = SHARES[i] / sum(SHARES[i:count]) if not again else 1.0 / (len(queue) - qi)
        had = len(kept) + len(spare)
        try:
            budget = max(1.0, left * share)
            say(5 + int(90 * i / count), f"Solving option {i + 1} of {count} ({fl.label})")
            sol = None
            if by_floor:
                sol, why = solve_by_floor(ctx, floors, fl, previous, budget, deadline, threads, strict_rules,
                                          solo=learned.get("solo", False))
                if sol is None:
                    rejected.append({"variant": fl.key, "why": why})
                    continue
                fr = sol.frame or {}
                if fr.get("rooms_used") and not learned.get("ok"):   # the next options start from what fitted
                    floors = {lv: fr["rooms_used"].get(lv, rs) for lv, rs in floors.items()}
                    learned["cut"] = list(sol.dropped or [])
                    learned["solo"] = fr.get("solo", False)
                elif learned.get("cut"):
                    sol = replace(sol, dropped=list(learned["cut"]) + list(sol.dropped or []))
            try:
                why, model = None, None
                for k, relax in (enumerate(steps) if sol is None else ()):
                    div = 1.0 if k == 0 else 0.5
                    try:
                        model = LayoutModel(ctx, {lv: list(rs) for lv, rs in floors.items()}, fl, previous=previous,
                                            relax=set(relax), diversity=div, city_rules=strict_rules)
                    except Infeasible as e:
                        why = str(e)
                        continue
                    part = budget * (0.5 if len(steps) == 3 and k == 0 else 1.0) if steps is not PINNED_STEPS \
                else budget / (len(steps) - k)
                    sol = model.solve(max(1.0, min(part, deadline - time.monotonic())), threads)
                    if sol is not None or time.monotonic() > deadline - 1:
                        break
                if sol is None and anyuse and not by_floor and len(floors) == 1:
                    lv = next(iter(floors))            # one floor of any use: a little smaller each time
                    rooms, tries, whats = list(floors[lv]), 0, []
                    while sol is None and tries < 2 * MAX_TRIMS and time.monotonic() < deadline - 1.5:
                        tries += 1
                        rooms, what = _trim(rooms, lv, scale=True)
                        if not what:
                            break
                        whats.append(what)
                        sol, why = _solve_steps(ctx, {lv: rooms}, fl, previous, steps[-1:], max(1.0, budget / 3),
                                                deadline, threads, city_rules=strict_rules)
                        if sol is not None:
                            floors = {lv: rooms}       # the next options start from the rooms that fitted
                            learned["cut"] = list(learned.get("cut", [])) + whats
                if sol is not None and not by_floor and learned.get("cut"):
                    sol = replace(sol, dropped=list(sol.dropped or []) + list(learned["cut"]))
                if sol is None and why and not by_floor:
                    raise Infeasible(why)
            except Infeasible as e:
                rejected.append({"variant": fl.key, "why": str(e)})
                continue
            if sol is None:
                rejected.append({"variant": fl.key, "why": f"no plan found ({model.status if model else 'no model'})"})
                continue
            previous.append(sol)
            learned["ok"] = True
            inside_notes: list[str] = []
            if any(p.room.kind == "unit" for rs in sol.rooms.values() for p in rs):
                from app.layout.interior import furnish
                say(5 + int(90 * (i + 0.8) / count), f"Planning the rooms inside each flat (option {i + 1})")
                sol, inside_notes = furnish(ctx, sol, fl, FLAT_SECONDS, threads,
                                                until=min(hard_end, time.monotonic() + FLATS_TOTAL_S / count))
            opt = finish(ctx, expand(sol, copies), fl, LABELS[len(kept)], parking, budget_pkr, site, side_list,
                         heights, strict_rules)
            opt["typical_floors"] = typical
            opt["advice"] += inside_notes
            if opt["problems"]:
                rejected.append({"variant": fl.key, "why": "; ".join(opt["problems"])})
                if not strict_rules:
                    spare.append(opt)
                continue
            kept.append(opt)
        finally:
            # any use: a flavour that found nothing gets one more go at the end, starting from
            # the rooms that fitted for another option (3 options at least, when time allows)
            if not strict_rules and not again and len(kept) + len(spare) == had and learned.get("ok"):
                queue.append((i, fl, True))
    while not strict_rules and len(kept) < 3 and spare:
        # any use: rather than nothing, an option with a fault the owner fixes in the 2D editor
        opt = spare.pop(0)
        opt["advice"] = ["fix in the 2D editor: " + "; ".join(opt["problems"])] + opt["advice"]
        opt["needs_fix"], opt["problems"] = opt["problems"], []
        opt["label"] = LABELS[len(kept)]
        kept.append(opt)
    if not strict_rules and not kept and time.monotonic() < min(deadline + EMERGENCY_S, hard_end) - 5:
        # the owner put the City rules aside: never hand back nothing. Last way: every floor on
        # its own column lines, rooms made smaller step by step, one option.
        say(95, "Last try: every floor on its own, rooms smaller")
        fl = FLAVOURS[0]
        end = min(time.monotonic() + EMERGENCY_S, hard_end)
        sol, why = None, None
        try:
            if len(floors) >= 2:
                sol, why = solve_by_floor(ctx, floors, fl, [], EMERGENCY_S, end, threads, False, solo=True)
            else:
                lv = next(iter(floors))
                rooms, whats = list(floors[lv]), []
                while sol is None and time.monotonic() < end - 1.5:
                    sol, why = _solve_steps(ctx, {lv: rooms}, fl, [], RELAX_STEPS[-1:], EMERGENCY_S / 4, end,
                                            threads, city_rules=False)
                    if sol is None:
                        rooms, what = _trim(rooms, lv, scale=True)
                        if not what:
                            break
                        whats.append(what)
                if sol is not None:
                    sol = replace(sol, dropped=list(sol.dropped or []) + whats)
        except Infeasible as e:
            why = str(e)
        if sol is not None:
            if any(p.room.kind == "unit" for rs in sol.rooms.values() for p in rs):
                from app.layout.interior import furnish
                sol, _ = furnish(ctx, sol, fl, FLAT_SECONDS, threads, until=hard_end)
            opt = finish(ctx, expand(sol, copies), fl, "A", parking, budget_pkr, site, side_list, heights, False)
            opt["typical_floors"] = typical
            if opt["problems"]:
                opt["advice"] = ["fix in the 2D editor: " + "; ".join(opt["problems"])] + opt["advice"]
                opt["needs_fix"], opt["problems"] = opt["problems"], []
            kept.append(opt)
        else:
            rejected.append({"variant": "last_try", "why": f"last try: {why}"})
    variant = 0
    while not strict_rules and len(kept) < 3 and variant < 3:
        # the plain backup plan cannot fail: it tops the options up to 3 (rules aside, the owner
        # always gets a 2D to work on)
        from app.layout.backup import VARIANTS, plan_floors
        say(96, "Making a simple backup plan")
        try:
            bsol, bnotes = plan_floors(ctx, floors, variant)
            bsol = replace(bsol, dropped=bnotes)
            inside: list[str] = []
            if any(p.room.kind == "unit" for rs in bsol.rooms.values() for p in rs):
                from app.layout.interior import furnish
                bsol, inside = furnish(ctx, bsol, FLAVOURS[0], 4.0, threads, until=hard_end + 20)
            opt = finish(ctx, expand(bsol, copies), FLAVOURS[0], LABELS[len(kept)], parking, budget_pkr, site,
                         side_list, heights, False)
        except Exception as e:                     # noqa: BLE001 - one plain variant failing must not stop the rest
            rejected.append({"variant": f"backup_{variant}", "why": f"backup plan: {e}"})
            variant += 1
            continue
        opt["typical_floors"] = typical
        opt["advice"] += inside
        if opt["problems"]:
            opt["advice"] = ["fix in the 2D editor: " + "; ".join(opt["problems"])] + opt["advice"]
            opt["needs_fix"], opt["problems"] = opt["problems"], []
        opt["advice"].insert(0, f"simple backup plan ({VARIANTS[variant]}): the solver found no better one in "
                                f"time; move walls and doors in the 2D editor")
        opt["backup"], opt["variant"] = True, f"backup_{variant}"
        opt["variant_label"] = "Simple plan " + str(variant + 1)
        kept.append(opt)
        variant += 1
    say(97, "Scoring the options")
    ranked = rank([{k: o[k] for k in ("label", "scores")} for o in kept], weights or DEFAULT_WEIGHTS)
    order = {r["label"]: (r["rank"], r["total"]) for r in ranked}
    for o in kept:
        o["rank"], o["total"] = order[o["label"]]
    kept.sort(key=lambda o: o["rank"])
    return {
        "options": kept, "rejected": rejected, "dropped": dropped, "notes": list(notes or []),
        "typical_floors": typical,
        "context": ctx.to_dict(), "weights": {**DEFAULT_WEIGHTS, **(weights or {})},
        "seconds": round(time.monotonic() - t0, 2), "solver_version": SOLVER_VERSION,
    }
