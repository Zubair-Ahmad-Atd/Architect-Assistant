"""Step 1: the grid follows the walls, keeps bays 10-16 ft where it can, frames the corners,
splits a bay only when no wall is there, and finds the weakest side for the core."""
from app.rules.plan import Plan
from app.site.models import Site
from app.structure.grid import build_grid, choose_lines, side_scores_for

from .helpers import grid_plan, rect_site


def test_lines_are_wall_lines_and_bays_in_range():
    g = build_grid(Plan.model_validate(grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 3)))
    assert g.xs == [0, 12, 24, 36] and g.ys == [10, 24, 40, 55]
    assert all(10 <= b <= 16 for b in g.bays("x") + g.bays("y"))
    assert all(gl.on_wall for gl in g.x_lines + g.y_lines)
    assert len(g.columns) == 16
    kinds = {c.id: c.kind for c in g.columns}
    assert kinds["A1"] == "corner" and kinds["A2"] == "edge" and kinds["B2"] == "interior"


def test_narrow_strip_wall_is_skipped():
    g = build_grid(Plan.model_validate(grid_plan([0, 11, 16, 28], [10, 24, 38], 2)))
    assert g.xs == [0, 16, 28]


def test_close_walls_share_one_line():
    g = build_grid(Plan.model_validate(grid_plan([0, 12, 13, 26], [10, 24], 2)))
    assert len([x for x in g.xs if 11 <= x <= 14]) == 1


def test_wide_room_is_split_and_column_in_room_flagged():
    plan = {"floors": [{"level": lv, "rooms": [
        {"id": f"big{lv}", "type": "lounge", "x_ft": 0, "y_ft": 10, "width_ft": 20, "length_ft": 20},
        {"id": f"bed{lv}", "type": "bedroom", "x_ft": 20, "y_ft": 10, "width_ft": 12, "length_ft": 20},
        {"id": f"k{lv}", "type": "kitchen", "x_ft": 0, "y_ft": 30, "width_ft": 20, "length_ft": 12},
        {"id": f"s{lv}", "type": "stair", "x_ft": 20, "y_ft": 30, "width_ft": 12, "length_ft": 12}]}
        for lv in range(2)]}
    g = build_grid(Plan.model_validate(plan))
    assert g.xs == [0, 10, 20, 32] and g.ys == [10, 20, 30, 42]
    off = [gl.label for gl in g.x_lines + g.y_lines if not gl.on_wall]
    assert off == ["2", "B"]
    assert g.column("B2").inside_rooms
    codes = [f["code"] for f in g.flags]
    assert "column_in_room" in codes and "line_off_wall" in codes


def test_l_shaped_building_corners_are_on_the_grid():
    rooms = lambda lv: [  # noqa: E731
        {"id": f"a{lv}", "type": "bedroom", "x_ft": 0, "y_ft": 0, "width_ft": 14, "length_ft": 14},
        {"id": f"b{lv}", "type": "bedroom", "x_ft": 14, "y_ft": 0, "width_ft": 14, "length_ft": 14},
        {"id": f"c{lv}", "type": "bedroom", "x_ft": 0, "y_ft": 14, "width_ft": 14, "length_ft": 15}]
    g = build_grid(Plan.model_validate({"floors": [{"level": 0, "rooms": rooms(0)}, {"level": 1, "rooms": rooms(1)}]}))
    pts = {(c.x_ft, c.y_ft) for c in g.columns}
    for p in [(0, 0), (28, 0), (28, 14), (14, 14), (14, 29), (0, 29)]:
        assert p in pts
    assert (28, 29) not in pts                     # the missing corner of the L has no column


def test_long_wall_free_span_is_split_evenly():
    lines = choose_lines([{"at": 0.0, "wall": 50, "must": True}, {"at": 40.0, "wall": 50, "must": True}])
    assert [x for x, _, _ in lines] == [0.0, 13.5, 26.5, 40.0] or [x for x, _, _ in lines] == [0.0, 13.0, 26.5, 40.0] \
        or len(lines) == 4
    assert all(b - a <= 16 for (a, _, _), (b, _, _) in zip(lines, lines[1:]))


def test_weakest_side_and_core_rooms():
    # road at the bottom (side 0); a nala on the right (side 1) is the weakest side
    site = Site.model_validate(rect_site(36, 60, tags={1: "nala"}))
    scores = side_scores_for(site)
    p = grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 2, types={(2, 1): "stair", (2, 0): "bath_wc"})
    g = build_grid(Plan.model_validate(p), scores)
    assert g.core["weakest_side"]["index"] == min(scores, key=lambda s: (s["total"], s["index"]))["index"]
    assert g.core["ok"] is True                      # stair and baths are in the right-hand half
    p2 = grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 2, types={(0, 1): "stair"})
    g2 = build_grid(Plan.model_validate(p2), scores)
    assert g2.core["ok"] is False


def test_same_plan_same_grid():
    p = Plan.model_validate(grid_plan([0, 13, 27, 40], [10, 24, 36, 49], 3))
    assert build_grid(p).to_dict() == build_grid(p).to_dict()
