"""House templates: needs -> rooms with target sizes, per floor (Phase 6, step 1).

Plain tables, no AI: the same brief always gives the same room list.

Floor templates
- family   kitchen, family lounge, bedrooms (the first is the master), a bath with each bedroom
- parents  sitting room, kitchenette, bedrooms with baths
- rental   a self-contained unit: lounge, kitchen, bedrooms with baths, its own entrance
Extras (drawing, dining, prayer, ...) are added to the floor they are ticked on.

Household needs
- elderly or disabled: a bedroom with an accessible bath on the ground floor, a ramp at the
  entrance, and a 6 x 6 ft lift space kept on every floor (if there is more than one floor)
- cars: a car porch on the ground floor, one 8 x 16 ft bay (KBTPR parking bay) plus room to
  open doors, per car
- more than one floor, or a floor to add later: a stair on every floor; a later floor also
  means the stair and structure are made ready for it

Target sizes are ordinary Karachi house sizes, each at or above the KBTPR minimum for that room
type (habitable 100 sq ft and 8 ft wide, kitchen 50 sq ft and 6 ft, bath + WC 35 sq ft and
4.5 ft, WC 15 sq ft and 3.5 ft). Phase 8 places and resizes them; these are targets, not a plan.
Room types are the ones in the Project schema and the Phase 5 checker.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass

from app.brief.floors import FloorLimit, floor_name
from app.brief.models import EXTRAS, USES, Brief, FloorNeed

WALLS_AND_PASSAGES = 0.15        # ASSUMED: add 15% to room areas for walls and passages


@dataclass
class RoomTarget:
    id: str
    level: int
    type: str                    # RoomType from app/schemas/project.py
    name: str
    width_ft: float
    length_ft: float
    why: str

    @property
    def area_sqft(self) -> float:
        return round(self.width_ft * self.length_ft, 1)

    def to_dict(self) -> dict:
        return {**asdict(self), "area_sqft": self.area_sqft}


# (type, name, width, length)
MASTER = ("bedroom", "Master bedroom", 14, 16)
BEDROOM = ("bedroom", "Bedroom", 12, 14)
SMALL_BEDROOM = ("bedroom", "Bedroom", 11, 12)
BATH = ("bath_wc", "Bath", 5, 8)
ACCESSIBLE_BATH = ("bath_wc", "Accessible bath", 7, 8)
STAIR = ("stair", "Stair", 7, 13)
LIFT = ("other", "Lift space (for now or later)", 6, 6)

TEMPLATE = {
    "family": [("kitchen", "Kitchen", 9, 12), ("lounge", "Family lounge", 14, 16)],
    "parents": [("lounge", "Sitting room", 12, 12), ("kitchen", "Kitchenette", 7, 9)],
    "rental": [("lounge", "Lounge", 12, 14), ("kitchen", "Kitchen", 8, 10)],
}
EXTRA_ROOMS: dict[str, list[tuple]] = {
    "drawing": [("drawing", "Drawing room", 14, 16), ("wc", "Guest WC", 4, 5)],
    "dining": [("dining", "Dining room", 12, 14)],
    "tv_lounge": [("lounge", "TV lounge", 12, 14)],
    "prayer": [("prayer", "Prayer room", 8, 10)],
    "study": [("other", "Study / office", 10, 11)],
    "servant": [("servant", "Servant room", 10, 10), ("wc", "Servant WC", 4, 5)],
    "store": [("store", "Store", 6, 8)],
    "laundry": [("laundry", "Laundry", 6, 8)],
    "guest": [("bedroom", "Guest bedroom", 12, 13), ("bath_wc", "Guest bath", 5, 8)],
}


def porch(cars: int) -> tuple:
    return ("porch", f"Car porch ({cars} car{'s' if cars != 1 else ''})", 10 * cars, 18)


def needs_access(brief: Brief) -> bool:
    return brief.household.elderly or brief.household.disabled


def floor_rooms(brief: Brief, f: FloorNeed) -> list[RoomTarget]:
    hh = brief.household
    out: list[RoomTarget] = []

    def add(spec: tuple, why: str, name: str | None = None):
        t, n, w, ln = spec
        out.append(RoomTarget(id=f"L{f.level}-{len(out) + 1}", level=f.level, type=t, name=name or n,
                              width_ft=float(w), length_ft=float(ln), why=why))

    if f.level == 0 and hh.cars:
        add(porch(hh.cars), f"{hh.cars} car{'s' if hh.cars != 1 else ''}")
    for spec in TEMPLATE[f.use]:
        add(spec, USES[f.use])

    # Ground floor bedroom with an accessible bath for an elderly or disabled family member.
    access_here = f.level == 0 and needs_access(brief)
    beds = f.bedrooms
    if access_here and beds == 0:
        beds = 1
    who = "disabled" if hh.disabled else "elderly"
    for i in range(beds):
        if access_here and i == 0:
            add(BEDROOM, f"ground floor bedroom for an {who} family member", "Bedroom (ground floor, accessible)")
            add(ACCESSIBLE_BATH if hh.disabled else ("bath_wc", "Accessible bath", 6, 8),
                "wheelchair turning room" if hh.disabled else "grab bars, no step")
            continue
        spec = MASTER if (i == 0 and f.use == "family") else (SMALL_BEDROOM if f.use == "rental" else BEDROOM)
        name = spec[1] if spec is MASTER else f"Bedroom {i + 1}"
        add(spec, USES[f.use], name)
        add(BATH, f"attached to {name.lower()}", f"Bath ({name.lower()})")

    for e in f.extras:
        for spec in EXTRA_ROOMS[e]:
            add(spec, EXTRAS[e])

    if len(brief.floors) > 1 or hh.floor_later:
        add(STAIR, "goes up to the next floor" + (" and the floor to be added later" if hh.floor_later else ""))
        if needs_access(brief):
            add(LIFT, f"so an {who} family member can reach upper floors")
    return out


def room_list(brief: Brief, lim: FloorLimit | None = None) -> dict:
    """The room list for the whole brief, per floor, with sizes and simple warnings."""
    floors, warnings = [], []
    for f in brief.floors:
        rooms = floor_rooms(brief, f)
        net = sum(r.area_sqft for r in rooms)
        gross = round(net * (1 + WALLS_AND_PASSAGES), 0)
        cap = lim.max_covered_sqft[f.level] if lim and lim.known and f.level < len(lim.max_covered_sqft) else None
        fits = None if cap is None else gross <= cap
        if fits is False:
            warnings.append(f"{floor_name(f.level)}: the rooms need about {gross:,.0f} sq ft with walls, "
                            f"but the rules allow about {cap:,.0f} sq ft on this floor. Phase 8 will make "
                            "rooms smaller, or remove a room or extra.")
        floors.append({
            "level": f.level, "name": floor_name(f.level), "use": f.use, "use_label": USES[f.use],
            "rooms": [r.to_dict() for r in rooms], "rooms_sqft": round(net, 1), "with_walls_sqft": gross,
            "max_covered_sqft": None if cap is None else round(cap, 1), "fits": fits,
        })
    if needs_access(brief) and brief.floors[0].use == "rental":
        warnings.append("The ground floor is a rental portion, but the accessible bedroom is placed there. "
                        "Make the ground floor the family's or parents' floor instead.")
    features = []
    if needs_access(brief):
        features.append({"key": "ramp", "label": "Ramp at the entrance",
                         "note": "At most 1 in 12, at least 4 ft wide, with a handrail (assumed; not in the rule pack)."})
        if len(brief.floors) > 1 or brief.household.floor_later:
            features.append({"key": "lift_space", "label": "Lift space on every floor",
                             "note": "6 x 6 ft kept for a small home lift, now or later."})
    if any(f.use == "rental" for f in brief.floors):
        features.append({"key": "separate_entrance", "label": "Separate entrance for the rental portion",
                         "note": "Its own door and stair access, so tenants do not pass through the house."})
    if brief.household.floor_later:
        features.append({"key": "floor_later", "label": "Ready for one more floor",
                         "note": "Stair continues to the roof; columns and footings are designed for the extra floor."})
    total = sum(fl["with_walls_sqft"] for fl in floors)
    return {"floors": floors, "features": features, "warnings": warnings,
            "total_rooms": sum(len(fl["rooms"]) for fl in floors), "total_with_walls_sqft": total,
            "assumption": f"Room areas + {int(WALLS_AND_PASSAGES * 100)}% for walls and passages (assumed)."}


def rooms_signature(rooms: dict) -> list[tuple]:
    """A plain list to compare two room lists (used by the tests: form vs typed text)."""
    return [(r["level"], r["type"], r["name"], r["width_ft"], r["length_ft"])
            for fl in rooms["floors"] for r in fl["rooms"]]
