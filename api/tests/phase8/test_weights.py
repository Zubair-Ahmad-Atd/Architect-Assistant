"""End of Phase 8 check 3: changing the weights changes the order of the options as expected,
on 5 test cases (and on real generated options)."""
import pytest

from app.layout.score import DEFAULT_WEIGHTS, rank, total


def opt(label, area, cost, daylight, privacy):
    return {"label": label, "scores": {"area": area, "cost": cost, "daylight": daylight, "privacy": privacy}}


CASES = [
    # (options, weights, expected order)
    ([opt("A", 80, 40, 50, 50), opt("B", 40, 80, 50, 50)], {"area": 100, "cost": 0, "daylight": 0, "privacy": 0},
     ["A", "B"]),
    ([opt("A", 80, 40, 50, 50), opt("B", 40, 80, 50, 50)], {"area": 0, "cost": 100, "daylight": 0, "privacy": 0},
     ["B", "A"]),
    ([opt("A", 60, 60, 90, 20), opt("B", 60, 60, 20, 90), opt("C", 60, 60, 55, 55)],
     {"area": 0, "cost": 0, "daylight": 70, "privacy": 30}, ["A", "C", "B"]),
    ([opt("A", 60, 60, 90, 20), opt("B", 60, 60, 20, 90), opt("C", 60, 60, 55, 55)],
     {"area": 0, "cost": 0, "daylight": 30, "privacy": 70}, ["B", "C", "A"]),
    ([opt("A", 70, 70, 40, 40), opt("B", 50, 50, 70, 70), opt("C", 90, 20, 60, 60), opt("D", 30, 90, 50, 50),
      opt("E", 60, 60, 60, 60)],
     DEFAULT_WEIGHTS, ["E", "B", "C", "A", "D"]),          # B and C tie at 59: B first (label)
]


@pytest.mark.parametrize("options,weights,expected", CASES)
def test_order_follows_weights(options, weights, expected):
    assert [o["label"] for o in rank(options, weights)] == expected


def test_defaults_are_30_25_25_20():
    assert DEFAULT_WEIGHTS == {"area": 30, "cost": 25, "daylight": 25, "privacy": 20}
    assert total({"area": 100, "cost": 0, "daylight": 0, "privacy": 0}) == 30.0


def test_more_weight_on_a_score_never_moves_its_best_option_down():
    opts = CASES[4][0]
    for k in ("area", "cost", "daylight", "privacy"):
        best = max(opts, key=lambda o: o["scores"][k])["label"]
        before = [o["label"] for o in rank(opts)].index(best)
        after = [o["label"] for o in rank(opts, {**DEFAULT_WEIGHTS, k: 100})].index(best)
        assert after <= before, k


def test_real_options_follow_weights(golden):
    """On generated options: all weight on one score puts the option best at it first."""
    checked = 0
    for g in golden[:5]:
        opts = [{"label": o["label"], "scores": o["scores"]} for o in g["options"]]
        if len(opts) < 2:
            continue
        for k in ("area", "cost", "daylight", "privacy"):
            w = {c: (100 if c == k else 0) for c in DEFAULT_WEIGHTS}
            first = rank(opts, w)[0]
            assert first["scores"][k] == max(o["scores"][k] for o in opts), (g["name"], k)
        checked += 1
    assert checked == 5

