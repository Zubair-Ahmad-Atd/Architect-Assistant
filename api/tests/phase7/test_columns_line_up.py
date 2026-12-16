"""End-of-phase check 2b: columns line up on every floor (one grid, no column standing on a
slab with nothing below it), and every slab is fully carried by the columns."""
import pytest

from app.rules.plan import Plan
from app.structure.compute import future_floor_of
from app.structure.grid import build_grid, footprint
from app.structure.loads import _trib_rect

from .helpers import cases, random_plan

PLANS = [(c["name"], c["plan"], c["future_floor"]) for c in cases()] + \
        [(f"random-{s}", random_plan(s), s % 2 == 0) for s in range(80)]


@pytest.mark.parametrize("name,plan,later", PLANS, ids=[p[0] for p in PLANS])
def test_columns_line_up(name, plan, later):
    p = Plan.model_validate(plan)
    extra = future_floor_of(p) if later else None
    g = build_grid(p, extra_floor=extra)
    levels = g.levels
    xs, ys = set(g.xs), set(g.ys)
    by_level = {lv: {(c.x_ft, c.y_ft) for c in g.columns if lv in c.levels} for lv in levels}
    for c in g.columns:
        assert c.x_ft in xs and c.y_ft in ys                 # on the one grid
        assert c.levels == levels[: len(c.levels)]           # from the bottom, no gaps
    for lo, hi in zip(levels, levels[1:]):
        assert by_level[hi] <= by_level[lo], "a column upstairs has no column below it"
    # every floor's corners have a column under them
    floors = [f for f in p.floors if f.rooms] + ([extra] if extra else [])
    for f in floors:
        fp = footprint(f)
        for poly in getattr(fp, "geoms", [fp]):
            for x, y in list(poly.exterior.coords)[:-1]:
                assert any(abs(x - cx) <= 1.5 and abs(y - cy) <= 1.5 for cx, cy in by_level[f.level]), (f.level, x, y)


@pytest.mark.parametrize("name,plan,later", PLANS[:30], ids=[p[0] for p in PLANS[:30]])
def test_tributary_areas_cover_each_slab(name, plan, later):
    p = Plan.model_validate(plan)
    g = build_grid(p)
    floors = sorted([f for f in p.floors if f.rooms], key=lambda f: f.level)
    for f in floors:
        fp = footprint(f)
        here = [c for c in g.columns if f.level in c.levels]
        covered = sum(_trib_rect(g, c.ix, c.iy).intersection(fp).area for c in here)
        assert covered == pytest.approx(fp.area, rel=0.01)
