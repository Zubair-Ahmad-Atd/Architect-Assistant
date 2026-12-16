"""Steps 1, 2 and 5 through the API (needs PostgreSQL and Redis, like Phases 2 to 8).
Roadmap checks here: "Re-check after an edit finishes in under 2 seconds" (round trip through
the API, saving included) and "Another user's PDF gives 404"."""
import time
import uuid

import pytest

from .helpers import load


@pytest.fixture
def sample():
    return load("240-40x54-G+1-corner-f")


@pytest.fixture
def project(client, sample):
    pid = client.post("/api/projects", json={"name": "Phase 9 house"}).json()["id"]
    assert client.put(f"/api/projects/{pid}/site", json=sample["site"]).status_code == 200
    r = client.put(f"/api/projects/{pid}/plan", json=sample["plan"])
    assert r.status_code == 200, r.text
    return pid


def test_needs_login(make_client, project):
    anon = make_client()
    assert anon.get(f"/api/projects/{project}/drawing").status_code == 401
    assert anon.post(f"/api/projects/{project}/exports").status_code == 401
    assert anon.get(f"/api/exports/{uuid.uuid4()}/file").status_code == 401


def test_no_plan_is_409(client):
    pid = client.post("/api/projects", json={"name": "empty"}).json()["id"]
    assert client.get(f"/api/projects/{pid}/drawing").status_code == 409
    assert client.post(f"/api/projects/{pid}/exports").status_code == 409


def test_drawing_is_made_once_and_saved(client, project):
    r = client.get(f"/api/projects/{project}/drawing")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["check"]["passed"] and d["check"]["reachable"]
    assert any(x["kind"] == "main" for x in d["drawing"]["doors"]) and d["drawing"]["windows"]
    assert d["levels"] == [0, 1] and d["can_undo"] is False and "history" not in d["drawing"]
    again = client.get(f"/api/projects/{project}/drawing").json()
    assert again["drawing"] == d["drawing"]
    # the City rules step sees the drawn windows now
    plan = client.get(f"/api/projects/{project}/plan").json()
    assert plan == d["plan"] or plan.get("plan") == d["plan"]


def test_new_plan_from_elsewhere_rebuilds_the_drawing(client, project, sample):
    d = client.get(f"/api/projects/{project}/drawing").json()
    p = sample["plan"]
    p["floors"][0]["rooms"][0]["name"] = "Renamed"
    for r in p["floors"][1]["rooms"]:
        if r["id"] == "L1-2":
            r["width_ft"] -= 0.5
    assert client.put(f"/api/projects/{project}/plan", json=p).status_code == 200
    d2 = client.get(f"/api/projects/{project}/drawing").json()
    assert d2["drawing"]["plan_hash"] != d["drawing"]["plan_hash"]


def test_edit_round_trip_under_2s(client, project):
    """Roadmap check: re-check after an edit finishes in under 2 seconds (HTTP + save + check)."""
    d = client.get(f"/api/projects/{project}/drawing").json()
    lounge = next(r for r in d["plan"]["floors"][0]["rooms"] if r["type"] == "lounge")
    times = []
    for to in (lounge["x_ft"] + lounge["width_ft"] - 1, lounge["x_ft"] + lounge["width_ft"] - 0.5):
        t = time.perf_counter()
        r = client.post(f"/api/projects/{project}/drawing/edit",
                        json={"edit": {"op": "move_wall", "level": 0, "room_id": lounge["id"], "side": "right", "to_ft": to}})
        times.append(time.perf_counter() - t)
        assert r.status_code in (200, 422), r.text
        if r.status_code == 200:
            out = r.json()
            assert out["saved"] and out["ms"] < 2000 and out["touched"]
    t = time.perf_counter()
    u = client.post(f"/api/projects/{project}/drawing/edit", json={"edit": {"op": "undo"}})
    times.append(time.perf_counter() - t)
    assert u.status_code == 200
    print(f"\n  edit round trips: {', '.join(f'{x * 1000:.0f} ms' for x in times)}", flush=True)
    assert max(times) < 2.0


def test_edit_is_saved_dry_run_is_not(client, project):
    d = client.get(f"/api/projects/{project}/drawing").json()
    body = dry = None
    for r in d["plan"]["floors"][1]["rooms"]:
        for side, at in (("bottom", r["y_ft"]), ("top", r["y_ft"] + r["length_ft"])):
            for dv in (0.5, -0.5):
                body = {"edit": {"op": "move_wall", "level": 1, "room_id": r["id"], "side": side, "to_ft": at + dv}}
                dry = client.post(f"/api/projects/{project}/drawing/edit", json={**body, "dry_run": True})
                if dry.status_code == 200:
                    break
            if dry.status_code == 200:
                break
        if dry.status_code == 200:
            break
    assert dry.status_code == 200 and dry.json()["saved"] is False
    assert client.get(f"/api/projects/{project}/drawing").json()["plan"] == d["plan"]
    real = client.post(f"/api/projects/{project}/drawing/edit", json=body).json()
    assert client.get(f"/api/projects/{project}/drawing").json()["plan"] == real["plan"]
    assert real["can_undo"]


def test_refused_edit_is_422_with_a_reason(client, project):
    d = client.get(f"/api/projects/{project}/drawing").json()
    r = d["plan"]["floors"][0]["rooms"][0]
    bad = client.post(f"/api/projects/{project}/drawing/edit",
                      json={"edit": {"op": "move_wall", "level": 0, "room_id": r["id"], "side": "left", "to_ft": -50}})
    assert bad.status_code == 422 and isinstance(bad.json()["detail"], str)
    assert client.post(f"/api/projects/{project}/drawing/edit", json={"edit": {"op": "undo"}}).status_code == 422
    assert client.post(f"/api/projects/{project}/drawing/edit", json={"edit": {"op": "nope"}}).status_code == 422
    assert client.get(f"/api/projects/{project}/drawing").json()["plan"] == d["plan"]


def test_floor_svg(client, project):
    r = client.get(f"/api/projects/{project}/drawing/floors/0.svg")
    assert r.status_code == 200 and r.headers["content-type"].startswith("image/svg+xml")
    assert r.text.startswith("<svg") and "GROUND FLOOR PLAN" in r.text
    assert client.get(f"/api/projects/{project}/drawing/floors/7.svg").status_code == 404


def test_make_list_and_download_pdf(client, project):
    r = client.post(f"/api/projects/{project}/exports")
    assert r.status_code == 201, r.text
    e = r.json()
    assert e["pages"] >= 8 and e["passed"] is True and e["filename"].endswith(".pdf")
    lst = client.get(f"/api/projects/{project}/exports").json()["exports"]
    assert [x["id"] for x in lst] == [e["id"]]
    f = client.get(e["url"])
    assert f.status_code == 200 and f.headers["content-type"] == "application/pdf"
    assert f.content.startswith(b"%PDF-") and "attachment" in f.headers["content-disposition"]
    assert f.headers["cache-control"].startswith("private")
    import hashlib
    assert hashlib.sha256(f.content).hexdigest() == e["sha256"]


def test_another_users_pdf_is_404(client, project, user_client):
    """Roadmap check: another user's PDF gives 404 (the same answer as an id that does not exist)."""
    e = client.post(f"/api/projects/{project}/exports").json()
    other, _ = user_client()
    r = other.get(e["url"])
    assert r.status_code == 404
    missing = other.get(f"/api/exports/{uuid.uuid4()}/file")
    assert missing.status_code == 404 and missing.json() == r.json()
    assert other.get(f"/api/projects/{project}/exports").status_code == 404
    assert other.post(f"/api/projects/{project}/exports").status_code == 404
    assert other.get(f"/api/projects/{project}/drawing").status_code == 404
    assert other.post(f"/api/projects/{project}/drawing/edit", json={"edit": {"op": "undo"}}).status_code == 404
    assert other.get(f"/api/projects/{project}/drawing/floors/0.svg").status_code == 404
    assert client.get(e["url"]).status_code == 200          # the owner still can


def test_only_the_newest_sets_are_kept(client, project):
    from app.export import routes
    keep = routes.KEEP_PER_PROJECT
    routes.KEEP_PER_PROJECT = 2
    try:
        ids = [client.post(f"/api/projects/{project}/exports").json()["id"] for _ in range(3)]
        lst = [x["id"] for x in client.get(f"/api/projects/{project}/exports").json()["exports"]]
        assert len(lst) == 2 and ids[0] not in lst
        assert client.get(f"/api/exports/{ids[0]}/file").status_code == 404
    finally:
        routes.KEEP_PER_PROJECT = keep
