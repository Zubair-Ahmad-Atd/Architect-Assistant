"""Check at the end of Phase 5: no false flags on the 20 approved plans, and all 10 broken
plans caught by the right rule (and only that rule). Run straight through the engine and
through the API."""
import json

import pytest

from app.rules.engine import check_project

from .helpers import GOLDEN, golden

GOOD = golden("good")
BROKEN = golden("broken")


def test_set_sizes():
    assert len(GOOD) == 20 and len(BROKEN) == 10


@pytest.mark.parametrize("name,plan", GOOD, ids=[n for n, _ in GOOD])
def test_good_plan_has_no_flags(name, plan):
    rep = check_project(plan)
    assert rep.passed, [r.message() for r in rep.fails]
    assert len(rep.rows) >= 30          # it really checked things


@pytest.mark.parametrize("name,plan", BROKEN, ids=[n for n, _ in BROKEN])
def test_broken_plan_caught_by_right_rule(name, plan):
    rep = check_project(plan)
    assert rep.failed_rule_ids() == [plan["expected_violation"]]
    flag = rep.fails[0].to_dict()
    assert flag["clause"] and flag["message"] and flag["element"]["label"]


@pytest.mark.parametrize("name,plan", BROKEN, ids=[n for n, _ in BROKEN])
def test_broken_plan_through_api(client, name, plan):
    r = client.post("/api/check", json={"project": plan})
    assert r.status_code == 200
    body = r.json()
    assert body["passed"] is False
    assert body["failed_rules"] == [plan["expected_violation"]]
    assert body["results"][0]["status"] == "fail"            # flags come first


def test_good_plans_through_api(client):
    for name, plan in GOOD:
        body = client.post("/api/check", json={"project": plan}).json()
        assert body["passed"] is True, name


@pytest.mark.parametrize("path", sorted((GOLDEN / "malformed").glob("*.json")), ids=lambda p: p.name)
def test_malformed_is_refused_not_500(client, path):
    raw = path.read_text()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        r = client.post("/api/check", content=raw, headers={"Content-Type": "application/json"})
    else:
        r = client.post("/api/check", json={"project": data})
    assert r.status_code == 422
    assert raw[:40] not in r.text or len(raw) < 5            # the input is not echoed back
