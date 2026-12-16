"""Check (security): more than 50 corners, a side under 1 ft or over 1,000 ft, or an unknown
tag is refused with 422. Also: saving and loading a site, and the saved outline in PostGIS."""
import math

import pytest
from sqlalchemy import text

RECT = {"mode": "rect", "width_ft": 40, "depth_ft": 60}


def circle(n, r=100):
    return [{"x_ft": r * math.cos(2 * math.pi * i / n), "y_ft": r * math.sin(2 * math.pi * i / n)} for i in range(n)]


def messages(r):
    return " | ".join(d["msg"] for d in r.json()["detail"])


@pytest.fixture
def client(user_client):
    c, _ = user_client()
    return c


@pytest.fixture
def project(client):
    return client.post("/api/projects", json={"name": "Phase 3 plot"}).json()["id"]


BAD = {
    "51 corners": {"plot": {"mode": "corners", "corners": circle(51)}},
    "51 sides by length": {"plot": {"mode": "sides", "lengths_ft": [10] * 51, "angles_deg": [172.94] * 51}},
    "side 0.5 ft (corners)": {"plot": {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 0.5, "y_ft": 0}, {"x_ft": 0.5, "y_ft": 30}, {"x_ft": 0, "y_ft": 30}]}},
    "side 0.5 ft (sides)": {"plot": {"mode": "sides", "lengths_ft": [0.5, 30, 0.5, 30], "angles_deg": [90] * 4}},
    "side 0.5 ft (rect)": {"plot": {"mode": "rect", "width_ft": 0.5, "depth_ft": 30}},
    "side 1001 ft (corners)": {"plot": {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 1001, "y_ft": 0}, {"x_ft": 1001, "y_ft": 30}, {"x_ft": 0, "y_ft": 30}]}},
    "side 1001 ft (rect)": {"plot": {"mode": "rect", "width_ft": 1001, "depth_ft": 30}},
    "unknown tag": {"plot": RECT, "edges": [{"tag": "lake"}, {}, {}, {}]},
    "unknown key": {"plot": RECT, "edges": [{"tag": "road", "road_width_ft": 30, "colour": "red"}, {}, {}, {}]},
    "unknown object": {"plot": RECT, "objects": [{"kind": "well", "x_ft": 1, "y_ft": 1}]},
    "road without width": {"plot": RECT, "edges": [{"tag": "road"}, {}, {}, {}]},
    "wrong number of edges": {"plot": RECT, "edges": [{}, {}, {}]},
    "crossing outline": {"plot": {"mode": "corners", "corners": [
        {"x_ft": 0, "y_ft": 0}, {"x_ft": 40, "y_ft": 60}, {"x_ft": 40, "y_ft": 0}, {"x_ft": 0, "y_ft": 60}]}},
    "sides do not close": {"plot": {"mode": "sides", "lengths_ft": [40, 60, 40, 61], "angles_deg": [90] * 4}},
    "north 360": {"plot": RECT, "north_deg": 360},
    "unknown plot mode": {"plot": {"mode": "circle", "radius_ft": 20}},
}


@pytest.mark.parametrize("name", BAD)
def test_refused_with_422_on_check_and_save(client, project, name):
    for method, url in (("POST", "/api/site/check"), ("PUT", f"/api/projects/{project}/site")):
        r = client.request(method, url, json=BAD[name])
        assert r.status_code == 422, f"{name} via {method}: {r.status_code} {r.text}"
        assert messages(r)
    assert client.get(f"/api/projects/{project}/site").json()["site"] is None


def test_clear_messages(client):
    r = client.post("/api/site/check", json=BAD["crossing outline"])
    assert "cross" in messages(r)
    r = client.post("/api/site/check", json=BAD["side 0.5 ft (corners)"])
    assert "at least 1 ft" in messages(r)
    r = client.post("/api/site/check", json=BAD["51 corners"])
    assert "50" in messages(r)
    r = client.post("/api/site/check", json=BAD["unknown tag"])
    assert "road" in messages(r) and "park" in messages(r)        # lists the allowed tags


def test_exactly_50_corners_and_1000_ft_are_fine(client):
    assert client.post("/api/site/check", json={"plot": {"mode": "corners", "corners": circle(50)}}).status_code == 200
    r = client.post("/api/site/check", json={"plot": {"mode": "rect", "width_ft": 1000, "depth_ft": 1}})
    assert r.status_code == 200


def test_save_and_load_l_shaped_corner_plot(client, project, db):
    body = {
        "plot": {"mode": "sides", "lengths_ft": [45, 36, 15, 18, 30, 54], "angles_deg": [90, 90, 90, 270, 90, 90]},
        "edges": [{"tag": "road", "road_width_ft": 40, "is_front": True}, {"tag": "road", "road_width_ft": 30},
                  {"tag": "open"}, {"tag": "building", "neighbour_height_ft": 25, "gap_ft": 0},
                  {"tag": "nala"}, {"tag": "mosque", "noisy": True}],
        "north_deg": 15, "slope_pct": 2, "level_above_road_ft": 1.5,
        "objects": [{"kind": "tree", "x_ft": 10, "y_ft": 40, "action": "keep"},
                    {"kind": "electric_pole", "x_ft": 44, "y_ft": 1, "action": "remove"}],
    }
    r = client.put(f"/api/projects/{project}/site", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["shape"]["area_sqyd"] == 240
    assert len(out["scores"]["sides"]) == 6 and out["scores"]["best"]["access"] == 0

    again = client.get(f"/api/projects/{project}/site").json()
    assert again["site"] == out["site"] and again["scores"] == out["scores"]

    with db.connect() as c:
        area = c.scalar(text("select ST_Area(plot_polygon) from projects where id = :id"), {"id": project})
    assert abs(area - 2160) <= 1


def test_another_user_cannot_read_or_save_my_site(client, project, user_client):
    other, _ = user_client()
    assert other.get(f"/api/projects/{project}/site").status_code == 404
    assert other.put(f"/api/projects/{project}/site", json={"plot": RECT}).status_code == 404


def test_check_needs_login(make_client):
    assert make_client().post("/api/site/check", json={"plot": RECT}).status_code == 401
