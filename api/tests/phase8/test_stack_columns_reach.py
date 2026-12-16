"""End of Phase 8 check 2: wet areas and stair line up on every floor; no column inside a room or
a doorway; every room can be reached. Checked on every option of all 20 golden plots, with code
written for the test (not the generator's own)."""
from collections import deque

from app.rules.plan import Plan
from app.structure.grid import build_grid

from .helpers import all_options, contains, rect, strictly_inside

TOILETS = {"wc", "bath", "bath_wc"}


def test_stair_is_the_same_on_every_floor(golden):
    for g, o in all_options(golden):
        floors = o["plan"]["floors"]
        if len(floors) < 2:
            continue
        stairs = [[rect(r) for r in f["rooms"] if r["type"] == "stair"] for f in floors]
        assert all(len(s) == 1 for s in stairs), (g["name"], o["label"])
        assert all(s == stairs[0] for s in stairs), (g["name"], o["label"], stairs)


def test_toilets_line_up(golden):
    """Every toilet sits on a drain stack, and the stack has a toilet on every floor that has toilets."""
    for g, o in all_options(golden):
        floors = o["plan"]["floors"]
        stacks = [s for s in o["stacks"] if s["kind"] == "toilet"]
        with_toilets = [f for f in floors if any(r["type"] in TOILETS for r in f["rooms"])]
        assert stacks, (g["name"], o["label"])
        for s in stacks:
            for f in with_toilets:
                assert any(r["type"] in TOILETS and contains(r, s["x_ft"], s["y_ft"]) for r in f["rooms"]), \
                    (g["name"], o["label"], f["level"], s)
        for f in floors:
            for r in f["rooms"]:
                if r["type"] in TOILETS:
                    assert any(contains(r, s["x_ft"], s["y_ft"]) for s in stacks), (g["name"], o["label"], r["id"])


def test_upper_toilets_sit_over_toilets(golden):
    """Seen floor by floor: each upper-floor toilet touches a toilet of the floor below at a stack."""
    for g, o in all_options(golden):
        floors = sorted(o["plan"]["floors"], key=lambda f: f["level"])
        for lower, upper in zip(floors, floors[1:]):
            for r in upper["rooms"]:
                if r["type"] not in TOILETS:
                    continue
                ok = any(contains(r, s["x_ft"], s["y_ft"]) and any(
                    q["type"] in TOILETS and contains(q, s["x_ft"], s["y_ft"]) for q in lower["rooms"])
                    for s in o["stacks"])
                assert ok, (g["name"], o["label"], r["id"])


def test_no_column_inside_a_room(golden):
    for g, o in all_options(golden):
        plan = Plan.model_validate(o["plan"])
        grid = build_grid(plan)                       # what the Phase 7 Structure step will use
        assert not [c.id for c in grid.columns if c.inside_rooms], (g["name"], o["label"])
        cols = [(c.x_ft, c.y_ft) for c in grid.columns]
        for f in o["plan"]["floors"]:
            for r in f["rooms"]:
                for x, y in cols:
                    assert not strictly_inside(r, x, y), (g["name"], o["label"], r["id"], (x, y))


def test_no_column_in_a_doorway(golden):
    for g, o in all_options(golden):
        grid = build_grid(Plan.model_validate(o["plan"]))
        cols = [(c.x_ft, c.y_ft) for c in grid.columns]
        for d in o["doors"]:
            if not d["points"]:
                continue
            (x1, y1), (x2, y2) = d["points"]
            for cx, cy in cols:
                if abs(x1 - x2) < 1e-6:          # door in a wall along y
                    hit = abs(cx - x1) < 0.375 and min(y1, y2) - 0.375 < cy < max(y1, y2) + 0.375
                else:
                    hit = abs(cy - y1) < 0.375 and min(x1, x2) - 0.375 < cx < max(x1, x2) + 0.375
                assert not hit, (g["name"], o["label"], d, (cx, cy))


def _on_shared_wall(a, b, pts) -> bool:
    (x1, y1), (x2, y2) = pts
    ax0, ay0, ax1, ay1 = rect(a)
    bx0, by0, bx1, by1 = rect(b)
    if abs(x1 - x2) < 1e-6:
        line = x1
        return ({round(line, 3)} <= {round(ax0, 3), round(ax1, 3)} and {round(line, 3)} <= {round(bx0, 3), round(bx1, 3)}
                and max(ay0, by0) - 1e-6 <= min(y1, y2) and max(y1, y2) <= min(ay1, by1) + 1e-6)
    line = y1
    return ({round(line, 3)} <= {round(ay0, 3), round(ay1, 3)} and {round(line, 3)} <= {round(by0, 3), round(by1, 3)}
            and max(ax0, bx0) - 1e-6 <= min(x1, x2) and max(x1, x2) <= min(ax1, bx1) + 1e-6)


def test_every_room_can_be_reached(golden):
    for g, o in all_options(golden):
        rooms = {r["id"]: (f["level"], r) for f in o["plan"]["floors"] for r in f["rooms"]}
        graph = {}
        for d in o["doors"]:
            a, b = d["from"], d["to"]
            if d["points"] and a in rooms and b in rooms:
                assert _on_shared_wall(rooms[a][1], rooms[b][1], d["points"]), (g["name"], o["label"], d)
            graph.setdefault(a, set()).add(b)
            graph.setdefault(b, set()).add(a)
        main = [d for d in o["doors"] if d.get("main")]
        assert len(main) == 1, (g["name"], o["label"])
        stairs = sorted((lv, rid) for rid, (lv, r) in rooms.items() if r["type"] == "stair")
        for (l1, a), (l2, b) in zip(stairs, stairs[1:]):
            graph.setdefault(a, set()).add(b)
            graph.setdefault(b, set()).add(a)
        seen, q = {"outside"}, deque(["outside"])
        while q:
            n = q.popleft()
            for m in graph.get(n, ()):
                if m not in seen:
                    seen.add(m)
                    q.append(m)
        missed = [rid for rid, (lv, r) in rooms.items() if rid not in seen and "-cup" not in rid]
        assert not missed, (g["name"], o["label"], missed)


def test_rooms_do_not_overlap_and_stay_in_the_setbacks(golden):
    from shapely.geometry import box
    from app.layout.context import build_context
    for g, o in all_options(golden):
        ctx = build_context(g["site"])
        bx = box(*ctx.box_ft).buffer(1e-6)
        for f in o["plan"]["floors"]:
            rs = [box(*rect(r)) for r in f["rooms"]]
            for i, a in enumerate(rs):
                assert bx.contains(a), (g["name"], o["label"], f["rooms"][i]["id"])
                for b in rs[i + 1:]:
                    assert a.intersection(b).area < 1e-6, (g["name"], o["label"])
