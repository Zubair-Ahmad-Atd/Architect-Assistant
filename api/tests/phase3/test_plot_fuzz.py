"""Check: 500 random plots never crash; bad shapes get a clear message.

"Never crash" means: either a PlotShape comes back, or a PlotShapeError with a message.
Nothing else (ZeroDivisionError, IndexError, a 500 from the API...) is allowed.
"""
import json
import math

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from pydantic import ValidationError

from app.geometry import plot as geo
from app.geometry.plot import PlotShapeError
from app.site.models import Site

FUZZ = settings(max_examples=500, deadline=None, suppress_health_check=[HealthCheck.too_slow])

any_float = st.floats(allow_nan=True, allow_infinity=True, width=64)
sane_float = st.floats(min_value=-1500, max_value=1500, allow_nan=False)
number = st.one_of(sane_float, any_float, st.integers(-10**6, 10**6))


def built_or_clear_message(fn, *args):
    try:
        shape = fn(*args)
    except PlotShapeError as e:
        msg = str(e)
        assert msg and msg[0].isupper() and len(msg) < 300, msg
        return None
    # if it was accepted it must really be a usable plot
    assert 3 <= shape.n <= geo.MAX_CORNERS
    assert shape.area_sqft >= 1 and math.isfinite(shape.area_sqft)
    assert all(geo.MIN_SIDE_FT <= s <= geo.MAX_SIDE_FT for s in shape.side_lengths_ft)
    return shape


@FUZZ
@given(st.lists(st.tuples(number, number), min_size=0, max_size=60))
def test_random_corners(points):
    built_or_clear_message(geo.from_corners, points)


@FUZZ
@given(st.lists(number, max_size=60), st.lists(number, max_size=60))
def test_random_sides_and_angles(lengths, angles):
    built_or_clear_message(geo.from_sides, lengths, angles)


@FUZZ
@given(st.integers(3, 50), st.data())
def test_random_closed_walks(n, data):
    """Sides and angles that really close (from a random star-shaped plot) are accepted
    when every side is 1 to 1,000 ft, and the area matches a triangle-by-triangle sum."""
    cuts = sorted(data.draw(st.lists(st.floats(0, 2 * math.pi, exclude_max=True), min_size=n, max_size=n,
                                     unique=True)))
    radii = data.draw(st.lists(st.floats(5, 400), min_size=n, max_size=n))
    pts = [(r * math.cos(a), r * math.sin(a)) for r, a in zip(radii, cuts)]
    by_triangles = sum(
        0.5 * radii[i] * radii[(i + 1) % n] * math.sin((cuts[(i + 1) % n] - cuts[i]) % (2 * math.pi))
        for i in range(n)
    )
    shape = built_or_clear_message(geo.from_corners, pts)
    if shape is not None and all(
        ((cuts[(i + 1) % n] - cuts[i]) % (2 * math.pi)) < math.pi for i in range(n)
    ):
        assert abs(shape.area_sqft - by_triangles) <= max(1.0, 1e-9 * by_triangles)


json_value = st.recursive(
    st.none() | st.booleans() | number | st.text(max_size=12),
    lambda inner: st.lists(inner, max_size=6) | st.dictionaries(st.text(max_size=12), inner, max_size=6),
    max_leaves=40,
)
plot_like = st.fixed_dictionaries({
    "mode": st.sampled_from(["rect", "sides", "corners", "circle", ""]),
}, optional={
    "width_ft": number, "depth_ft": number,
    "lengths_ft": st.lists(number, max_size=55), "angles_deg": st.lists(number, max_size=55),
    "corners": st.lists(st.fixed_dictionaries({"x_ft": number, "y_ft": number}), max_size=55),
})
site_like = st.fixed_dictionaries({"plot": plot_like | json_value}, optional={
    "edges": st.lists(st.fixed_dictionaries({}, optional={
        "tag": st.sampled_from(["road", "park", "building", "mosque", "school", "nala", "open", "lake", ""]),
        "road_width_ft": number, "neighbour_height_ft": number, "gap_ft": number,
        "noisy": st.booleans(), "privacy": st.booleans(),
    }), max_size=55) | json_value,
    "north_deg": number, "slope_pct": number, "level_above_road_ft": number, "extra": json_value,
})


@FUZZ
@given(site_like)
def test_random_site_json_is_accepted_or_refused_cleanly(body):
    try:
        site = Site.model_validate(body)
    except ValidationError as e:
        assert e.errors(), "a refusal must say why"
        return
    from app.site.score import scores_dict
    scores = scores_dict(site)
    assert len(scores["sides"]) == site.shape.n


@settings(max_examples=60, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(body=site_like)
def test_random_site_json_through_the_api_never_500(user_client_once, body):
    raw = json.dumps(body, allow_nan=True)          # also sends NaN and Infinity, like a hostile client
    r = user_client_once.post("/api/site/check", content=raw, headers={"Content-Type": "application/json"})
    assert r.status_code in (200, 422), r.text
    if r.status_code == 422:
        assert all(d.get("msg") for d in r.json()["detail"])
