"""Surroundings drawn round the plot (site.features, 2026-12-15): what is accepted, what is
refused, and that an old saved site without them still loads."""
import pytest
from pydantic import ValidationError

from app.site.models import Site

RECT = {"mode": "rect", "width_ft": 40, "depth_ft": 60}
ROAD = {"kind": "road", "x_ft": 20, "y_ft": -15, "length_ft": 80, "width_ft": 30, "angle_deg": 0}


def test_features_are_kept():
    s = Site.model_validate({"plot": RECT, "features": [
        ROAD,
        {"kind": "school", "x_ft": 20, "y_ft": 120, "length_ft": 100, "width_ft": 70, "name": "City School", "height_ft": 30},
    ], "objects": [{"kind": "tree", "x_ft": 5, "y_ft": 5, "size_ft": 12}]})
    d = s.model_dump(mode="json")
    assert d["features"][0]["kind"] == "road"
    assert d["features"][1]["name"] == "City School"
    assert d["objects"][0]["size_ft"] == 12


def test_old_site_without_features_loads():
    s = Site.model_validate({"plot": RECT})
    assert s.features == []


@pytest.mark.parametrize("bad", [
    {**ROAD, "kind": "lake"},
    {**ROAD, "width_ft": 0},
    {**ROAD, "length_ft": 5000},
    {**ROAD, "x_ft": float("nan")},
    {**ROAD, "colour": "red"},
    {**ROAD, "name": "x" * 61},
])
def test_bad_features_are_refused(bad):
    with pytest.raises(ValidationError):
        Site.model_validate({"plot": RECT, "features": [bad]})


def test_at_most_100():
    with pytest.raises(ValidationError):
        Site.model_validate({"plot": RECT, "features": [ROAD] * 101})
