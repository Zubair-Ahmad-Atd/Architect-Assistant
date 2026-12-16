"""Requirements routes: owner only, save and load, summary preview, rules only advise."""

PLOT_240 = {"plot": {"mode": "rect", "width_ft": 36, "depth_ft": 60},
            "edges": [{"tag": "road", "road_width_ft": 40, "is_front": True}, {}, {}, {}]}


def body(floors_above=3, basements=0, uses=None):
    uses = uses or {}
    return {"basements": basements, "floors_above": floors_above,
            "floors": [{"level": lv, "use": uses.get(lv)} for lv in range(-basements, floors_above)]}


def test_catalogue_needs_login(make_client, client):
    assert make_client().get("/api/requirements/catalogue").status_code == 401
    c = client.get("/api/requirements/catalogue").json()
    assert len(c["uses"]) >= 11


def test_blank_then_save_then_load(client, project):
    r = client.get(f"/api/projects/{project}/requirements").json()
    assert r["saved"] is False and r["requirements"]["floors_above"] == 1
    b = body(4, 1, {-1: "parking", 0: "retail", 1: "software_house", 2: "clinic", 3: "house"})
    b["floors"][2]["spaces"] = [{"key": "cabin", "name": "Manager cabin", "count": 3, "area_sqft": 100}]
    b["floors"][2]["people"] = {"regular": 40, "peak": 60}
    r = client.put(f"/api/projects/{project}/requirements", json=b)
    assert r.status_code == 200, r.text
    got = client.get(f"/api/projects/{project}/requirements").json()
    assert got["saved"] and got["saved_at"]
    assert [f["use"] for f in got["requirements"]["floors"]] == ["parking", "retail", "software_house", "clinic", "house"]
    assert got["summary"]["floors"][2]["net_sqft"] == 300


def test_city_rules_only_advise(client, project):
    assert client.put(f"/api/projects/{project}/site", json=PLOT_240).status_code == 200
    r = client.put(f"/api/projects/{project}/requirements", json=body(10))
    assert r.status_code == 200, r.text                      # 10 floors on 240 sq yd: saved anyway
    rules = r.json()["rules"]
    assert rules["known"] and rules["over"] and rules["rules_allow"] == 3
    assert r.json()["summary"]["floors"][0]["available_sqft"] > 0


def test_preview_does_not_save(client, project):
    r = client.post(f"/api/projects/{project}/requirements/summary", json=body(2, 0, {0: "parking"}))
    assert r.status_code == 200 and r.json()["saved"] is False
    assert client.get(f"/api/projects/{project}/requirements").json()["saved"] is False


def test_bad_input_is_422_not_500(client, project):
    bad_space = body(1)
    bad_space["floors"][0]["spaces"] = [{"name": "x", "count": -1, "area_sqft": 1}]
    for bad in (body(3) | {"floors": []}, {"floors_above": 0}, body(2, 0, {0: "nightclub"}), bad_space):
        assert client.put(f"/api/projects/{project}/requirements", json=bad).status_code == 422


def test_other_users_project_is_404(user_client, project):
    other, _ = user_client()
    assert other.get(f"/api/projects/{project}/requirements").status_code == 404
    assert other.put(f"/api/projects/{project}/requirements", json=body(1)).status_code == 404
