"""Step 4: POST /api/projects/{id}/structure and GET. Login, ownership, 409 without a plan,
reads the saved plan / ground / services / brief, never changes them, saves only when asked."""
from .helpers import grid_plan, rect_site

PLAN = grid_plan([0, 12, 24, 36], [10, 24, 40, 55], 2, types={(1, 1): "stair"})


def setup(client, pid, plan=PLAN, floor_later=None):
    assert client.put(f"/api/projects/{pid}/site", json=rect_site(36, 60, tags={1: "nala"})).status_code == 200
    assert client.put(f"/api/projects/{pid}/plan", json=plan).status_code == 200
    r = client.put(f"/api/projects/{pid}/ground", json={"source": "list", "soil_type": "sand", "bearing_tsf": 1.5,
                                                      "water_table_ft": 9})
    assert r.status_code == 200, r.text
    assert client.put(f"/api/projects/{pid}/services", json={"overhead_tank_gal": 500, "solar_kw": 3}).status_code == 200
    if floor_later is not None:
        brief = {"household": {"members": 5, "cars": 1, "floor_later": floor_later},
                 "floors": [{"level": 0, "use": "family", "bedrooms": 2}, {"level": 1, "use": "family", "bedrooms": 3}]}
        assert client.put(f"/api/projects/{pid}/brief", json=brief).status_code == 200


def test_needs_login(make_client, project):
    anon = make_client()
    assert anon.post(f"/api/projects/{project}/structure", json={}).status_code == 401
    assert anon.get(f"/api/projects/{project}/structure").status_code == 401


def test_other_users_project_is_404(client, project, user_client):
    other, _ = user_client()
    setup(client, project)
    assert other.post(f"/api/projects/{project}/structure", json={}).status_code == 404
    assert other.get(f"/api/projects/{project}/structure").status_code == 404


def test_no_plan_is_409(client, project):
    r = client.post(f"/api/projects/{project}/structure", json={})
    assert r.status_code == 409 and "City rules" in r.json()["detail"]


def test_bad_plan_is_422(client, project):
    assert client.post(f"/api/projects/{project}/structure", json={"plan": {"floors": []}}).status_code == 422
    assert client.post(f"/api/projects/{project}/structure", json={"nonsense": 1}).status_code == 422
    bad = grid_plan([0, 12], [0, 12], 1)
    bad["floors"][0]["rooms"][0]["width_ft"] = float("nan")
    r = client.post(f"/api/projects/{project}/structure", content=str(bad).replace("'", '"').replace("nan", "NaN"),
                    headers={"Content-Type": "application/json"})
    assert r.status_code == 422


def test_uses_saved_plan_ground_services(client, project):
    setup(client, project)
    r = client.post(f"/api/projects/{project}/structure", json={})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["plan_source"] == "saved" and s["saved"] is False
    assert s["inputs"]["bearing_tsf"] == 1.5 and s["inputs"]["services"]["overhead_tank_gal"] == 500
    assert s["inputs"]["seismic_zone"] == "2B"
    assert s["notice"].startswith("PRELIMINARY ONLY")
    codes = {f["code"] for f in s["flags"]}
    assert {"earthquake", "wind", "basement_water"} <= codes
    assert s["grid"]["core"]["weakest_side"]["tag"] == "nala"
    assert len(s["columns"]) == 16
    # nothing saved yet
    assert client.get(f"/api/projects/{project}/structure").json()["structure"] is None


def test_plan_in_body_is_used_not_saved(client, project):
    setup(client, project)
    other = grid_plan([0, 14, 28], [10, 24, 38], 3)
    s = client.post(f"/api/projects/{project}/structure", json={"plan": other}).json()
    assert s["plan_source"] == "sent" and len(s["columns"]) == 9
    assert client.get(f"/api/projects/{project}/plan").json()["plan"]["floors"][0]["rooms"][0]["width_ft"] == 12


def test_save_and_get(client, project):
    setup(client, project)
    s = client.post(f"/api/projects/{project}/structure", json={"save": True}).json()
    assert s["saved"] is True
    g = client.get(f"/api/projects/{project}/structure").json()
    assert g["structure"]["columns"] == s["columns"] and g["notice"].startswith("PRELIMINARY ONLY")


def test_future_floor_from_brief_and_override(client, project):
    setup(client, project, floor_later=True)
    s = client.post(f"/api/projects/{project}/structure", json={}).json()
    assert s["inputs"]["future_floor"] is True and len(s["inputs"]["floors"]) == 3
    off = client.post(f"/api/projects/{project}/structure", json={"future_floor": False}).json()
    assert off["inputs"]["future_floor"] is False
    assert s["totals"]["base_kips"] > off["totals"]["base_kips"]


def test_inputs_are_not_changed(client, project):
    setup(client, project)
    before = client.get(f"/api/projects/{project}").json()
    keys = ("plan", "site", "ground", "services")
    snap = {k: client.get(f"/api/projects/{project}/{k}").json() for k in keys}
    client.post(f"/api/projects/{project}/structure", json={"save": True, "future_floor": True, "generator_on_roof": True})
    assert {k: client.get(f"/api/projects/{project}/{k}").json() for k in keys} == snap
    assert client.get(f"/api/projects/{project}").json()["name"] == before["name"]
