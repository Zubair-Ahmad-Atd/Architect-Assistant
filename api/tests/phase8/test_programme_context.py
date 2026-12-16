"""Phase 8 step 1 inputs: the room programme and the plot context; and the migration chain."""
import re
from pathlib import Path

from shapely.geometry import Polygon

from app.brief.models import Brief
from app.brief.templates import room_list
from app.layout.context import build_context, largest_rect
from app.layout.program import from_brief_rooms, from_project, size_choices

from .helpers import site_for

API = Path(__file__).resolve().parents[2]


def test_brief_rooms_become_a_programme_with_a_lobby_and_attached_baths():
    b = Brief.model_validate({"household": {"members": 5, "cars": 1, "elderly": True},
                              "floors": [{"level": 0, "use": "family", "bedrooms": 2, "extras": ["drawing"]},
                                         {"level": 1, "use": "family", "bedrooms": 3}]})
    prog = from_brief_rooms(room_list(b))
    assert sorted(prog) == [0, 1]
    for lv, rooms in prog.items():
        assert rooms[0].type == "passage" and rooms[0].hub_rank == 0
        stair = [r for r in rooms if r.type == "stair"]
        assert len(stair) == 1 and stair[0].shared == "stair"
        lift = [r for r in rooms if r.shared == "lift"]
        assert len(lift) == 1                                  # elderly: lift space on every floor
        for bath in [r for r in rooms if r.type == "bath_wc"]:
            assert bath.owner, bath.name                       # every template bath belongs to a bedroom
    assert any(r.type == "porch" for r in prog[0])


def test_golden_project_becomes_a_programme():
    import json
    p = json.loads((API / "tests/golden/good/240-40x54-G+1-a.json").read_text())
    prog = from_project(p)
    assert [r.type for r in prog[0]][0] == "passage"
    assert any(r.type == "stair" for r in prog[1])
    baths = [r for r in prog[1] if r.type == "bath_wc"]
    assert all(b.owner for b in baths)


def test_size_choices_respect_kbtpr_minimums_and_ten_percent():
    from app.layout.program import Room
    for t, w, l, min_a, min_w in (("bedroom", 10, 10.5, 100, 8), ("kitchen", 7, 7.5, 50, 6), ("bath_wc", 5, 7, 35, 4.5),
                                  ("wc", 3.5, 4.5, 15, 3.5)):
        r = Room("r", 0, t, t, w, l)
        for a, b in size_choices(r, ["x", "y"], "bottom"):
            area = a * b / 4
            assert area >= min_a - 1e-6 and min(a, b) / 2 >= min_w - 1e-6
            assert area <= w * l * 1.1 + 1e-6


def test_largest_rectangle_in_an_l_shape():
    poly = Polygon([(0, 0), (40, 0), (40, 30), (20, 30), (20, 60), (0, 60)])
    x0, y0, x1, y1 = largest_rect(poly)
    assert (x1 - x0) * (y1 - y0) == 1200                     # 40 x 30 or 20 x 60


def test_box_sides_match_the_plot_sides():
    p = {"plot": {"width_ft": 40, "depth_ft": 54, "road_width_ft": 40, "corner": False}}
    site = site_for(p, tags={2: {"tag": "park"}, 3: {"tag": "mosque"}})
    ctx = build_context(site)
    assert ctx.front == "bottom"
    assert ctx.sides["bottom"].tag == "road" and ctx.sides["top"].tag == "park"
    assert ctx.sides["left"].tag == "mosque" and ctx.sides["right"].tag == "building"
    assert ctx.box_ft == (0.0, 5.0, 40.0, 49.0)                # 240 sq yd: front 5, rear 5, sides 0
    assert ctx.sides["top"].gap_ft == 5.0 and ctx.sides["left"].gap_ft == 0.0
    assert ctx.sides["top"].public and not ctx.sides["left"].public


def test_migration_chains_from_phase7():
    src = (API / "alembic/versions/p8_0001_layout.py").read_text()
    assert re.search(r'^revision = "p8_0001_layout"', src, re.M)
    assert re.search(r'^down_revision = "p7_0001_structure"', src, re.M)
    # Ask Alembic itself for the head, so older migration files in any style count
    # (alembic's own template writes `revision: str = '3f2a...'` with single quotes).
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    cfg = Config()
    cfg.set_main_option("script_location", str(API / "alembic"))
    # Phase 9 and later add migrations on top, so p8 only has to be in the one chain to the head
    sd = ScriptDirectory.from_config(cfg)
    assert len(sd.get_heads()) == 1
    assert "p8_0001_layout" in [r.revision for r in sd.walk_revisions()]
