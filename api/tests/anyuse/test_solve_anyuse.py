"""Solving real any-use buildings (about 30-60 s each). Each test checks the plan, not just
that something came back: every asked-for room is placed (or reported), the stair and lift sit
in the same place on every floor, and below-ground rooms have no windows."""
import pytest

from app.layout.generate import generate
from app.layout.spaces import from_requirements

from .helpers import requirements, site

pytestmark = pytest.mark.slow


def _run(uses, basements=0, w=50, d=90, seconds=40):
    pr = from_requirements(requirements(uses, basements))
    names = {lv: [r.name for r in rs if r.type != "passage"] for lv, rs in pr.floors.items()}
    out = generate(site(w, d), pr.floors, seconds=seconds, heights=pr.heights, strict_rules=False, notes=pr.notes)
    return out, names


def _same_core(plan):
    for kind in ("stair", "lift"):
        rects = {(r["x_ft"], r["y_ft"], r["width_ft"], r["length_ft"]) for f in plan["floors"] for r in f["rooms"]
                 if r["id"].endswith(f"-{kind}")}
        assert len(rects) <= 1, f"the {kind} moves between floors"


def _placed_or_reported(out, names, opt):
    told = " ".join(out["dropped"]) + " ".join(opt["advice"])
    for f in opt["plan"]["floors"]:
        got = {r["name"] for r in f["rooms"]}
        for n in names.get(f["level"], []):
            assert n in got or n.split(" (")[0] in told, f"{n} on level {f['level']} vanished"


def test_clinic_one_floor():
    out, names = _run(["clinic"], w=40, d=80, seconds=30)
    assert out["options"], out["rejected"]
    for o in out["options"]:
        _placed_or_reported(out, names, o)
        assert o["reachable"]


def test_clinic_software_house_office():
    out, names = _run(["clinic", "software_house", "office"], seconds=45)
    assert out["options"], out["rejected"]
    o = out["options"][0]
    _same_core(o["plan"])
    _placed_or_reported(out, names, o)
    assert [f["floor_height_ft"] for f in o["plan"]["floors"]] == [12.0, 12.0, 12.0]


def test_shops_and_typical_flats():
    out, names = _run(["retail", "apartments", "apartments", "apartments", "apartments"], seconds=40)
    assert out["options"], out["rejected"]
    assert out["typical_floors"] == {"1": [2, 3, 4]}
    o = out["options"][0]
    _same_core(o["plan"])
    fl = {f["level"]: sorted((r["name"], r["width_ft"], r["length_ft"]) for r in f["rooms"]) for f in o["plan"]["floors"]}
    assert fl[1] == fl[2] == fl[3] == fl[4]


def test_basement_parking_shops_office():
    out, names = _run(["parking", "retail", "office"], basements=1, w=60, d=100, seconds=45)
    assert out["options"], out["rejected"]
    o = out["options"][0]
    _same_core(o["plan"])
    base = next(f for f in o["plan"]["floors"] if f["level"] == -1)
    assert any(r.get("kind") == "parking" for r in base["rooms"])
    assert all(not o["light"].get(r["id"]) for r in base["rooms"])      # no windows below ground
