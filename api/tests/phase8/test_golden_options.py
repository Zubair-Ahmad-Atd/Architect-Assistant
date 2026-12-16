"""End of Phase 8 check 1: at least 18 of the 20 golden plots get 5 options in under 60 seconds,
and every saved option passes the rules checker.

The 20 plots are the golden set (tests/golden/good): their plot size, road and rooms per floor.
Each plot goes through the same code the worker runs (generate.py) with the 30 s solver limit.
"""
from app.rules.engine import check_plan
from app.rules.plan import Plan

from .helpers import JOB_S, all_options


def test_eighteen_of_twenty_get_five_options_in_time(golden):
    assert len(golden) == 20
    good = [g["name"] for g in golden if len(g["options"]) == 5 and g["elapsed"] < JOB_S]
    report = {g["name"]: (len(g["options"]), round(g["elapsed"], 1), [r["why"][:80] for r in g["rejected"]])
              for g in golden}
    assert len(good) >= 18, report


def test_every_run_under_the_job_limit(golden):
    assert all(g["elapsed"] < JOB_S for g in golden), {g["name"]: g["elapsed"] for g in golden}


def test_every_option_passes_the_checker(golden):
    n = 0
    for g, o in all_options(golden):
        plan = Plan.model_validate(o["plan"])
        rep = check_plan(plan, g["site"])          # checked again here, independently of the generator
        assert rep.passed, (g["name"], o["label"], rep.failed_rule_ids())
        assert o["check"]["passed"] is True
        n += 1
    assert n >= 90


def test_options_have_four_scores_and_a_cost(golden):
    for g, o in all_options(golden):
        assert set(o["scores"]) == {"area", "cost", "daylight", "privacy"}
        assert all(0 <= v <= 100 for v in o["scores"].values())
        assert o["cost_pkr"] > 1_000_000
        assert o["label"] in "ABCDE"


def test_options_are_different(golden):
    """The five options of a plot are five different plans, not one plan five times."""
    for g in golden:
        sigs = set()
        for o in g["options"]:
            sigs.add(tuple(sorted((f["level"], r["id"], r["x_ft"], r["y_ft"], r["width_ft"], r["length_ft"])
                                  for f in o["plan"]["floors"] for r in f["rooms"])))
        assert len(sigs) == len(g["options"]), g["name"]


def test_room_areas_within_ten_percent(golden):
    from app.layout.program import from_project  # noqa: F401  (targets come with each option)
    for g, o in all_options(golden):
        rooms = {r["id"]: r for f in o["plan"]["floors"] for r in f["rooms"]}
        # targets: every room that came from the golden plan keeps its id L<level>-<n>
        import json
        from .helpers import GOLDEN
        src = json.loads((GOLDEN / f"{g['name']}.json").read_text(encoding="utf-8"))
        for fl in src["floors"]:
            for i, r in enumerate(fl["rooms"]):
                rid = f"L{fl['level']}-{i + 1}"
                if rid not in rooms:
                    continue                    # dropped (reported in "dropped")
                a0 = r["width_ft"] * r["length_ft"]
                a = rooms[rid]["width_ft"] * rooms[rid]["length_ft"]
                assert abs(a - a0) <= 0.10 * a0 + 1e-6 or a >= 100 and a0 < 100, (g["name"], rid, a, a0)
