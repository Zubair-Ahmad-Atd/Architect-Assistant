"""Steps 4, 5 and 8: budget saved; style from a photo, tags shown and confirmed."""
import pytest

from .helpers import brief, png, upload_photo


def test_budget_is_saved_and_returned(client, plot240):
    b = brief([("family", 3, [])])
    b["budget_pkr"] = 35_000_000
    assert client.put(f"/api/projects/{plot240}/brief", json=b).status_code == 200
    got = client.get(f"/api/projects/{plot240}/brief").json()
    assert got["brief"]["budget_pkr"] == 35_000_000 and got["saved_at"]


@pytest.mark.parametrize("bad", [0, -5, 50_000, 10**12, "lots", 1.5e20])
def test_bad_budget_is_422(client, plot240, bad):
    b = brief([("family", 3, [])])
    b["budget_pkr"] = bad
    assert client.put(f"/api/projects/{plot240}/brief", json=b).status_code == 422


def test_photo_colours_with_no_key(client, plot240):
    pid = upload_photo(client, plot240, png((245, 245, 242), second=(140, 140, 140)))
    r = client.post(f"/api/projects/{plot240}/style/read", json={"file_id": pid})
    assert r.status_code == 200
    body = r.json()
    assert body["method"] == "colours" and body["tags"]["style"] is None
    assert set(body["tags"]["colours"]) == {"white", "grey"}
    assert "confirm" in body["message"]


def test_tags_from_photo_must_be_confirmed(client, plot240):
    pid = upload_photo(client, plot240, png())
    b = brief([("family", 3, [])])
    b["style"] = {"style": "modern", "colours": ["white"], "photo_file_id": pid, "tags_from_photo": True}
    r = client.put(f"/api/projects/{plot240}/brief", json=b)
    assert r.status_code == 422 and "confirm" in r.text
    b["style"]["tags_confirmed"] = True
    r = client.put(f"/api/projects/{plot240}/brief", json=b)
    assert r.status_code == 200 and r.json()["brief"]["style"]["photo_file_id"] == pid


def test_unknown_tags_are_422(client, plot240):
    b = brief([("family", 3, [])])
    b["style"] = {"style": "modern", "colours": ["sparkly"]}
    assert client.put(f"/api/projects/{plot240}/brief", json=b).status_code == 422


def test_a_soil_report_is_not_a_style_photo(client, plot240):
    r = client.post(f"/api/projects/{plot240}/style/read", json={"file_id": "not-a-uuid"})
    assert r.status_code == 404


def test_get_gives_options_and_a_starting_brief(client, plot240):
    r = client.get(f"/api/projects/{plot240}/brief").json()
    assert r["saved"] is False and r["brief"]["floors"][0]["extras"] == ["drawing", "dining"]
    assert set(r["options"]) >= {"uses", "extras", "materials", "colours", "styles", "max_floors"}
    assert r["rooms"]["floors"][0]["rooms"]


def test_preview_works_before_the_tags_are_confirmed(client, plot240):
    b = brief([("family", 3, [])])
    b["style"] = {"style": "modern", "colours": ["white"], "tags_from_photo": True}
    assert client.post(f"/api/projects/{plot240}/brief/rooms", json=b).status_code == 200
    assert client.put(f"/api/projects/{plot240}/brief", json=b).status_code == 422
