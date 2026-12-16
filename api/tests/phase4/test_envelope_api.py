"""Envelope through the API, and the per-floor polygons stored in PostGIS."""
from sqlalchemy import text

from .helpers import rect_site


def test_check_without_saving(client):
    r = client.post("/api/envelope/check", json=rect_site(20, 54, corner_road=40))
    assert r.status_code == 200, r.text
    env = r.json()["envelope"]
    assert env["buildable"]["area_sqft"] == 947.5
    assert env["allowed_floors"] == 3
    assert [f["max_covered_sqft"] for f in env["floors"]] == [756, 756, 648]
    assert env["signoff"]


def test_check_needs_login(make_client):
    assert make_client().post("/api/envelope/check", json=rect_site(20, 54)).status_code == 401


def test_bad_site_is_422(client):
    assert client.post("/api/envelope/check", json={"plot": {"mode": "rect", "width_ft": 0, "depth_ft": 5}}).status_code == 422


def test_needs_a_saved_site_first(client, project):
    assert client.get(f"/api/projects/{project}/envelope").json()["envelope"] is None
    assert client.post(f"/api/projects/{project}/envelope").status_code == 409


def test_stored_as_postgis_polygons_one_per_floor(client, project, db):
    client.put(f"/api/projects/{project}/site", json=rect_site(50, 72))          # 400 sq yd
    env = client.post(f"/api/projects/{project}/envelope").json()["envelope"]
    assert env["allowed_floors"] == 2
    with db.connect() as c:
        rows = c.execute(text(
            "select level, ST_Area(polygon), GeometryType(polygon), ST_SRID(polygon), max_covered_sqft "
            "from floor_envelopes where project_id = :p order by level"), {"p": project}).all()
    assert [r[0] for r in rows] == [0, 1]
    for level, area, kind, srid, cap in rows:
        assert abs(area - (50 - 10) * (72 - 14)) < 0.01 and kind == "MULTIPOLYGON" and srid == 0
    # buildable sits inside the plot outline
    with db.connect() as c:
        inside = c.execute(text(
            "select bool_and(ST_Covers(p.plot_polygon, f.polygon)) from floor_envelopes f "
            "join projects p on p.id = f.project_id where p.id = :p"), {"p": project}).scalar()
    assert inside
    assert client.get(f"/api/projects/{project}/envelope").json()["envelope"] == env


def test_recompute_replaces_old_rows(client, project, db):
    client.put(f"/api/projects/{project}/site", json=rect_site(50, 72))
    client.post(f"/api/projects/{project}/envelope")
    client.put(f"/api/projects/{project}/site", json=rect_site(20, 54))          # now 120 sq yd, 3 floors
    client.post(f"/api/projects/{project}/envelope")
    with db.connect() as c:
        n = c.execute(text("select count(*) from floor_envelopes where project_id = :p"), {"p": project}).scalar()
    assert n == 3
