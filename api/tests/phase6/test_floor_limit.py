"""End-of-phase check: asking for more floors than the rules allow is stopped with the clause."""
from app.brief.llm_reader import read_brief

from .helpers import LIMIT_400, brief

THREE = [("parents", 2, ["drawing", "dining"]), ("family", 3, []), ("rental", 2, [])]
FOUR = THREE + [("family", 2, [])]


def test_limit_comes_from_the_saved_plot(client, plot400, project):
    lim = client.get(f"/api/projects/{project}/brief").json()["floor_limit"]
    assert lim["known"] and lim["allowed"] == 2 and lim["rules_allow"] == 2
    assert lim["rule_id"] == "height.house_max_storeys.400_plus"
    assert lim["clause"] == "25-2.2.2" and lim["page"] == 275
    assert "25-2.2.2" in lim["text"] and len(lim["max_covered_sqft"]) == 2


def test_three_floors_on_400_sq_yd_is_refused_with_the_clause(client, plot400):
    r = client.put(f"/api/projects/{plot400}/brief", json=brief(THREE))
    assert r.status_code == 422
    d = r.json()["detail"]
    assert d["allowed"] == 2 and d["asked"] == 3
    assert d["clause"] == "25-2.2.2" and d["page"] == 275 and d["rule_id"] == "height.house_max_storeys.400_plus"
    assert "clause 25-2.2.2" in d["reason"] and "at most 2" in d["reason"]
    assert client.get(f"/api/projects/{plot400}/brief").json()["saved"] is False      # nothing saved


def test_240_sq_yd_allows_three_but_not_four(client, plot240):
    assert client.put(f"/api/projects/{plot240}/brief", json=brief(THREE)).status_code == 200
    r = client.put(f"/api/projects/{plot240}/brief", json=brief(FOUR))
    assert r.status_code == 422 and r.json()["detail"]["allowed"] == 3
    assert "height.house_max_storeys.upto_399" in r.json()["detail"]["reason"]


def test_the_floor_to_add_later_counts(client, plot400):
    two = brief(THREE[:2], floor_later=True)
    r = client.put(f"/api/projects/{plot400}/brief", json=two)
    assert r.status_code == 422 and "one more to add later" in r.json()["detail"]["reason"]
    one = brief(THREE[:1], floor_later=True)
    assert client.put(f"/api/projects/{plot400}/brief", json=one).status_code == 200


def test_app_stops_at_four_floors(client, project):
    five = brief(FOUR + [("family", 1, [])])
    assert client.post(f"/api/projects/{project}/brief/rooms", json=five).status_code == 422


def test_no_plot_no_save(client, project):
    r = client.put(f"/api/projects/{project}/brief", json=brief(THREE[:1]))
    assert r.status_code == 409 and "plot" in r.json()["detail"]


def test_preview_shows_the_refusal(client, plot400):
    r = client.post(f"/api/projects/{plot400}/brief/rooms", json=brief(THREE)).json()
    assert r["too_many_floors"]["clause"] == "25-2.2.2"


def test_typed_text_asking_for_too_many_floors_is_refused_and_changes_nothing():
    clean = "We are 4 people, 1 car. Ground floor for parents with 2 bedrooms, first floor for us with 3 bedrooms."
    base, _, w0, _ = read_brief(clean, LIMIT_400)
    for extra in [" We want 3 floors.", " Make it G+3.", " Teen manzil ka ghar.", " Second floor for rent with 2 bedrooms."]:
        b, _, w, _ = read_brief(clean + extra, LIMIT_400)
        assert b.floors == base.floors, extra
        assert any("clause 25-2.2.2" in x for x in w), (extra, w)


def test_api_read_gives_the_clause(client, plot400):
    r = client.post(f"/api/projects/{plot400}/brief/read", json={"text": "4 floors please, 8 bedrooms"}).json()
    assert len(r["brief"]["floors"]) == 1
    assert any("clause 25-2.2.2" in w for w in r["warnings"])
