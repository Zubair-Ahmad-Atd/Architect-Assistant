"""The backup planner: a plain, always-possible layout, used only when the OR-Tools solver found
nothing for an any-use building (the owner asked that Generate always gives a 2D plan).

Every floor gets the same simple frame:
- a straight corridor from the front to the back (in the middle of the box when the box is wide
  enough for rooms on both sides, else along one side);
- the stair (and lift) at the front of one row of rooms, in the same place on every floor;
- the other rooms one after another along the corridor, each as wide as its row, its depth from
  its area. When the floor is too small, every room is made smaller by the same share; rooms that
  still do not fit are listed as left out.
- an attached bath sits beside its bedroom, in the same slice of the row.

It is honest about being plain: the option says it is a simple backup plan to adjust in 2D.
"""
from __future__ import annotations

import math

from app.layout.context import U, Context, to_u
from app.layout.model import Placed, Solution
from app.layout.program import Room

CORRIDOR_FT = 5.0
MIN_DEPTH_FT = 5.0          # a toilet or bath slice
MIN_ROOM_FT = 7.5           # any other room
MIN_ROW_FT = 9.0
BATH_W_FT = 5.5
BAY_FT = 20.0


def _frame_size(ctx: Context) -> tuple[int, int]:
    return (ctx.W, ctx.H) if ctx.front in ("bottom", "top") else (ctx.H, ctx.W)


def _to_box(ctx: Context, u: int, v: int, w: int, d: int) -> tuple[int, int, int, int]:
    f, W, H = ctx.front, ctx.W, ctx.H
    if f == "bottom":
        return u, v, w, d
    if f == "top":
        return W - u - w, H - v - d, w, d
    if f == "left":
        return v, u, d, w
    return W - v - d, u, d, w


def _open_sides(ctx: Context) -> set[str]:
    return {k for k, s in ctx.sides.items() if s.tag in ("road", "park", "open") or s.gap_ft >= 3.0}


def _touching(ctx: Context, x: int, y: int, w: int, h: int, open_: set[str]) -> list[str]:
    out = []
    if x == 0 and "left" in open_:
        out.append("left")
    if x + w == ctx.W and "right" in open_:
        out.append("right")
    if y == 0 and "bottom" in open_:
        out.append("bottom")
    if y + h == ctx.H and "top" in open_:
        out.append("top")
    return out


def _rows(BW: int, one_side: bool = False) -> tuple[tuple[int, int, int], list[tuple[int, int]]]:
    """(corridor u0, u1, unused), [(row u0, row width)] in frame units."""
    c = to_u(CORRIDOR_FT)
    if BW >= 2 * to_u(MIN_ROW_FT) + c and not one_side:
        left = (BW - c) // 2
        return (left, left + c, 0), [(0, left), (left + c, BW - left - c)]
    return (0, c, 0), [(c, BW - c)]


def _pack(mp, order, baths, rows, start, ends, k, lobby, c1):
    """Rooms one after another along the rows. Returns (placed, row ends, rooms that did not fit)."""
    got, left, cur = [], [], list(start)
    par = lobby.id if lobby else None
    for r in order:
        i = max(range(len(rows)), key=lambda j: ends[j] - cur[j])  # the row with the most room left
        u0, rw = rows[i]
        bath = baths.get(r.id)
        side = bath is not None and rw >= to_u(BATH_W_FT) + to_u(MIN_ROW_FT)
        area = (r.area0 + (bath.area0 if side else 0)) * k
        d = max(to_u(MIN_DEPTH_FT if r.wet else MIN_ROOM_FT), math.ceil(area / (rw * U * U)))
        bd = 0 if (bath is None or side) else max(to_u(MIN_DEPTH_FT), math.ceil(bath.area0 * k / (rw * U * U)))
        if cur[i] + d + bd > ends[i]:
            left.append(r)
            continue
        v0 = cur[i]
        cur[i] += d + bd
        if side:
            bw_ = to_u(BATH_W_FT)
            corridor_left = u0 >= c1                 # the bath away from the corridor
            bu = u0 + rw - bw_ if corridor_left else u0
            ru = u0 if corridor_left else u0 + bw_
            got.append(Placed(r, *mp(ru, v0, rw - bw_, d), parent=par))
            got.append(Placed(bath, *mp(bu, v0, bw_, d), parent=r.id))
        else:
            got.append(Placed(r, *mp(u0, v0, rw, d), parent=par))
            if bath is not None:                      # its own slice just behind the bedroom
                got.append(Placed(bath, *mp(u0, v0 + d, rw, bd), parent=r.id))
    return got, cur, left


VARIANTS = ("corridor in the middle, stair at the front", "corridor in the middle, stair at the back",
            "corridor along one side")


def plan_floors(ctx: Context, floors: dict[int, list[Room]], variant: int = 0) -> tuple[Solution, list[str]]:
    """A Solution for every floor, and what was made smaller or left out. variant: see VARIANTS."""
    # u runs across the corridor, v along it. Variants 0 and 1: the corridor runs along the longer
    # side of the box; variant 2: along the front, so the entrance is on it.
    if variant == 2:
        BD, BW = _frame_size(ctx)
        def mp(u, v, w, d):
            return _to_box(ctx, v, u, d, w)
    elif ctx.W >= ctx.H:
        BW, BD = ctx.H, ctx.W
        def mp(u, v, w, d):
            return v, u, d, w
    else:
        BW, BD = ctx.W, ctx.H
        def mp(u, v, w, d):
            return u, v, w, d
    (c0, c1, _), rows = _rows(BW, one_side=variant == 2)
    open_ = _open_sides(ctx)
    notes: list[str] = []
    rooms_out: dict[int, list[Placed]] = {}
    outline, lit, gaps = {}, {}, {}
    # the stair and lift: the front of the widest row, the same on every floor
    shared_rooms = {r.shared: r for rs in floors.values() for r in rs if r.shared}
    srow = max(range(len(rows)), key=lambda i: rows[i][1])
    su0, sw = rows[srow]
    core: dict[str, tuple[int, int, int, int]] = {}
    v_core = 0
    beside = 0                                    # how far across the row the stair already takes
    for key in ("stair", "lift"):
        r = shared_rooms.get(key)
        if r is None:
            continue
        a, b = sorted((to_u(r.w0), to_u(r.l0)))
        w, d = (a, b) if a <= sw else (min(sw, b), max(a, math.ceil(a * b / max(1, min(sw, b)))))
        w = min(w, sw)
        if key == "lift" and "stair" in core and beside + w <= sw and v_core + d > 0.6 * BD:
            su, sv, sw_, sd = core["stair"]           # the lift next to the stair, across the row
            u = su + sw_ if su + sw_ + w <= su0 + sw else su - w
            core[key] = (u, 0, w, d)
            v_core = max(v_core, d)
            continue
        core[key] = (su0 + sw - w if su0 + sw <= c0 else su0, v_core, w, d)   # against the corridor
        beside = w
        v_core += d
    v_core = min(v_core, BD)
    back = variant == 1 and v_core > 0
    if back:                                       # the stair and lift at the back of the row instead
        core = {k: (u, BD - v_core + v, w, d) for k, (u, v, w, d) in core.items()}
    for lv in sorted(floors):
        rs = floors[lv]
        placed: list[Placed] = []
        lobby = next((r for r in rs if r.hub_rank == 0 or r.type == "passage"), None)
        for key, (u, v, w, d) in core.items():
            r = next((x for x in rs if x.shared == key), None)
            if r is None:
                continue
            x, y, bw, bh = mp(u, v, w, d)
            touches = u + w in (c0, c1) or u in (c0, c1)
            stair = next((x for x in rs if x.shared == "stair"), None)
            par = lobby.id if (lobby and (touches or stair is None)) else (stair.id if stair else None)
            placed.append(Placed(r, x, y, bw, bh, parent=par))
        # rows: what length is free in each
        start = [v_core if i == srow and not back else 0 for i in range(len(rows))]
        ends = [BD - v_core if i == srow and back else BD for i in range(len(rows))]
        free = [ends[i] - start[i] for i in range(len(rows))]
        todo = [r for r in rs if not r.shared and r is not lobby and r.type != "passage"]
        baths = {r.owner: r for r in todo if r.owner}
        todo = [r for r in todo if not r.owner]
        need = sum(r.area0 + (baths[r.id].area0 if r.id in baths else 0) for r in todo)
        have = sum(rows[i][1] * free[i] for i in range(len(rows))) * U * U * 0.97
        k = max(0.05, min(1.0, have / need)) if need and have > 0 else 1.0
        # toilets and kitchens first (a floor needs them), then the biggest rooms
        order = sorted(todo, key=lambda r: (0 if (r.wet or r.kind in ("wet", "kitchen")) else 1, -r.area0))
        for _ in range(12):                        # smaller until everything fits (or 40% of the size)
            got, cur, left = _pack(mp, order, baths, rows, start, ends, k, lobby, c1)
            if not left or k < 0.4:
                break
            k *= 0.93
        if k < 0.995:
            notes.append(f"all rooms made {round(100 * (1 - k))}% smaller to fit ({_fl(lv)})")
        notes += [f"{r.name} ({_fl(lv)}) left out: the floor is full" for r in left]
        placed += got
        # the corridor runs as far back as the rooms go
        depth = BD if back else max(cur + [v_core, to_u(10)])
        if lobby is not None:
            x, y, w, h = mp(c0, 0, c1 - c0, depth)
            placed.insert(0, Placed(lobby, x, y, w, h))
        for p in placed:
            p.light = _touching(ctx, p.x, p.y, p.w, p.h, open_)
            if p.light and p.room.vent_kind:
                p.window_sqft = p.room.window_sqft(p.w * p.h * U * U)
        rooms_out[lv] = placed
        xs = [p.x for p in placed] + [p.x + p.w for p in placed]
        ys = [p.y for p in placed] + [p.y + p.h for p in placed]
        outline[lv] = (min(xs), min(ys), max(xs), max(ys))
        lit[lv] = {s: True for s in open_}
        gaps[lv] = 0
    # column lines across the depth: at the back of the stair / lift, then about every 20 ft
    bands = {0, BD}
    cut = BD - v_core if back else v_core
    if 0 < cut < BD:
        bands.add(cut)
    for a, b in ((0, cut), (cut, BD)):
        n = max(1, round((b - a) * U / BAY_FT))
        bands |= {a + round(i * (b - a) / n) for i in range(n + 1)}
    keep: list[int] = []
    for b in sorted(bands):                        # never two lines closer than 4 ft
        if not keep or b - keep[-1] >= to_u(4) or b == BD:
            if keep and b == BD and BD - keep[-1] < to_u(4) and len(keep) > 1:
                keep.pop()
            keep.append(b)
    bands = keep
    sol = Solution(sorted(floors), rooms_out, outline, None, [], bands, lit, {"via": "direct"}, gaps,
                   "BACKUP", 0.0, 0.0, relaxed=["backup_plan"], dropped=[],
                   frame={"big": True, "anyuse": True, "covered": []})
    return sol, notes


def _fl(lv: int) -> str:
    if lv < 0:
        return f"basement {-lv}"
    return "ground floor" if lv == 0 else f"floor {lv}"
