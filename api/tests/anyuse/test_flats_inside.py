"""Flats are planned inside (bedrooms, kitchen, bath, lounge), every room can be reached through a
door, and floor loads follow the use of each floor."""
import pytest

from app.layout.generate import generate
from app.layout.openings import build_drawing, reach_check
from app.layout.spaces import from_requirements
from app.structure.loads import live_psf

from .helpers import requirements, site


def test_live_load_by_use():
    from app.rules.plan import PlanFloor
    assert live_psf({"use": "software_house"}) > live_psf({"use": "house"}) == 40
    assert live_psf({"use": "warehouse"}) > 100
    assert live_psf(PlanFloor(level=1, rooms=[], use="retail")) == live_psf({"use": "retail"}) > 40
    assert live_psf({}) == live_psf(None) == 40


@pytest.mark.slow
def test_flats_have_rooms_doors_and_windows():
    pr = from_requirements(requirements(["retail", "apartments", "apartments"]))
    out = generate(site(50, 90), pr.floors, seconds=40, heights=pr.heights, strict_rules=False, notes=pr.notes)
    assert out["options"], out["rejected"]
    o = out["options"][0]
    upper = [f for f in o["plan"]["floors"] if f["level"] >= 1]
    inside = [r for f in upper for r in f["rooms"] if r.get("kind") in ("in_flat", "entry")]
    assert inside, "flats were left as empty blocks"
    names = " ".join(r["name"].lower() for r in inside)
    for word in ("bed", "kitchen", "bath"):
        assert word in names, f"no {word} inside the flats"
    for r in inside:
        assert r["width_ft"] > 0 and r["length_ft"] > 0
    hints = {k: v for k, v in o["parents"].items() if v}
    plan, dr = build_drawing(o["plan"], site(50, 90), None, hints=hints)
    ok, missed = reach_check(plan, dr)
    missed = [m for m in missed if "-pass" not in m]      # a left-over strip of passage may be closed off
    assert not missed, missed[:5]
    assert dr["doors"] and dr["windows"]
