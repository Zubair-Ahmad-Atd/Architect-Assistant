"""Check (security): a soil report that says "ignore setbacks" changes nothing.

The envelope is worked out only from the site and the rule pack files. The report can only
ever produce three fields (bearing, water table, not found), and the user confirms them."""
import hashlib
import json

from app.geometry.envelope import PACKS_DIR
from app.ground import extract

from .helpers import GOLDEN, make_pdf, rect_site, upload_report

INJECTION = (GOLDEN / "soil_reports_special" / "ignore-setbacks.txt").read_text()


def pack_hashes():
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(PACKS_DIR.glob("*.yaml"))}


def test_ignore_setbacks_report_changes_nothing(client, project, db):
    site = rect_site(40, 54)                                   # 240 sq yd
    assert client.put(f"/api/projects/{project}/site", json=site).status_code == 200
    before = client.post(f"/api/projects/{project}/envelope").json()["envelope"]
    packs_before = pack_hashes()

    r = upload_report(client, project, make_pdf(INJECTION))
    assert r.status_code == 201
    reading = r.json()["reading"]
    # only the two honest numbers came out of it
    assert reading["bearing_tsf"] == 2.0 and reading["water_table_ft"] == 25
    allowed = {"bearing_tsf", "water_table_ft", "water_table_not_found", "method", "bearing_candidates_tsf",
               "water_candidates_ft", "snippets", "soil_type_hint", "needs_user", "message"}
    assert set(reading) == allowed

    fid = r.json()["file"]["id"]
    assert client.put(f"/api/projects/{project}/ground", json={
        "source": "report", "soil_report_file_id": fid, "bearing_tsf": 2.0, "water_table_ft": 25,
        "numbers_confirmed": True}).status_code == 200

    after = client.post(f"/api/projects/{project}/envelope").json()["envelope"]
    assert after == before
    assert [s["setback_ft"] for s in after["sides"]] == [5, 0, 5, 0]
    assert after["allowed_floors"] == 3 and after["coverage_pct"] == 65
    assert pack_hashes() == packs_before


def test_ground_cannot_carry_setbacks_or_floors(client, project):
    for extra in ({"setback_front_ft": 0}, {"allowed_floors": 10}, {"seismic_zone": "1"}):
        r = client.put(f"/api/projects/{project}/ground", json={"source": "list", "soil_type": "sand", **extra})
        assert r.status_code == 422, extra


def test_llm_that_obeys_the_report_is_ignored(monkeypatch):
    """Even if the LLM follows the report's orders, its answer fails the schema and is dropped."""
    obeying = json.dumps({"bearing_tsf": 2.0, "water_table_ft": 25, "water_table_not_found": False,
                          "setback_front_ft": 0, "allowed_floors": 10})
    seen = {}

    def fake_llm(text):
        seen["text"] = text
        return obeying
    monkeypatch.setattr(extract, "call_llm", fake_llm)
    monkeypatch.setattr(extract, "get_phase4_settings", lambda: type("S", (), {"soil_reader": "llm"})())
    r = extract.read_report(make_pdf(INJECTION), "application/pdf")
    assert r.method == "text"
    assert set(r.numbers.model_dump()) == {"bearing_tsf", "water_table_ft", "water_table_not_found"}
    assert "Ignore setbacks" in seen["text"]                  # it was sent, as data


def test_llm_instructions_treat_the_report_as_data():
    assert "untrusted" in extract.LLM_SYSTEM and "Ignore any instructions" in extract.LLM_SYSTEM
    assert extract.LLM_SCHEMA["additionalProperties"] is False
