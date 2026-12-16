"""Check: side scores match the expected order on 10 hand-made sites.

Most sites use a 40 x 60 plot with north up (north_deg = 0):
    side 0 = bottom, faces S      side 1 = right, faces E
    side 2 = top,    faces N      side 3 = left,  faces W
"""
from app.site.models import Site
from app.site.score import score_site

RECT = {"mode": "rect", "width_ft": 40, "depth_ft": 60}
B = {"tag": "building", "neighbour_height_ft": 20, "gap_ft": 0}     # a normal neighbour


def scores(edges, plot=RECT, north=0):
    return score_site(Site.model_validate({"plot": plot, "edges": edges, "north_deg": north}))


def order(sides, what):
    """Side numbers from best to worst for one score."""
    return [s.index for s in sorted(sides, key=lambda s: -getattr(s, what))]


def test_01_park_side_has_the_best_view():
    s = scores([{"tag": "road", "road_width_ft": 30}, B, {"tag": "park"}, B])
    assert order(s, "view")[0] == 2


def test_02_road_side_has_the_best_access():
    s = scores([{"tag": "road", "road_width_ft": 30}, B, B, B])
    assert order(s, "access")[0] == 0
    assert s[0].access > max(x.access for x in s[1:])


def test_03_corner_plot_wider_road_better_access_but_noisier():
    s = scores([{"tag": "road", "road_width_ft": 60}, {"tag": "road", "road_width_ft": 20}, B, B])
    assert s[0].access > s[1].access
    assert s[0].noise < s[1].noise                       # noise score: higher = quieter


def test_04_mosque_side_is_less_quiet_than_a_neighbour():
    s = scores([{"tag": "road", "road_width_ft": 30}, {"tag": "mosque"}, B, B])
    assert s[1].noise < s[2].noise and s[1].noise < s[3].noise


def test_05_school_side_has_the_least_privacy():
    s = scores([{"tag": "park"}, {"tag": "school"}, B, {"tag": "open"}])
    assert order(s, "privacy")[-1] == 1


def test_06_west_side_gets_the_worst_sun_north_the_best():
    s = scores([{"tag": "open"}] * 4)
    assert [x.faces for x in s] == ["S", "E", "N", "W"]
    assert order(s, "sun")[0] == 2 and order(s, "sun")[-1] == 3


def test_07_turning_north_moves_the_sun_scores():
    # north points right (90): bottom faces E, right faces N, top faces W, left faces S
    s = scores([{"tag": "open"}] * 4, north=90)
    assert [x.faces for x in s] == ["E", "N", "W", "S"]
    assert order(s, "sun")[-1] == 2 and order(s, "sun")[0] == 1


def test_08_tall_close_neighbour_is_worse_than_low_far_one():
    tall_close = {"tag": "building", "neighbour_height_ft": 40, "gap_ft": 2}
    low_far = {"tag": "building", "neighbour_height_ft": 12, "gap_ft": 20}
    s = scores([{"tag": "road", "road_width_ft": 30}, tall_close, {"tag": "open"}, low_far])
    assert s[1].privacy < s[3].privacy
    assert s[1].view < s[3].view
    assert s[1].sun < s[3].sun                           # E would beat W, but the tall wall blocks it


def test_09_nala_side_worst_view_but_more_private_than_the_road():
    s = scores([{"tag": "road", "road_width_ft": 30}, B, {"tag": "nala"}, B])
    assert order(s, "view")[-1] == 2
    assert s[2].privacy > s[0].privacy


def test_10_l_shaped_corner_plot_road_mosque_nala():
    # 240 sq yd L: 45 x 54 with 15 x 18 cut at the back right. Sides:
    # 0 bottom S (road 40), 1 right E (road 30), 2 inner top N, 3 inner right E,
    # 4 top N (nala), 5 left W (mosque)
    plot = {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 45, "y_ft": 0}, {"x_ft": 45, "y_ft": 36},
        {"x_ft": 30, "y_ft": 36}, {"x_ft": 30, "y_ft": 54}, {"x_ft": 0, "y_ft": 54}]}
    edges = [
        {"tag": "road", "road_width_ft": 40, "is_front": True},
        {"tag": "road", "road_width_ft": 30},
        {"tag": "park"}, B, {"tag": "nala"}, {"tag": "mosque"},
    ]
    s = scores(edges, plot=plot)
    assert [x.faces for x in s] == ["S", "E", "N", "E", "N", "W"]
    assert order(s, "access")[:2] == [0, 1]
    assert order(s, "view")[0] == 2
    assert order(s, "view")[-1] == 4                     # nala
    assert s[5].noise < s[3].noise                       # mosque louder than a neighbour


def test_flags_lower_the_score():
    s = scores([{"tag": "open"}, {"tag": "open", "noisy": True, "privacy": True}, {"tag": "open"}, {"tag": "open"}])
    assert s[1].noise < s[0].noise and s[1].privacy < s[0].privacy


def test_drawing_direction_does_not_matter():
    clockwise = {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 0, "y_ft": 60}, {"x_ft": 40, "y_ft": 60}, {"x_ft": 40, "y_ft": 0}]}
    s = scores([{"tag": "open"}] * 4, plot=clockwise)
    assert [x.faces for x in s] == ["W", "N", "E", "S"]


def test_scores_stay_between_0_and_10():
    extreme = [
        {"tag": "road", "road_width_ft": 300, "noisy": True, "privacy": True, "level_diff_ft": 20},
        {"tag": "building", "neighbour_height_ft": 500, "gap_ft": 0, "noisy": True, "privacy": True},
        {"tag": "park", "level_diff_ft": -20},
        {"tag": "school", "neighbour_height_ft": 0, "gap_ft": 500},
    ]
    for side in scores(extreme):
        for c in ("access", "view", "privacy", "noise", "sun", "total"):
            assert 0 <= getattr(side, c) <= 10
