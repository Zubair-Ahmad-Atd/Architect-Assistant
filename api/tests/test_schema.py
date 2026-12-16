import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.schemas.project import Project

GOLDEN = Path(__file__).resolve().parent / "golden"
VALID = sorted((GOLDEN / "good").glob("*.json")) + sorted((GOLDEN / "broken").glob("*.json"))
MALFORMED = sorted((GOLDEN / "malformed").glob("*.json"))

# where each malformed file must fail (so it fails for the right reason)
EXPECTED_LOC = {
    "missing_plot.json": ("plot",),
    "wrong_type.json": ("plot", "area_sqyd"),
    "negative_value.json": ("setbacks_ft", "front"),
}


def test_golden_counts():
    assert len(VALID) == 30
    assert len(MALFORMED) == 5


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_valid_files_accepted(path):
    Project.model_validate_json(path.read_text(encoding="utf-8"))


@pytest.mark.parametrize("path", MALFORMED, ids=lambda p: p.name)
def test_malformed_files_rejected(path):
    with pytest.raises(ValidationError) as err:
        Project.model_validate_json(path.read_text(encoding="utf-8"))
    loc = EXPECTED_LOC.get(path.name)
    if loc:
        assert any(e["loc"][: len(loc)] == loc for e in err.value.errors()), err.value.errors()


def test_unknown_field_rejected():
    data = json.loads((GOLDEN / "good").glob("*.json").__next__().read_text(encoding="utf-8"))
    data["surprise"] = 1
    with pytest.raises(ValidationError):
        Project.model_validate(data)


def test_wrong_version_rejected():
    data = json.loads(VALID[0].read_text(encoding="utf-8"))
    data["schema_version"] = 2
    with pytest.raises(ValidationError):
        Project.model_validate(data)


def test_optional_groups_accepted():
    data = json.loads(VALID[0].read_text(encoding="utf-8"))
    data.update(
        ground={"soil_type": "clay", "bearing_tsf": 1.5, "water_table_ft": 25, "seismic_zone": "2B"},
        needs={"family_members": 6, "elderly": True, "cars": 1, "bedrooms": 3, "extra_rooms": ["prayer"]},
        budget_style={"budget_pkr": 9000000, "style": "modern"},
        services={"overhead_tank_gal": 500, "underground_tank_gal": 2000, "solar_kw": 5},
        city_rules={"city": "karachi", "rule_pack": "karachi_sbca", "society": "Gulshan-e-Iqbal"},
    )
    data["plot"].update(
        north_deg=90,
        polygon_ft=[{"x_ft": 0, "y_ft": 0}, {"x_ft": 20, "y_ft": 0}, {"x_ft": 20, "y_ft": 54}, {"x_ft": 0, "y_ft": 54}],
        sides=[
            {"index": 0, "length_ft": 20, "is_front": True, "faces": "road", "road_width_ft": 40},
            {"index": 1, "length_ft": 54, "faces": "building", "neighbour_height_ft": 30},
            {"index": 2, "length_ft": 20, "faces": "building"},
            {"index": 3, "length_ft": 54, "faces": "building"},
        ],
    )
    p = Project.model_validate(data)
    assert p.ground.bearing_tsf == 1.5


def test_road_side_needs_width():
    data = json.loads(VALID[0].read_text(encoding="utf-8"))
    data["plot"]["sides"] = [
        {"index": 0, "length_ft": 20, "faces": "road"},
        {"index": 1, "length_ft": 54},
        {"index": 2, "length_ft": 20},
    ]
    with pytest.raises(ValidationError):
        Project.model_validate(data)
