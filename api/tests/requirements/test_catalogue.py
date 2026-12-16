"""The use catalogue: at least 10 uses, each with spaces, machines and sane numbers."""
from app.requirements.catalogue import catalogue


def test_at_least_10_uses_plus_other():
    uses = catalogue()["uses"]
    real = [u for u in uses if u["key"] != "other"]
    assert len(real) >= 10
    assert uses[-1]["key"] == "other"
    assert len({u["key"] for u in uses}) == len(uses)


def test_the_uses_zubair_named_are_there():
    keys = {u["key"] for u in catalogue()["uses"]}
    assert {"parking", "software_house", "clinic", "house", "apartments"} <= keys


def test_every_use_has_its_own_spaces_and_machines():
    for u in catalogue()["uses"]:
        assert u["live_load_psf"] >= 40 and u["sqft_per_person"] > 0, u["key"]
        assert u["machines"], u["key"]
        if u["key"] == "other":
            continue
        assert len(u["spaces"]) >= 6, u["key"]
        assert any(s["on"] for s in u["spaces"]), u["key"]
        keys = [s["key"] for s in u["spaces"]]
        assert len(keys) == len(set(keys)), u["key"]
        for s in u["spaces"]:
            assert s["area_sqft"] > 0 and s["count"] >= 0 and s["name"], (u["key"], s)
        for m in u["machines"]:
            assert m["weight_kg"] >= 0 and m["power_kw"] >= 0, (u["key"], m)


def test_software_house_has_lead_room_cabin_and_meeting_room():
    sw = next(u for u in catalogue()["uses"] if u["key"] == "software_house")
    names = " ".join(s["name"].lower() for s in sw["spaces"])
    for word in ("lead", "cabin", "meeting", "server", "workstation" if "workstation" in names else "desk"):
        assert word in names


def test_migration_sits_on_phase9():
    from pathlib import Path
    src = (Path(__file__).resolve().parents[2] / "alembic" / "versions" / "rq_0001_requirements.py").read_text(encoding="utf-8")
    assert 'revision = "rq_0001_requirements"' in src and 'down_revision = "p9_0001_drawing_exports"' in src
    assert "add_column" in src and "drop_column" in src
