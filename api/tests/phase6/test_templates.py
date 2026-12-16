"""Step 1 and 2: house templates turn needs into rooms with target sizes, per floor."""
import pytest

from app.brief.models import Brief
from app.brief.templates import room_list, rooms_signature
from app.geometry.envelope import default_rules

from .helpers import LIMIT_240, brief

RULES = default_rules()
MIN = {  # rule pack minimums per room type (area, width)
    "habitable": ("room.habitable.min_area", "room.habitable.min_width"),
    "kitchen": ("room.kitchen.min_area", "room.kitchen.min_width"),
    "bath_wc": ("room.bath_wc_combined.min_area", "room.bath_wc_combined.min_width"),
    "wc": ("room.wc.min_area", "room.wc.min_width"),
}
HABITABLE = {"bedroom", "living", "drawing", "dining", "lounge", "servant"}


def rooms_of(b) -> list[dict]:
    return [r for fl in room_list(Brief.model_validate(b), LIMIT_240)["floors"] for r in fl["rooms"]]


def everything():
    extras = ["drawing", "dining", "tv_lounge", "prayer", "study", "servant", "store", "laundry", "guest"]
    return brief([("family", 4, extras), ("parents", 2, []), ("rental", 2, [])], elderly=True, disabled=True, cars=2)


def test_every_room_meets_the_rule_pack_minimum():
    for r in rooms_of(everything()):
        kind = "habitable" if r["type"] in HABITABLE else r["type"]
        if kind not in MIN:
            continue
        area_id, width_id = MIN[kind]
        assert r["area_sqft"] >= RULES.get(area_id)["value"], r
        assert min(r["width_ft"], r["length_ft"]) >= RULES.get(width_id)["value"], r


def test_room_types_are_schema_types():
    from app.schemas.project import RoomType
    for r in rooms_of(everything()):
        RoomType(r["type"])


@pytest.mark.parametrize("use,has", [
    ("family", {"Kitchen", "Family lounge", "Master bedroom"}),
    ("parents", {"Sitting room", "Kitchenette"}),
    ("rental", {"Lounge", "Kitchen"}),
])
def test_floor_templates(use, has):
    names = {r["name"] for r in rooms_of(brief([(use, 2, [])]))}
    assert has <= names
    assert sum(1 for r in rooms_of(brief([(use, 2, [])])) if r["type"] == "bath_wc") == 2   # one per bedroom


def test_elderly_adds_ground_bedroom_bath_ramp_and_lift():
    b = brief([("family", 0, []), ("family", 3, [])], elderly=True)
    out = room_list(Brief.model_validate(b), LIMIT_240)
    ground = out["floors"][0]["rooms"]
    assert any(r["name"].startswith("Bedroom (ground floor") for r in ground)
    assert any(r["name"] == "Accessible bath" for r in ground)
    assert all(any(r["name"].startswith("Lift space") for r in fl["rooms"]) for fl in out["floors"])
    assert {"ramp", "lift_space"} <= {f["key"] for f in out["features"]}


def test_disabled_gets_the_wider_bath():
    ground = rooms_of(brief([("family", 2, [])], disabled=True))
    bath = next(r for r in ground if r["name"] == "Accessible bath")
    assert (bath["width_ft"], bath["length_ft"]) == (7, 8)


def test_no_lift_on_a_single_floor_house_but_a_ramp():
    out = room_list(Brief.model_validate(brief([("family", 2, [])], elderly=True)), LIMIT_240)
    assert not any("Lift" in r["name"] for r in out["floors"][0]["rooms"])
    assert [f["key"] for f in out["features"]] == ["ramp"]


@pytest.mark.parametrize("cars,width", [(0, None), (1, 10), (2, 20), (3, 30)])
def test_car_porch(cars, width):
    porches = [r for r in rooms_of(brief([("family", 2, [])], cars=cars)) if r["type"] == "porch"]
    if width is None:
        assert porches == []
    else:
        assert porches[0]["width_ft"] == width and porches[0]["length_ft"] == 18 and porches[0]["level"] == 0


def test_stair_on_every_floor_and_for_a_later_floor():
    assert not any(r["type"] == "stair" for r in rooms_of(brief([("family", 2, [])])))
    assert any(r["type"] == "stair" for r in rooms_of(brief([("family", 2, [])], floor_later=True)))
    two = room_list(Brief.model_validate(brief([("family", 2, []), ("family", 2, [])])), LIMIT_240)
    assert all(any(r["type"] == "stair" for r in fl["rooms"]) for fl in two["floors"])


def test_rental_has_separate_entrance():
    out = room_list(Brief.model_validate(brief([("family", 2, []), ("rental", 2, [])])), LIMIT_240)
    assert "separate_entrance" in {f["key"] for f in out["features"]}


def test_too_big_for_the_floor_is_warned():
    out = room_list(Brief.model_validate(brief([("family", 8, ["drawing", "dining", "guest", "servant"])])), LIMIT_240)
    assert out["floors"][0]["fits"] is False and out["warnings"]


def test_same_brief_same_rooms():
    b = Brief.model_validate(everything())
    assert rooms_signature(room_list(b, LIMIT_240)) == rooms_signature(room_list(b, LIMIT_240))


def test_brief_validation():
    with pytest.raises(Exception):
        Brief.model_validate({"floors": [{"level": 1}]})                     # must start at ground
    with pytest.raises(Exception):
        Brief.model_validate({"floors": [{"level": 0, "use": "hotel"}]})
    with pytest.raises(Exception):
        Brief.model_validate({"floors": [{"level": 0}], "rules": {"x": 1}})   # unknown key
