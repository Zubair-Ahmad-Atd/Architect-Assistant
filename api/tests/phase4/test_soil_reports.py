"""Check: numbers pulled from 10 sample soil reports match my hand reading; a report with no
numbers asks the user. The reports are turned into real PDFs and uploaded through the API.
Hand readings are in tests/golden/soil_reports/expected.json."""
import io
import json

import pytest

from app.ground import extract
from app.ground.extract import read_text

from .helpers import GOLDEN, make_pdf, upload_report

REPORTS = GOLDEN / "soil_reports"
EXPECTED = {k: v for k, v in json.loads((REPORTS / "expected.json").read_text()).items() if not k.startswith("_")}
SPECIAL = GOLDEN / "soil_reports_special"


def same(got, want):
    if want["water_table_ft"] is None:
        water_ok = got["water_table_ft"] is None
    else:
        water_ok = got["water_table_ft"] is not None and abs(got["water_table_ft"] - want["water_table_ft"]) <= 0.05
    return (got["bearing_tsf"] is not None and abs(got["bearing_tsf"] - want["bearing_tsf"]) <= 0.01
            and water_ok and got["water_table_not_found"] == want["water_table_not_found"])


def test_ten_reports():
    assert len(EXPECTED) == 10


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_text_reader_matches_hand_reading(name):
    got = read_text((REPORTS / name).read_text()).numbers.model_dump()
    assert same(got, EXPECTED[name]), f"{name}: {got}"


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_uploaded_pdf_matches_hand_reading(client, project, name):
    r = upload_report(client, project, make_pdf((REPORTS / name).read_text()), name=name.replace(".txt", ".pdf"))
    assert r.status_code == 201, r.text
    reading = r.json()["reading"]
    assert same(reading, EXPECTED[name]), f"{name}: {reading}"
    assert reading["needs_user"] is False
    assert reading["method"] == "text"


def test_report_with_no_numbers_asks_the_user(client, project):
    r = upload_report(client, project, make_pdf((SPECIAL / "no-numbers.txt").read_text()))
    reading = r.json()["reading"]
    assert reading["bearing_tsf"] is None and reading["water_table_ft"] is None
    assert reading["needs_user"] is True
    assert "type them" in reading["message"]


def test_photo_of_a_report_asks_the_user(client, project):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (60, 40), "white").save(buf, format="JPEG")
    r = upload_report(client, project, buf.getvalue(), name="report.jpg", mime="image/jpeg")
    assert r.status_code == 201, r.text
    reading = r.json()["reading"]
    assert reading["needs_user"] is True and "type" in reading["message"]


def test_saving_report_numbers_needs_confirmation(client, project):
    fid = upload_report(client, project, make_pdf((REPORTS / "01-dha-phase6-tsf.txt").read_text())).json()["file"]["id"]
    body = {"source": "report", "soil_report_file_id": fid, "bearing_tsf": 1.5, "water_table_ft": 12}
    r = client.put(f"/api/projects/{project}/ground", json=body)
    assert r.status_code == 422 and "confirm" in r.text
    r = client.put(f"/api/projects/{project}/ground", json={**body, "numbers_confirmed": True})
    assert r.status_code == 200, r.text
    g = r.json()
    assert g["ground"]["bearing_tsf"] == 1.5 and g["report_file"]["id"] == fid


def test_user_can_correct_a_number(client, project):
    fid = upload_report(client, project, make_pdf((REPORTS / "08-malir-range.txt").read_text())).json()["file"]["id"]
    r = client.put(f"/api/projects/{project}/ground", json={
        "source": "report", "soil_report_file_id": fid, "bearing_tsf": 1.35, "water_table_ft": 15,
        "numbers_confirmed": True})
    assert r.json()["ground"]["bearing_tsf"] == 1.35


# ---------------------------------------------------------------- optional LLM reader (mocked)
def test_llm_answer_is_used_when_it_matches_the_schema(monkeypatch):
    monkeypatch.setattr(extract, "call_llm", lambda text: '{"bearing_tsf": 1.6, "water_table_ft": 11, "water_table_not_found": false}')
    monkeypatch.setattr(extract, "get_phase4_settings", lambda: type("S", (), {"soil_reader": "llm"})())
    r = extract.read_report(make_pdf((REPORTS / "02-gulshan-kpa.txt").read_text()), "application/pdf")
    assert r.method == "llm" and r.numbers.bearing_tsf == 1.6


@pytest.mark.parametrize("bad", [
    "not json",
    '{"bearing_tsf": 500, "water_table_ft": 10, "water_table_not_found": false}',
    '{"bearing_tsf": 1.5, "water_table_ft": 10, "water_table_not_found": false, "front_setback_ft": 0}',
])
def test_bad_llm_answer_falls_back_to_the_text_reader(monkeypatch, bad):
    monkeypatch.setattr(extract, "call_llm", lambda text: bad)
    monkeypatch.setattr(extract, "get_phase4_settings", lambda: type("S", (), {"soil_reader": "llm"})())
    r = extract.read_report(make_pdf((REPORTS / "02-gulshan-kpa.txt").read_text()), "application/pdf")
    assert r.method == "text" and abs(r.numbers.bearing_tsf - 1.566) < 0.01


def test_llm_failure_never_breaks_the_upload(monkeypatch):
    def boom(text):
        raise ConnectionError("no network")
    monkeypatch.setattr(extract, "call_llm", boom)
    monkeypatch.setattr(extract, "get_phase4_settings", lambda: type("S", (), {"soil_reader": "llm"})())
    r = extract.read_report(make_pdf((REPORTS / "01-dha-phase6-tsf.txt").read_text()), "application/pdf")
    assert r.method == "text" and r.numbers.bearing_tsf == 1.5
