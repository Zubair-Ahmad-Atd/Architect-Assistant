"""The drawn-plan format and the column grid accept any-use plans."""
from app.rules.plan import Plan
from app.structure.grid import BIG_BAY_FT, bay_max_for, column_ok, _inside


def _room(i, kind=None, x=0.0, w=10.0):
    r = {"id": f"r{i}", "type": "other", "name": f"Room {i}", "x_ft": x, "y_ft": 0, "width_ft": w, "length_ft": 10}
    if kind:
        r["kind"] = kind
    return r


def test_plan_takes_basements_tall_buildings_and_many_rooms():
    floors = [{"level": lv, "rooms": [_room(f"{lv}_{k}", "work", x=k * 10) for k in range(120)]}
              for lv in range(-3, 30)]
    p = Plan.model_validate({"plan_version": 1, "floors": floors, "parking_spaces": 300})
    assert len(p.floors) == 33


def test_columns_may_stand_in_open_halls_only():
    plan = Plan.model_validate({"plan_version": 1, "floors": [{"level": 0, "rooms": [
        _room(1, "hall", w=30), _room(2, "work", x=30, w=20), _room(3, "work_open", x=50, w=20)]}]})
    hall, office, opened = plan.floors[0].rooms
    assert column_ok(hall) and not column_ok(office) and column_ok(opened)
    assert not _inside(hall, 15, 5) and _inside(office, 40, 5)
    assert bay_max_for(plan.floors) == BIG_BAY_FT
