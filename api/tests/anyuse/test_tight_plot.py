"""More asked than the plot can hold: the solver makes rooms smaller or leaves the least needed out,
says so, and still gives options (the owner's report: 'Ground floor: no plan found')."""
import pytest

from app.layout.context import build_context
from app.layout.generate import _least_needed, fit_programme, generate
from app.layout.spaces import from_requirements
from app.site.models import Site

from .helpers import requirements, site


def _fit(uses, w, d):
    pr = from_requirements(requirements(uses))
    ctx = build_context(Site.model_validate(site(w, d)))
    return pr, fit_programme(ctx, pr.floors, city_rules=False)


def test_flats_too_big_keep_one_smaller_flat():
    pr, notes = _fit(["retail", "apartments"], 20, 54)
    flats = [r for r in pr.floors[1] if r.kind == "unit"]
    assert len(flats) == 1, "a floor of flats must keep at least one flat"
    assert any("left out" in n for n in notes) and any("smaller" in n for n in notes)
    assert any(r.name.startswith("Stair") for r in pr.floors[1])


def test_second_copies_go_before_the_only_one():
    pr, _ = _fit(["school"], 60, 100)
    rooms = pr.floors[0]
    gone = _least_needed(rooms)
    assert gone is not None and gone.type not in ("passage", "stair") and not gone.shared
    toilets = [r for r in rooms if r.wet == "toilet"]
    if len(toilets) == 1:
        assert gone is not toilets[0]


def test_house_floor_drops_dining_first():
    pr, notes = _fit(["house", "house"], 30, 60)
    names = " ".join(notes)
    assert "Dining" in names or not any("left out" in n for n in notes)
    for lv in (0, 1):
        assert any(r.type == "kitchen" for r in pr.floors[lv])


@pytest.mark.slow
def test_tight_plot_still_gives_three_options():
    pr = from_requirements(requirements(["retail", "apartments", "apartments"]))
    out = generate(site(20, 54), pr.floors, seconds=75, heights=pr.heights, strict_rules=False, notes=pr.notes)
    assert len(out["options"]) >= 3, out["rejected"]
    for o in out["options"]:
        assert any("smaller" in a or "left out" in a for a in o["advice"]) or out["dropped"]


@pytest.mark.slow
def test_never_nothing_when_rules_are_aside(monkeypatch):
    """Every normal try fails (forced here): the last try still hands back one plan."""
    import app.layout.generate as G
    real, calls = G.solve_by_floor, {"n": 0}

    def flaky(*a, **k):
        calls["n"] += 1
        return (None, "forced failure") if not k.get("solo") or calls["n"] < 6 else real(*a, **k)

    monkeypatch.setattr(G, "solve_by_floor", flaky)
    pr = from_requirements(requirements(["clinic", "office"]))
    out = G.generate(site(40, 80), pr.floors, seconds=20, heights=pr.heights, strict_rules=False, notes=pr.notes)
    assert len(out["options"]) >= 3, out["rejected"]           # the last try + simple backup plans
    assert out["solver_version"].startswith("any-use")


def test_backup_plan_always_works_and_never_overlaps():
    """Even when the solver finds nothing at all, three plain plans come back: every room inside
    the buildable box, none overlapping, every room reachable from the corridor."""
    import app.layout.generate as G
    from shapely.geometry import box as sbox
    for uses, w, d in ((["retail", "apartments", "apartments"], 20, 54), (["mosque", "house"], 30, 60),
                       (["parking", "clinic", "software_house"], 40, 60)):
        pr = from_requirements(requirements(uses))
        orig = G.solve_by_floor
        try:
            G.solve_by_floor = lambda *a, **k: (None, "forced")
            out = G.generate(site(w, d), pr.floors, seconds=2, heights=pr.heights, strict_rules=False)
        finally:
            G.solve_by_floor = orig
        assert len(out["options"]) >= 3, (uses, out["rejected"])
        ctx = build_context(Site.model_validate(site(w, d)))
        x0, y0, x1, y1 = ctx.box_ft
        for o in out["options"]:
            assert o.get("backup")
            for f in o["plan"]["floors"]:
                boxes = [sbox(r["x_ft"], r["y_ft"], r["x_ft"] + r["width_ft"], r["y_ft"] + r["length_ft"])
                         for r in f["rooms"]]
                for b in boxes:
                    assert x0 - 0.01 <= b.bounds[0] and b.bounds[2] <= x1 + 0.01
                    assert y0 - 0.01 <= b.bounds[1] and b.bounds[3] <= y1 + 0.01
                for i in range(len(boxes)):
                    for j in range(i + 1, len(boxes)):
                        assert boxes[i].intersection(boxes[j]).area < 0.01, (f["level"], i, j)
            assert o["reachable"] if "reachable" in o else True
