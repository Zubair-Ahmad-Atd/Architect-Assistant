"""Check: envelope area within 1 sq ft of a hand calculation on all 20 golden plots, and the
allowed floors match the rule pack.

The hand calculation does NOT use envelope.py. For a W x D plot with the road in front:
    buildable = (W - 2 x side) x (D - front - rear)
Setbacks by hand from karachi_sbca.yaml (KBTPR 25-2.1; the 240 sq yd row is ASSUMED):
    120 sq yd: front 3, rear 3, side 0        240 sq yd: front 5, rear 5, side 0
    400 sq yd: front 7, rear 7, side 5
Corner plot (second road on the right, 40 ft wide -> 8 ft corner cut, KBTPR 25-1.2.1(a)):
the cut line joins the points 8 ft from the corner along each road. It eats a triangle off the
buildable rectangle with both legs = 8 - side - front (if that is above 0):
    120 corner: 8 - 0 - 3 = 5  -> minus 5 x 5 / 2 = 12.5
    240 corner: 8 - 0 - 5 = 3  -> minus 3 x 3 / 2 = 4.5
    400 corner: 8 - 5 - 7 < 0  -> nothing
Allowed floors (height.house_max_storeys): up to 399 sq yd -> 3, 400 and up -> 2.
"""
import pytest

from app.geometry.envelope import compute_envelope
from app.geometry.plot import l_shape, rectangle
from app.site.models import Edge

from .helpers import golden_good

HAND_SETBACKS = {120: (3, 3, 0), 240: (5, 5, 0), 400: (7, 7, 5)}       # front, rear, side
HAND_FLOORS = {120: 3, 240: 3, 400: 2}
HAND_COVERAGE = {120: 70, 240: 65, 400: 65}                              # percent
HAND_FAR = {120: 2, 240: 1.75, 400: 1.3}
CHAMFER_40FT_ROAD = 8

GOLDEN = golden_good()


def hand_area(w, d, band, corner):
    f, r, s = HAND_SETBACKS[band]
    area = (w - 2 * s) * (d - f - r)
    if corner:
        leg = CHAMFER_40FT_ROAD - s - f
        if leg > 0:
            area -= leg * leg / 2
    return area


def edges_for(plot):
    road = plot["road_width_ft"]
    edges = [Edge(tag="road", road_width_ft=road, is_front=True), Edge(), Edge(), Edge()]
    if plot.get("corner"):
        edges[1] = Edge(tag="road", road_width_ft=40)
    return edges


def test_twenty_golden_plots():
    assert len(GOLDEN) == 20


@pytest.mark.parametrize("name,plan", GOLDEN, ids=[g[0] for g in GOLDEN])
def test_envelope_area_matches_hand_calculation(name, plan):
    p = plan["plot"]
    band = int(p["area_sqyd"])
    env = compute_envelope(rectangle(p["width_ft"], p["depth_ft"]), edges_for(p))
    expected = hand_area(p["width_ft"], p["depth_ft"], band, p.get("corner"))
    assert abs(env.buildable_area_sqft - expected) <= 1.0, f"{name}: {env.buildable_area_sqft} vs hand {expected}"


@pytest.mark.parametrize("name,plan", GOLDEN, ids=[g[0] for g in GOLDEN])
def test_allowed_floors_coverage_and_far_match_rule_pack(name, plan):
    p = plan["plot"]
    band = int(p["area_sqyd"])
    env = compute_envelope(rectangle(p["width_ft"], p["depth_ft"]), edges_for(p))
    assert env.allowed_floors == HAND_FLOORS[band]
    assert len(env.floors) == HAND_FLOORS[band]
    assert env.coverage.value == HAND_COVERAGE[band]
    assert env.far.value == HAND_FAR[band]
    # the golden plan itself fits inside what the envelope allows
    assert len(plan["floors"]) <= env.allowed_floors
    assert plan["footprint_sqft"] <= env.coverage_cap_sqft + 1e-6
    total = sum(f["covered_area_sqft"] for f in plan["floors"])
    assert total <= env.far_total_sqft + 1e-6
    # per-floor limits never go above the buildable area, coverage or what FAR has left
    left = env.far_total_sqft
    for f in env.floors:
        assert f.max_covered_sqft <= min(env.buildable_area_sqft, env.coverage_cap_sqft, left) + 1e-6
        left -= f.max_covered_sqft


def test_setbacks_per_side_on_a_corner_plot():
    env = compute_envelope(rectangle(20, 54), [Edge(tag="road", road_width_ft=40, is_front=True),
                                              Edge(tag="road", road_width_ft=40), Edge(), Edge()])
    roles = [(s.role, s.setback_ft) for s in env.sides]
    assert roles == [("front", 3), ("side", 0), ("rear", 3), ("side", 0)]
    assert [c.length_ft for c in env.chamfers] == [8]


# ---------------------------------------------------------------- more hand-worked plots
def test_nala_at_the_back_adds_its_extra_setback():
    # 120 sq yd, 20 x 54, nala at the rear: rear 3 + 5 (assumed nala extra) = 8
    # hand: 20 x (54 - 3 - 8) = 860
    env = compute_envelope(rectangle(20, 54), [Edge(tag="road", road_width_ft=30, is_front=True),
                                              Edge(), Edge(tag="nala"), Edge()])
    assert abs(env.buildable_area_sqft - 860) <= 1
    rear = env.sides[2]
    assert rear.setback_ft == 8 and "setback.nala.extra" in [p.id for p in rear.parts]
    assert "setback.nala.extra" in env.to_dict()["assumed"]


def test_nala_on_a_side_with_no_side_setback():
    # 240 sq yd 40 x 54, nala on the left: side 0 + 5 = 5. hand: (40 - 5) x (54 - 5 - 5) = 1540
    env = compute_envelope(rectangle(40, 54), [Edge(tag="road", road_width_ft=30, is_front=True),
                                              Edge(), Edge(), Edge(tag="nala")])
    assert abs(env.buildable_area_sqft - 1540) <= 1


def test_l_shaped_plot():
    # 45 x 54 with a 15 x 18 cut at the back right = 2160 sq ft = 240 sq yd. Front 5, both back
    # edges are rear (5 each), sides 0. Not a rectangle, so the 5 ft minimum applies (already 5).
    # hand: 2160 - 45x5 (front) - 30x5 (rear, left part) - 15x5 (rear, inner part) = 1710
    env = compute_envelope(l_shape(45, 54, 15, 18), [Edge(tag="road", road_width_ft=40, is_front=True)] + [Edge()] * 5)
    assert abs(env.buildable_area_sqft - 1710) <= 1
    assert [s.role for s in env.sides] == ["front", "side", "rear", "side", "rear", "side"]


def test_wide_road_corner_cut():
    # 400 sq yd 60 x 60, roads 60 ft front and right -> 10 ft cut. Front 7, side 5:
    # leg = 10 - 5 - 7 < 0, so the cut sits inside the setbacks. hand: 50 x 46 = 2300
    env = compute_envelope(rectangle(60, 60), [Edge(tag="road", road_width_ft=60, is_front=True),
                                              Edge(tag="road", road_width_ft=60), Edge(), Edge()])
    assert env.chamfers[0].length_ft == 10
    assert abs(env.buildable_area_sqft - 2300) <= 1


def test_no_front_marked_uses_the_widest_road():
    env = compute_envelope(rectangle(40, 54), [Edge(tag="road", road_width_ft=30), Edge(),
                                              Edge(tag="road", road_width_ft=60), Edge()])
    assert env.sides[2].role == "front" and env.sides[0].role == "rear"
    assert env.notes


def test_irregular_120_plot_gets_at_least_5_ft_front_and_rear():
    # trapezoid, 120.6 sq yd: front and rear go from 3 up to 5 (25-1.9.1), sides stay 0
    from app.geometry.plot import from_corners
    shape = from_corners([(0, 0), (22, 0), (20, 52), (0, 52)])
    env = compute_envelope(shape, [Edge(tag="road", road_width_ft=30, is_front=True), Edge(), Edge(), Edge()])
    assert [s.setback_ft for s in env.sides] == [5, 0, 5, 0]


def test_setbacks_that_swallow_the_plot_leave_nothing():
    # a 1000+ sq yd band would need 15 + 10; on a long thin plot nothing is left
    env = compute_envelope(rectangle(14, 700), [Edge(tag="road", road_width_ft=30, is_front=True), Edge(), Edge(), Edge()])
    assert env.buildable_area_sqft == 0
    assert all(f.max_covered_sqft == 0 for f in env.floors)
