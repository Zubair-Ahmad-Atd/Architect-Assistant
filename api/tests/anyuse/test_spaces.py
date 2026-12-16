"""Requirements (any use on any floor) -> the rooms the solver places. Fast, no solving."""
from app.layout.generate import compress
from app.layout.spaces import BY_KEY, P, kind_for, from_requirements
from app.requirements.catalogue import catalogue

from .helpers import floor, requirements


def test_every_catalogue_space_has_a_profile():
    for use in catalogue()["uses"]:
        for sp in use["spaces"]:
            if use["key"] == "house":
                continue                        # the house keeps its own room types
            assert sp["key"] in BY_KEY, f"{use['key']}.{sp['key']} has no profile"
            assert kind_for(use["key"], sp["key"], sp["name"]) in P


def test_owner_words_pick_a_sensible_kind():
    assert kind_for("other", None, "Doctor's toilet") == "wet"
    assert kind_for("other", None, "Car parking for staff") == "parking"
    assert kind_for("other", None, "UPS room") == "service"
    assert kind_for("other", None, "Waiting area") == "hub"
    assert kind_for("other", None, "Physics lab") == "learn"
    assert kind_for("other", None, "Accounts office") == "work"


def test_seats_become_one_open_area_rooms_stay_rooms():
    pr = from_requirements(requirements(["software_house"]))
    rooms = pr.floors[0]
    work = [r for r in rooms if r.name.startswith("Open work area")]
    assert len(work) == 1 and work[0].pool and work[0].kind == "hall"
    assert abs(work[0].area0 - 20 * 50) < 60                  # 20 seats x 50 sq ft (shape rounding)
    assert sum(1 for r in rooms if r.name.startswith("Manager cabin")) == 2
    assert {r.name for r in rooms if r.kind == "wet"} == {"Washrooms (men)", "Washrooms (women)"}


def test_one_floor_has_no_stair_more_floors_share_stair_and_lift():
    one = from_requirements(requirements(["clinic"]))
    assert not any(r.shared for r in one.floors[0])
    many = from_requirements(requirements(["retail", "office", "office", "apartments"]))
    for lv, rooms in many.floors.items():
        assert sum(1 for r in rooms if r.shared == "stair") == 1
        assert sum(1 for r in rooms if r.shared == "lift") == 1      # 4 floors -> a lift
    assert many.commercial


def test_floor_heights_follow_the_use():
    pr = from_requirements(requirements(["parking", "retail", "office", "apartments"], basements=1))
    assert pr.heights == {-1: 10.0, 0: 13.0, 1: 12.0, 2: 10.5}


def test_basement_rooms_need_no_window():
    pr = from_requirements(requirements(["parking", "office"], basements=1))
    assert all(r.vent_kind is None for r in pr.floors[-1] if r.type != "passage")


def test_house_floor_keeps_the_house_rooms():
    pr = from_requirements(requirements(["house"]))
    types = [r.type for r in pr.floors[0]]
    assert "bedroom" in types and "drawing" in types and "kitchen" in types
    assert all(r.kind is None for r in pr.floors[0])          # planned exactly like Phase 8
    beds = [r for r in pr.floors[0] if r.type == "bedroom"]
    baths = [r for r in pr.floors[0] if r.owner]
    assert len(baths) == len(beds)                            # every "with bath" bedroom has its bath


def test_guest_rooms_get_their_own_bath():
    pr = from_requirements(requirements(["hotel"]))
    rooms = pr.floors[0]
    guests = [r for r in rooms if r.name.startswith("Guest room")]
    assert len(guests) == 8
    assert all(any(b.owner == g.id for b in rooms) for g in guests)


def test_same_floors_are_planned_once():
    pr = from_requirements(requirements(["retail", "apartments", "apartments", "apartments", "apartments"]))
    solved, copies = compress(pr.floors)
    assert sorted(solved) == [0, 1]
    assert copies[1] == [2, 3, 4]


def test_other_use_with_own_words():
    req = requirements(["clinic"])
    req["floors"][0] = {"level": 0, "use": "other", "use_name": "Dialysis centre",
                        "spaces": [{"key": None, "name": "Dialysis beds", "count": 8, "area_sqft": 80, "unit": "bed"},
                                   {"key": None, "name": "Water treatment plant room", "count": 1,
                                    "area_sqft": 120, "unit": "room"},
                                   {"key": None, "name": "Patient toilet", "count": 2, "area_sqft": 40,
                                    "unit": "room"}]}
    rooms = from_requirements(req).floors[0]
    kinds = {r.name: r.kind for r in rooms if r.type != "passage"}
    assert kinds["Dialysis beds (8 beds)"] == "hall"                 # 8 beds in one space = a ward
    assert kinds["Water treatment plant room"] == "service"
    assert all(k == "wet" for n, k in kinds.items() if n.startswith("Patient toilet"))
