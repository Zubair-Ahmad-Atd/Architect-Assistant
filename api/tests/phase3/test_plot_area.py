"""Check: plot area within 1 sq ft of a hand calculation on all 20 golden plots, and on
L-shapes and other shapes worked out by hand."""
import json
import math
from pathlib import Path

import pytest

from app.geometry import plot as geo
from app.geometry.plot import PlotShapeError

from .plots import HAND_PLOTS

GOLDEN = sorted((Path(__file__).resolve().parents[1] / "golden" / "good").glob("*.json"))


def test_there_are_20_golden_plots():
    assert len(GOLDEN) == 20


@pytest.mark.parametrize("path", GOLDEN, ids=lambda p: p.stem)
def test_golden_area_three_ways(path):
    plot = json.loads(path.read_text(encoding="utf-8"))["plot"]
    w, d = plot["width_ft"], plot["depth_ft"]
    by_hand = w * d
    assert abs(by_hand - plot["area_sqyd"] * 9) <= 1, "golden file itself is off"

    rect = geo.rectangle(w, d)
    sides = geo.from_sides([w, d, w, d], [90, 90, 90, 90])
    corners = geo.from_corners([(0, 0), (w, 0), (w, d), (0, d)])
    for shape in (rect, sides, corners):
        assert abs(shape.area_sqft - by_hand) <= 1
        assert abs(shape.area_sqyd - plot["area_sqyd"]) <= 1 / 9


@pytest.mark.parametrize("path", GOLDEN, ids=lambda p: p.stem)
def test_golden_plot_as_l_shape(path):
    """Each golden plot with a quarter-by-quarter piece cut off the back corner."""
    plot = json.loads(path.read_text(encoding="utf-8"))["plot"]
    w, d = plot["width_ft"], plot["depth_ft"]
    cw, cd = w / 4, d / 4
    by_hand = w * d - cw * cd
    assert abs(geo.l_shape(w, d, cw, cd).area_sqft - by_hand) <= 1


@pytest.mark.parametrize("name,builder,args,by_hand", HAND_PLOTS, ids=[p[0] for p in HAND_PLOTS])
def test_hand_plots(name, builder, args, by_hand):
    shape = getattr(geo, builder)(*args)
    assert abs(shape.area_sqft - by_hand) <= 1, f"{name}: {shape.area_sqft} vs {by_hand}"


def test_l_shape_angles_and_sides():
    s = geo.l_shape(45, 54, 15, 18)
    assert [round(a) for a in s.angles_deg] == [90, 90, 90, 270, 90, 90]
    assert [round(x, 3) for x in s.side_lengths_ft] == [45, 36, 15, 18, 30, 54]
    assert round(s.perimeter_ft, 3) == 198


def test_moving_or_turning_does_not_change_area():
    base = [(0, 0), (45, 0), (45, 36), (30, 36), (30, 54), (0, 54)]
    a = math.radians(33)
    moved = [(x * math.cos(a) - y * math.sin(a) + 500, x * math.sin(a) + y * math.cos(a) - 300) for x, y in base]
    assert abs(geo.from_corners(moved).area_sqft - 2160) <= 1


def test_sides_must_close_within_a_tenth_of_a_foot():
    geo.from_sides([40, 54, 40, 54.09], [90, 90, 90, 90])          # 0.09 ft gap: fine
    with pytest.raises(PlotShapeError, match="do not meet"):
        geo.from_sides([40, 54, 40, 54.2], [90, 90, 90, 90])       # 0.2 ft gap: refused


def test_angles_must_add_up():
    with pytest.raises(PlotShapeError, match="add up to 350"):
        geo.from_sides([40, 54, 40, 54], [90, 90, 90, 80])


@pytest.mark.parametrize("points,words", [
    ([(0, 0), (10, 10), (10, 0), (0, 10)], "cross"),                  # bow tie
    ([(0, 0), (10, 0), (20, 0)], "on top of each other|no area"),    # flat
    ([(0, 0), (0.5, 0), (0.5, 10), (0, 10)], "at least 1 ft"),       # side under 1 ft
    ([(0, 0), (1200, 0), (1200, 10), (0, 10)], "at most 1000 ft"),  # side over 1,000 ft
    ([(0, 0), (10, 0)], "at least 3 corners"),
])
def test_bad_shapes_get_a_clear_message(points, words):
    with pytest.raises(PlotShapeError, match=words):
        geo.from_corners(points)


def test_51_corners_refused():
    pts = [(100 * math.cos(2 * math.pi * i / 51), 100 * math.sin(2 * math.pi * i / 51)) for i in range(51)]
    with pytest.raises(PlotShapeError, match="at most 50 corners"):
        geo.from_corners(pts)
