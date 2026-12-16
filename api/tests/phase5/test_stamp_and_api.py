"""Step 2 and 3: the project check route, saved reports, and the rule pack stamp on every
result. Also: no AI is used, and the same plan always gives the same answer."""
import hashlib
import shutil
from pathlib import Path

from app.geometry.envelope import PACKS_DIR
from app.rules import engine
from app.rules.engine import check_project, load_pack

from .helpers import good_layout, good_project, golden, move

MAIN = PACKS_DIR / "karachi_sbca.yaml"


# --------------------------------------------------------------------------- stamp
def test_stamp_names_pack_version_and_hash():
    st = load_pack().stamp
    assert st["pack"] == "karachi_sbca" and st["version"] == 1
    assert st["sha256"] == hashlib.sha256(MAIN.read_bytes()).hexdigest()
    assert st["label"].startswith("karachi_sbca v1 (")
    assert st["extras"]["pack"] == "karachi_site_extras"


def test_every_result_row_carries_the_pack_version():
    rep = check_project(golden("broken")[0][1]).to_dict()
    assert rep["rule_pack"]["label"]
    assert all(r["pack_version"] == rep["rule_pack"]["label"] for r in rep["results"])


def test_editing_the_pack_changes_the_stamp(tmp_path: Path):
    for f in PACKS_DIR.glob("*.yaml"):
        shutil.copy(f, tmp_path / f.name)
    before = load_pack(folder=tmp_path).stamp
    p = tmp_path / "karachi_sbca.yaml"
    p.write_text(p.read_text(encoding="utf-8").replace("value: 6\n    unit: ft\n    source: {clause: \"9-6.3\"",
                                                       "value: 7\n    unit: ft\n    source: {clause: \"9-6.3\""),
                 encoding="utf-8")
    after = load_pack(folder=tmp_path).stamp
    assert after["version"] == before["version"]              # nobody bumped the number...
    assert after["sha256"] != before["sha256"]                # ...but the stamp still changes
    assert after["label"] != before["label"]
    load_pack()                                               # back to the real pack for other tests


def test_no_ai_in_the_checker():
    folder = Path(engine.__file__).parent
    for f in folder.glob("*.py"):
        text = f.read_text(encoding="utf-8").lower()
        assert "anthropic" not in text and "openai" not in text, f.name


def test_same_plan_same_answer():
    p = golden("broken")[3][1]
    a, b = check_project(p).to_dict(), check_project(p).to_dict()
    a.pop("checked_at"), b.pop("checked_at")
    assert a == b


# --------------------------------------------------------------------------- routes
def test_nothing_to_check_is_409(client, project):
    r = client.post(f"/api/projects/{project}/check")
    assert r.status_code == 409


def test_check_saved_project_data(client, project):
    p = golden("broken")[0][1]
    p = {k: v for k, v in p.items() if k not in ("expected_violation", "broken_from", "what_is_wrong")}
    assert client.patch(f"/api/projects/{project}", json={"data": p}).status_code == 200
    body = client.post(f"/api/projects/{project}/check").json()
    assert body["plan_kind"] == "project_v1"
    assert body["failed_rules"] == [golden("broken")[0][1]["expected_violation"]]


def test_drawn_plan_needs_a_site(client, project):
    plan, _ = good_layout(240)
    r = client.post(f"/api/projects/{project}/check", json={"plan": plan})
    assert r.status_code == 409 and "plot" in r.json()["detail"]


def test_drawn_plan_check_save_and_reprint(client, project):
    plan, site = good_layout(240)
    assert client.put(f"/api/projects/{project}/site", json=site).status_code in (200, 204)
    # live check while drawing: not saved
    bad = client.post(f"/api/projects/{project}/check", json={"plan": move(plan, "a", dy=-2)}).json()
    assert bad["failed_rules"] == ["setback.front.200_399"] and "check_id" not in bad
    assert client.get(f"/api/projects/{project}/checks").json() == []
    # save the plan, then check the saved plan and store the report
    assert client.put(f"/api/projects/{project}/plan", json=plan).status_code == 200
    assert client.get(f"/api/projects/{project}/plan").json()["plan"]["floors"][0]["rooms"][0]["id"] == "a"
    saved = client.post(f"/api/projects/{project}/check", json={"save": True}).json()
    assert saved["passed"] is True and saved["plan_kind"] == "plan"
    listing = client.get(f"/api/projects/{project}/checks").json()
    assert len(listing) == 1 and listing[0]["id"] == saved["check_id"]
    assert listing[0]["pack_sha256"] == saved["rule_pack"]["sha256"]
    again = client.get(f"/api/projects/{project}/checks/{saved['check_id']}").json()
    assert again["results"] == saved["results"] and again["rule_pack"] == saved["rule_pack"]


def test_other_users_report_is_404(client, user_client, project):
    plan, site = good_layout(240)
    client.put(f"/api/projects/{project}/site", json=site)
    cid = client.post(f"/api/projects/{project}/check", json={"plan": plan, "save": True}).json()["check_id"]
    other, _ = user_client()
    assert other.get(f"/api/projects/{project}/checks/{cid}").status_code == 404
    mine = other.post("/api/projects", json={"name": "mine"}).json()["id"]
    assert other.get(f"/api/projects/{mine}/checks/{cid}").status_code == 404     # right id, wrong project


def test_check_needs_login(make_client):
    anon = make_client()
    assert anon.post("/api/check", json={"project": good_project(240)}).status_code == 401


def test_check_body_must_be_one_kind(client):
    plan, site = good_layout(240)
    assert client.post("/api/check", json={"plan": plan}).status_code == 422
    assert client.post("/api/check", json={"project": good_project(240), "plan": plan, "site": site}).status_code == 422
    assert client.post("/api/check", json={"plan": plan, "site": site}).status_code == 200


def test_bad_plan_body_is_422_not_500(client, project):
    plan, site = good_layout(240)
    client.put(f"/api/projects/{project}/site", json=site)
    plan["floors"][0]["rooms"][0]["x_ft"] = 1e9
    assert client.post(f"/api/projects/{project}/check", json={"plan": plan}).status_code == 422
    assert client.put(f"/api/projects/{project}/plan", json={"floors": []}).status_code == 422
    r = client.post(f"/api/projects/{project}/check", content=b'{"plan": {"floors": [{"level": 0, "rooms": [{"id": "a", "type": "bedroom", "x_ft": NaN, "y_ft": 0, "width_ft": 10, "length_ft": 10}]}]}}',
                    headers={"Content-Type": "application/json"})
    assert r.status_code == 422
