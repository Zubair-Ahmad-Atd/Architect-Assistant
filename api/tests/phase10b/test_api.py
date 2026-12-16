"""Phase 10B through the API (needs PostgreSQL and Redis): add a window, delete it with undo,
add a door; a refused edit is 422 with a plain reason and saves nothing."""
import pytest

try:  # same trick as conftest.py
    from phase9.helpers import load
except ImportError:
    from tests.phase9.helpers import load


@pytest.fixture
def project(client):
    s = load("e2e-240-40x54-G+1")
    pid = client.post("/api/projects", json={"name": "Phase 10B house"}).json()["id"]
    assert client.put(f"/api/projects/{pid}/site", json=s["site"]).status_code == 200
    assert client.put(f"/api/projects/{pid}/plan", json=s["plan"]).status_code == 200
    assert client.get(f"/api/projects/{pid}/drawing").status_code == 200
    return pid


def edit(client, pid, **kw):
    return client.post(f"/api/projects/{pid}/drawing/edit", json={"edit": kw})


def test_add_window_and_door_are_saved_and_undone(client, project):
    r = edit(client, project, op="add_window", level=0, x_ft=36.2, y_ft=28.0, width_ft=2)
    assert r.status_code == 200, r.text
    assert any(w["id"] == "W-u1" for w in r.json()["drawing"]["windows"]) and r.json()["can_undo"]
    saved = client.get(f"/api/projects/{project}/drawing").json()
    assert any(w["id"] == "W-u1" for w in saved["drawing"]["windows"])
    r = edit(client, project, op="add_door", level=0, x_ft=20.0, y_ft=17.0, width_ft=3)
    assert r.status_code == 200 and any(d["id"] == "D-u1" for d in r.json()["drawing"]["doors"])
    r = edit(client, project, op="undo")
    assert not any(d["id"] == "D-u1" for d in r.json()["drawing"]["doors"])


def test_refused_edit_is_422_and_changes_nothing(client, project):
    before = client.get(f"/api/projects/{project}/drawing").json()["drawing"]
    r = edit(client, project, op="delete_door", door_id="D-main")
    assert r.status_code == 422 and "main door" in r.text
    assert client.get(f"/api/projects/{project}/drawing").json()["drawing"] == before
