"""Doors and reachability (Phase 8, checks "no column in a doorway" and "every room reachable").

The solver already makes every room share a wall long enough for a door with the room it opens
from. Here each door is placed on that shared wall: 3 ft wide, as close to the middle of the
shared wall as it can be while keeping clear of every column (Phase 7 grid). The main door goes
on the front wall of the lobby (or between the car porch and the lobby).

Phase 9 (openings.py) will refine doors and add windows; Phase 8 only proves they fit.
"""
from __future__ import annotations

from collections import deque

DOOR_W = 3.0
COLUMN_CLEAR = 0.4           # half of a 9 in column face (plus a hair): the door frame starts past it
EPS = 1e-6
SMALL = {"wc", "bath", "bath_wc", "store", "laundry"}


def shared_wall(a: dict, b: dict) -> tuple[str, float, float, float] | None:
    """The wall two rectangles share: (axis, line, start, end). axis "x" = a vertical wall at x=line."""
    ax0, ay0, ax1, ay1 = a["x_ft"], a["y_ft"], a["x_ft"] + a["width_ft"], a["y_ft"] + a["length_ft"]
    bx0, by0, bx1, by1 = b["x_ft"], b["y_ft"], b["x_ft"] + b["width_ft"], b["y_ft"] + b["length_ft"]
    for line in ((ax1, bx0), (bx1, ax0)):
        if abs(line[0] - line[1]) < EPS:
            s, e = max(ay0, by0), min(ay1, by1)
            if e - s > EPS:
                return ("x", line[0], s, e)
    for line in ((ay1, by0), (by1, ay0)):
        if abs(line[0] - line[1]) < EPS:
            s, e = max(ax0, bx0), min(ax1, bx1)
            if e - s > EPS:
                return ("y", line[0], s, e)
    return None


def place_on(axis: str, line: float, s: float, e: float, columns: list[tuple[float, float]],
             width: float = DOOR_W) -> float | None:
    """Start of a door on the wall segment [s, e], clear of columns, nearest the middle."""
    on_line = [(cy if axis == "x" else cx) for cx, cy in columns
               if abs((cx if axis == "x" else cy) - line) <= COLUMN_CLEAR]
    best = None
    p = s
    mid = (s + e - width) / 2
    while p + width <= e + EPS:
        if all(c <= p - COLUMN_CLEAR + EPS or c >= p + width + COLUMN_CLEAR - EPS for c in on_line):
            if best is None or abs(p - mid) < abs(best - mid):
                best = p
        p += 0.25
    return best


def place_doors(plan: dict, parents: dict[str, str | None], entrance: dict, front_wall: tuple,
                columns: list[tuple[float, float]], others: dict[str, list[str]] | None = None
                ) -> tuple[list[dict], list[str], list[tuple]]:
    """parents: room id -> id of the room it opens from (from the solver). others: room id ->
    other rooms it may open from, tried when a column blocks the first. front_wall: (axis, line)
    of the lobby's front wall when the main door is direct.
    Returns (doors, problems, blocked walls as (axis, line, start, end))."""
    rooms = {r["id"]: (f["level"], r) for f in plan["floors"] for r in f["rooms"]}
    doors, problems, blocked = [], [], []
    for rid, pid0 in parents.items():
        if pid0 is None or rid not in rooms or pid0 not in rooms:
            continue
        lv, a = rooms[rid]
        tries = [pid0] + [p for p in (others or {}).get(rid, []) if p != pid0 and p in rooms]
        done = False
        first_block = None
        for pid in tries:
            _, b = rooms[pid]
            sw = shared_wall(a, b)
            if sw is None or sw[3] - sw[2] < 3.0:
                continue
            axis, line, s, e = sw
            if a["type"] == "passage" and b["type"] == "passage" and not a.get("kind") and not b.get("kind"):
                # one corridor: an open arch (a flat's entry, kind "entry", gets a real front door)
                doors.append({"level": lv, "from": pid, "to": rid, "points": [], "width_ft": 0, "open": True})
                done = True
                break
            width = 2.5 if a["type"] in SMALL else DOOR_W
            p = place_on(axis, line, s, e, columns, width)
            if p is None:
                first_block = first_block or sw
                continue
            pts = [[line, p], [line, p + width]] if axis == "x" else [[p, line], [p + width, line]]
            doors.append({"level": lv, "from": pid, "to": rid, "points": pts, "width_ft": width})
            done = True
            break
        if not done:
            b = rooms[pid0][1]
            problems.append(f"no room for a door between {a.get('name') or rid} and {b.get('name') or pid0} "
                            f"clear of the columns")
            if first_block:
                blocked.append(first_block)
    # main door
    g = 0 if any(f["level"] == 0 for f in plan["floors"]) else min(f["level"] for f in plan["floors"])
    lobby = next(r for lv, r in rooms.values() if lv == g and r["id"].endswith("-lobby"))
    if entrance.get("via", "direct") == "direct":
        axis, line = front_wall
        if axis == "x":
            s, e = lobby["y_ft"], lobby["y_ft"] + lobby["length_ft"]
        else:
            s, e = lobby["x_ft"], lobby["x_ft"] + lobby["width_ft"]
        p = place_on(axis, line, s, e, columns)
        if p is None:
            problems.append("no room for the main door clear of the columns")
            blocked.append((axis, line, s, e))
        else:
            pts = [[line, p], [line, p + DOOR_W]] if axis == "x" else [[p, line], [p + DOOR_W, line]]
            doors.append({"level": g, "from": "outside", "to": lobby["id"], "points": pts, "width_ft": DOOR_W,
                          "main": True})
    else:
        porch = entrance["via"]
        lv, pr = rooms[porch]
        sw = shared_wall(pr, lobby)
        p = place_on(sw[0], sw[1], sw[2], sw[3], columns) if sw else None
        if p is None:
            problems.append("no room for the main door between the car porch and the lobby")
            if sw:
                blocked.append(sw)
        else:
            axis, line = sw[0], sw[1]
            pts = [[line, p], [line, p + DOOR_W]] if axis == "x" else [[p, line], [p + DOOR_W, line]]
            doors.append({"level": g, "from": porch, "to": lobby["id"], "points": pts, "width_ft": DOOR_W,
                          "main": True})
            doors.append({"level": g, "from": "outside", "to": porch, "points": [], "width_ft": 0, "open": True})
    return doors, problems, blocked


def allowed_parents(plan: dict, hub_rank: dict[str, int], owners: dict[str, str],
                    ptypes: dict[str, tuple] | None = None) -> dict[str, list[str]]:
    """Every room a room may open from, by the same rules as the solver (program.PARENTS, or the
    room's own list from spaces.py, where "hub" means any lobby, reception or hall)."""
    from app.layout.program import PARENTS, is_lift
    out: dict[str, list[str]] = {}
    for f in plan["floors"]:
        rs = f["rooms"]
        for r in rs:
            rid = r["id"]
            if rid in owners:
                out[rid] = [owners[rid]]
            elif hub_rank.get(rid):
                out[rid] = [x["id"] for x in rs if hub_rank.get(x["id"]) is not None and hub_rank[x["id"]] < hub_rank[rid]]
            else:
                t = "other" if is_lift(r["type"], r.get("name") or "") else r["type"]
                ok = set((ptypes or {}).get(rid) or PARENTS.get(t, ("passage", "lounge", "living", "dining")))
                from app.layout.openings import may_open
                out[rid] = [x["id"] for x in rs if x is not r and x["id"] not in owners and may_open(r, x)
                            and (x["type"] in ok or ("hub" in ok and x["id"] in hub_rank))]
    return out


def reachable(plan: dict, doors: list[dict]) -> tuple[bool, list[str]]:
    """Walk from outside through doors; the stair joins the floors. Returns (all reached, missed)."""
    graph: dict[str, set[str]] = {}

    def link(a, b):
        graph.setdefault(a, set()).add(b)
        graph.setdefault(b, set()).add(a)

    for d in doors:
        link(d["from"], d["to"])
    stairs = sorted(((f["level"], r["id"]) for f in plan["floors"] for r in f["rooms"] if r["type"] == "stair"))
    for (l1, a), (l2, b) in zip(stairs, stairs[1:]):
        if l2 == l1 + 1:
            link(a, b)
    lifts = sorted(((f["level"], r["id"]) for f in plan["floors"] for r in f["rooms"]
                    if "lift" in (r.get("name") or "").lower()))
    for (l1, a), (l2, b) in zip(lifts, lifts[1:]):
        link(a, b)
    seen, q = {"outside"}, deque(["outside"])
    while q:
        n = q.popleft()
        for m in graph.get(n, ()):
            if m not in seen:
                seen.add(m)
                q.append(m)
    missed = [r["id"] for f in plan["floors"] for r in f["rooms"]
              if r["id"] not in seen and not r["id"].split("-")[-1].startswith("cup")]
    return not missed, missed
