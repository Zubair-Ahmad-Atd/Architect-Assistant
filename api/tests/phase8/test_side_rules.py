"""Phase 8 step 2: side rules from the design, on small two-floor houses (8 s each).

road side    entrance and drawing room          park side      bedrooms
tight side   stair, toilets, store              mosque/school  bedrooms kept away
nala side    no doors                           Qibla          toilets never face it or back onto it
"""
import math

import pytest

from app.layout.context import build_context, qibla_bearing
from app.layout.generate import finish, fit_programme
from app.layout.model import FLAVOURS, LayoutModel
from app.site.models import Site
from app.structure.grid import side_scores_for

from .helpers import small_case

SECONDS = 8


def solve(site, floors, flavour=0):
    ctx = build_context(site)
    fit_programme(ctx, floors)
    sol = LayoutModel(ctx, floors, FLAVOURS[flavour]).solve(SECONDS)
    assert sol is not None
    st = Site.model_validate(site)
    return ctx, sol, finish(ctx, sol, FLAVOURS[flavour], "A", 0, None, st, side_scores_for(st))


def front_y(ctx):
    return ctx.box_ft[1]


def test_qibla_from_karachi():
    assert abs(qibla_bearing() - 267.7) < 0.5


@pytest.mark.parametrize("north,axis", [(0, "y"), (90, "x"), (180, "y"), (270, "x")])
def test_toilets_run_off_the_qibla(north, axis):
    site, floors = small_case(north=north)
    ctx = build_context(site)
    assert ctx.toilet_axes() == [axis]
    _, sol, o = solve(site, floors)
    for f in o["plan"]["floors"]:
        for r in f["rooms"]:
            if r["type"] in ("wc", "bath", "bath_wc") and r["width_ft"] != r["length_ft"]:
                long_axis = "x" if r["width_ft"] > r["length_ft"] else "y"
                assert long_axis == axis, (north, r)
    # the Qibla line is at least 45 degrees off the long axis
    th = math.radians(north + qibla_bearing())
    q = (math.sin(th), math.cos(th))
    a = (1, 0) if axis == "x" else (0, 1)
    assert abs(q[0] * a[0] + q[1] * a[1]) <= math.cos(math.radians(45)) + 1e-9


def test_road_side_gets_entrance_and_drawing_room():
    site, floors = small_case()
    ctx, sol, o = solve(site, floors)
    g = o["plan"]["floors"][0]
    drawing = next(r for r in g["rooms"] if r["type"] == "drawing")
    assert abs(drawing["y_ft"] - front_y(ctx)) < 1e-6           # on the front wall
    main = next(d for d in o["doors"] if d.get("main"))
    assert all(abs(p[1] - front_y(ctx)) < 1e-6 for p in main["points"])
    assert "bottom" in o["light"][drawing["id"]]


def test_park_side_gets_bedrooms():
    site, floors = small_case(tags={2: {"tag": "park"}})          # park behind the house
    ctx, sol, o = solve(site, floors, flavour=2)
    beds = [r for f in o["plan"]["floors"] for r in f["rooms"] if r["type"] == "bedroom"]
    on_park = [r for r in beds if "top" in o["light"][r["id"]]]
    assert on_park, [o["light"][r["id"]] for r in beds]


def test_mosque_side_keeps_bedrooms_away():
    site, floors = small_case(width=40, tags={2: {"tag": "mosque"}})
    ctx, sol, o = solve(site, floors)
    for lv, outline in o["outline"].items():
        top = outline[3]
        for f in o["plan"]["floors"]:
            if str(f["level"]) != lv:
                continue
            for r in f["rooms"]:
                if r["type"] == "bedroom":
                    assert r["y_ft"] + r["length_ft"] < top - 0.4, r
                    assert "top" not in o["light"][r["id"]]


def test_school_side_keeps_bedrooms_away():
    site, floors = small_case(width=40, tags={1: {"tag": "school"}})
    ctx, sol, o = solve(site, floors)
    for f in o["plan"]["floors"]:
        right = o["outline"][str(f["level"])][2]
        for r in f["rooms"]:
            if r["type"] == "bedroom":
                assert r["x_ft"] + r["width_ft"] < right - 0.4, r


def test_nala_side_gets_no_door():
    site, floors = small_case(width=40, tags={3: {"tag": "nala"}})
    ctx, sol, o = solve(site, floors)
    left = ctx.box_ft[0]
    for d in o["doors"]:
        if d["from"] == "outside" and d["points"]:
            assert not all(abs(p[0] - left) < 1e-6 for p in d["points"])
    assert ctx.sides["left"].tag == "nala" and ctx.front == "bottom"


def test_tight_side_gets_stair_and_toilets():
    """A tall neighbour close on the right makes it the weakest side. The stair (and a store, if
    any) needs no light, so it goes to that half on every floor. Toilets are pulled that way too,
    but they need a window or the airwell for air, so next to a blind wall they may stay where
    they can vent; they are not checked here."""
    site, floors = small_case(width=40, tags={1: {"tag": "building", "neighbour_height_ft": 40, "gap_ft": 0}})
    ctx, sol, o = solve(site, floors)
    assert ctx.weak == "right"
    mid = (ctx.box_ft[0] + ctx.box_ft[2]) / 2
    rooms = [r for f in o["plan"]["floors"] for r in f["rooms"]]
    core = [r for r in rooms if r["type"] in ("stair", "store")]
    assert core and all(r["x_ft"] + r["width_ft"] / 2 >= mid for r in core), [(r["id"], r["x_ft"]) for r in core]


def test_windows_only_where_allowed():
    """A neighbour's side with no gap gets no window; a road side always may."""
    site, floors = small_case()
    ctx, sol, o = solve(site, floors)
    for rid, sides in o["light"].items():
        for s in sides:
            if s == "airwell":
                continue
            sd = ctx.sides[s]
            if not sd.public:
                # the wall with the window is at least 3 ft from the plot line
                for f in o["plan"]["floors"]:
                    for r in f["rooms"]:
                        if r["id"] != rid:
                            continue
                        dist = {"left": r["x_ft"], "right": ctx.site.shape.corners[1][0] - (r["x_ft"] + r["width_ft"]),
                                "top": ctx.site.shape.corners[2][1] - (r["y_ft"] + r["length_ft"]),
                                "bottom": r["y_ft"]}[s]
                        assert dist >= 3 - 1e-6, (rid, s, dist)
