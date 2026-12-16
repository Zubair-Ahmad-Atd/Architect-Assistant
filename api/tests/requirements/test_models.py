"""Requirements model and summary, without the database."""
import pytest
from pydantic import ValidationError

from app.requirements.models import Floor, Machine, People, Requirements, Space, blank, floor_name
from app.requirements.summary import summary


def test_floor_names():
    assert [floor_name(n) for n in (-2, -1, 0, 1, 2, 3, 4, 11, 12, 13, 21, 22)] == [
        "Basement 2", "Basement 1", "Ground floor", "1st floor", "2nd floor", "3rd floor", "4th floor",
        "11th floor", "12th floor", "13th floor", "21st floor", "22nd floor"]


def test_blank_has_every_level_once():
    r = blank(2, 20)
    assert [f.level for f in r.floors] == list(range(-2, 20))


def test_twenty_floors_are_fine_no_city_cap():
    Requirements.model_validate(blank(0, 20).model_dump())


@pytest.mark.parametrize("floors", [[0, 1], [0, 0, 1, 2], [1, 2, 3]])
def test_levels_must_match_counts(floors):
    with pytest.raises(ValidationError):
        Requirements(basements=0, floors_above=3, floors=[Floor(level=lv) for lv in floors])


def test_unknown_use_refused():
    with pytest.raises(ValidationError):
        Floor(level=0, use="casino")


def test_other_needs_words():
    with pytest.raises(ValidationError):
        Floor(level=0, use="other")
    assert Floor(level=0, use="other", use_name="Printing press").use_name == "Printing press"


def test_peak_not_below_regular():
    with pytest.raises(ValidationError):
        People(regular=50, peak=10)


def test_extra_fields_refused():
    with pytest.raises(ValidationError):
        Space.model_validate({"name": "x", "count": 1, "area_sqft": 10, "hack": 1})


def _mixed() -> Requirements:
    r = blank(0, 3)
    r.floors[0] = Floor(level=0, use="parking", spaces=[Space(key="car_bay", name="Car bays", count=6, area_sqft=300, unit="car")])
    r.floors[1] = Floor(level=1, use="software_house",
                        spaces=[Space(key="workstations", name="Desks", count=30, area_sqft=50, unit="seat"),
                                Space(name="Podcast room", count=1, area_sqft=150)],
                        people=People(regular=35, peak=200),
                        machines=[Machine(key="server_rack", name="Server rack", count=2, weight_kg=1100, power_kw=5)])
    r.floors[2] = Floor(level=2, use="clinic")
    return Requirements.model_validate(r.model_dump())


def test_summary_areas_people_and_flags():
    s = summary(_mixed(), available=[1500, 1500, 1500])
    g, f1, f2 = s["floors"]
    assert g["net_sqft"] == 1800 and g["gross_sqft"] == 2160
    assert any("can be built" in n for n in g["notes"])           # 2160 > 1500
    assert f1["net_sqft"] == 1650 and f1["gross_sqft"] == 1980
    assert f1["people_usual_max"] == 33                           # 1980 / 60
    assert any("busiest time" in n for n in f1["notes"])
    assert f1["heavy_items"] == ["Server rack"]
    assert f1["machine_weight_kg"] == 2200 and f1["machine_power_kw"] == 10
    assert f1["live_load_psf"] == 50
    assert f2["gross_sqft"] == 0 and s["complete"] is True
    assert s["people_peak"] == 200


def test_summary_without_plot_and_unchosen_use():
    s = summary(blank(1, 2))
    assert s["complete"] is False
    assert all(f["available_sqft"] is None for f in s["floors"])
    assert "Choose what this floor is for." in s["floors"][0]["notes"]


# ---- priorities (Generate page summary)
def test_old_saved_requirements_get_default_priorities():
    old = blank(0, 2).model_dump()
    old.pop("priorities")
    r = Requirements.model_validate(old)
    assert r.priorities.model_dump() == {"sun": 3, "air": 3, "quiet": 3, "privacy": 3, "view": 2, "cost": 3}


def test_priorities_are_kept():
    d = blank(0, 1).model_dump()
    d["priorities"] = {"sun": 5, "air": 4, "quiet": 0, "privacy": 1, "view": 2, "cost": 5}
    assert Requirements.model_validate(d).priorities.sun == 5


@pytest.mark.parametrize("bad", [{"sun": 6}, {"air": -1}, {"noise": 3}])
def test_bad_priorities_refused(bad):
    d = blank(0, 1).model_dump()
    d["priorities"] = bad
    with pytest.raises(ValidationError):
        Requirements.model_validate(d)
