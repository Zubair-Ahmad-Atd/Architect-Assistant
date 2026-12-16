"""Step 2: create, list, open, update and delete projects; data checked by schema v1."""
import json
import uuid
from pathlib import Path

from sqlalchemy import text

GOLDEN = Path(__file__).resolve().parents[1] / "golden"
GOOD = json.loads((GOLDEN / "good" / "120-20x54-G+1-a.json").read_text(encoding="utf-8"))


def test_create_list_open_update_delete(user_client):
    c, _ = user_client()
    r = c.post("/api/projects", json={"name": "My house"})
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["name"] == "My house" and p["data"] is None and p["schema_version"] == 1
    pid = p["id"]

    assert [x["id"] for x in c.get("/api/projects").json()] == [pid]
    assert c.get(f"/api/projects/{pid}").json()["name"] == "My house"

    r = c.patch(f"/api/projects/{pid}", json={"name": "Renamed"})
    assert r.status_code == 200 and r.json()["name"] == "Renamed"

    r = c.patch(f"/api/projects/{pid}", json={"data": GOOD})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["plot"]["area_sqyd"] == 120
    assert r.json()["data"]["name"] == "Renamed"           # the project's name wins

    assert c.delete(f"/api/projects/{pid}").status_code == 204
    assert c.get(f"/api/projects/{pid}").status_code == 404
    assert c.get("/api/projects").json() == []


def test_create_with_good_golden_file(user_client):
    c, _ = user_client()
    r = c.post("/api/projects", json={"name": "Golden", "data": GOOD})
    assert r.status_code == 201, r.text
    assert r.json()["data"]["floors"][0]["level"] == 0


def test_bad_data_rejected(user_client):
    c, _ = user_client()
    for name in ("missing_plot.json", "wrong_type.json", "negative_value.json"):
        bad = json.loads((GOLDEN / "malformed" / name).read_text(encoding="utf-8"))
        r = c.post("/api/projects", json={"name": "Bad", "data": bad})
        assert r.status_code == 422, name
    assert c.get("/api/projects").json() == []                 # nothing half-saved


def test_unknown_field_rejected(user_client):
    c, _ = user_client()
    assert c.post("/api/projects", json={"name": "x", "owner_id": str(uuid.uuid4())}).status_code == 422
    assert c.post("/api/projects", json={"name": ""}).status_code == 422


def test_owner_comes_from_cookie_not_body(user_client, db):
    a, email_a = user_client()
    pid = a.post("/api/projects", json={"name": "A's"}).json()["id"]
    with db.connect() as conn:
        owner_email = conn.scalar(text(
            "select u.email from projects p join users u on u.id = p.owner_id where p.id = :id"), {"id": pid})
    assert owner_email == email_a


def test_plot_polygon_saved(user_client, db):
    c, _ = user_client()
    pid = c.post("/api/projects", json={"name": "Poly", "data": GOOD}).json()["id"]
    with db.connect() as conn:
        area = conn.scalar(text("select ST_Area(plot_polygon) from projects where id = :id"), {"id": pid})
    assert area == GOOD["plot"]["width_ft"] * GOOD["plot"]["depth_ft"]     # 20 x 54 = 1080 sq ft


def test_list_shows_only_my_projects(user_client):
    a, _ = user_client()
    b, _ = user_client()
    a.post("/api/projects", json={"name": "A1"})
    a.post("/api/projects", json={"name": "A2"})
    b.post("/api/projects", json={"name": "B1"})
    assert sorted(p["name"] for p in a.get("/api/projects").json()) == ["A1", "A2"]
    assert [p["name"] for p in b.get("/api/projects").json()] == ["B1"]


def test_project_survives_logout_and_login(make_client, user_client):
    """The demo, as a test: sign up, create, log out, log in, the project is still there."""
    from .helpers import login
    c, email = user_client()
    pid = c.post("/api/projects", json={"name": "Keep me"}).json()["id"]
    assert c.post("/api/auth/logout").status_code == 204
    assert c.get("/api/projects").status_code == 401
    assert login(c, email).status_code == 204
    assert [p["id"] for p in c.get("/api/projects").json()] == [pid]
