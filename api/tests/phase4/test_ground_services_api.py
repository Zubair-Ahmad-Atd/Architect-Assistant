"""Ground and services steps through the API, and the seismic zone from the city."""
import pytest

from .helpers import make_pdf, upload_report


def test_empty_ground_shows_seismic_zone_and_soil_list(client, project):
    g = client.get(f"/api/projects/{project}/ground").json()
    assert g["ground"] is None
    assert g["city"] == "karachi" and g["seismic_zone"] == "2B"
    assert {s["key"] for s in g["soil_types"]} == {"rock", "gravel", "sand", "silt", "clay", "fill", "unknown"}


def test_save_soil_type_from_the_list(client, project):
    r = client.put(f"/api/projects/{project}/ground", json={"source": "list", "soil_type": "clay", "water_table_ft": 18})
    assert r.status_code == 200, r.text
    g = client.get(f"/api/projects/{project}/ground").json()["ground"]
    assert g["soil_type"] == "clay" and g["water_table_ft"] == 18 and g["seismic_zone"] == "2B"


BAD_GROUND = {
    "no soil type": {"source": "list"},
    "unknown soil": {"source": "list", "soil_type": "lava"},
    "negative water": {"source": "list", "soil_type": "sand", "water_table_ft": -3},
    "bearing 0": {"source": "list", "soil_type": "sand", "bearing_tsf": 0},
    "bearing 500": {"source": "list", "soil_type": "sand", "bearing_tsf": 500},
    "report without file": {"source": "report", "bearing_tsf": 1.5, "water_table_ft": 10, "numbers_confirmed": True},
    "report without bearing": {"source": "report", "soil_report_file_id": "x", "water_table_ft": 10, "numbers_confirmed": True},
    "both water and not found": {"source": "list", "soil_type": "sand", "water_table_ft": 5, "water_table_not_found": True},
}


@pytest.mark.parametrize("name", BAD_GROUND)
def test_bad_ground_is_422(client, project, name):
    r = client.put(f"/api/projects/{project}/ground", json=BAD_GROUND[name])
    assert r.status_code == 422, name


def test_report_from_another_project_is_refused(client, project):
    other = client.post("/api/projects", json={"name": "other"}).json()["id"]
    fid = upload_report(client, other, make_pdf("Allowable bearing capacity 1.5 tsf. Water table at 10 ft.")).json()["file"]["id"]
    r = client.put(f"/api/projects/{project}/ground", json={
        "source": "report", "soil_report_file_id": fid, "bearing_tsf": 1.5, "water_table_ft": 10, "numbers_confirmed": True})
    assert r.status_code == 422


def test_services_save_and_load(client, project):
    assert client.get(f"/api/projects/{project}/services").json()["services"] is None
    body = {"overhead_tank_gal": 1000, "underground_tank_gal": 3000, "boring": True, "boring_depth_ft": 120,
            "solar_kw": 10, "generator_kva": 25, "ups": True, "ups_kva": 3.5}
    r = client.put(f"/api/projects/{project}/services", json=body)
    assert r.status_code == 200, r.text
    got = client.get(f"/api/projects/{project}/services").json()
    assert got["services"] == body
    assert any("roof" in n for n in got["notes"])


BAD_SERVICES = {
    "negative tank": {"overhead_tank_gal": -1},
    "huge tank": {"overhead_tank_gal": 50_000},
    "fraction of a gallon": {"overhead_tank_gal": 10.5},
    "boring depth without boring": {"boring_depth_ft": 100},
    "ups size without ups": {"ups_kva": 2},
    "unknown field": {"swimming_pool": True},
    "solar text": {"solar_kw": "ten"},
}


@pytest.mark.parametrize("name", BAD_SERVICES)
def test_bad_services_are_422(client, project, name):
    assert client.put(f"/api/projects/{project}/services", json=BAD_SERVICES[name]).status_code == 422, name
