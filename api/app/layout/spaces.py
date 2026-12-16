"""Any use on any floor: turns the owner's Requirements (projects.requirements) into the rooms
the layout solver places, floor by floor.

Each floor has a use from the catalogue (house, clinic, software house, school, parking ...) and
a list of spaces (ticked from that use's list, or the owner's own words). Every space gets a
BEHAVIOUR PROFILE ("kind") that tells the solver how to treat it:

  kind      solver type  window              opens from            other
  --------  -----------  ------------------  --------------------  -------------------------------
  sleep     bedroom      required (10%)      lobby / lounge        own bath when "with bath"
  living    drawing ...  required (10%)      as the house rules    (the Phase 8 house behaviour)
  work      other        wanted (10%)        any hub               cabins, offices, labs, meeting
  learn     other        required (10%)      any hub               classrooms: daylight is a must
  hall      other        wanted (7.5%)       any hub               open area, may hold columns, may
                                                                   run through several bands, is a
                                                                   hub itself (rooms open off it)
  hub       other        not needed          lobby / other hubs    reception, waiting, foyer; likes
                                                                   the road side on the ground floor
  wet       wc/bath_wc   small vent / stack  any hub               lines up on the drain stacks
  kitchen   kitchen      required (15%)      any hub / dining      lines up on the kitchen stack
  service   store/other  not needed          any hub / kitchen     server, electric, pump, x-ray ...
  parking   garage       not needed          lobby                 on the road side (ground), may hold
                                                                   columns, may run through bands
  shop      other        not needed          any hub               must touch the road side (ground)
  unit      other        required (10%)      any hub               a flat or suite block; its inside is
                                                                   planned later (columns allowed)
  skip      -            -                   -                     stairs, lift lobby, corridor: the
                                                                   solver adds its own lobby, stair
                                                                   and lift to every floor

"wanted" windows are first asked for as a must; if no plan is found that way the solver tries
again with them as a wish (the room then needs mechanical air, and the option says so).

Counts: a space counted in rooms (cabins, classrooms, shops, flats, guest rooms) becomes that
many rooms. A space counted in seats, cars, guests, worshippers or beds becomes ONE open area
(count x area each); that area may shrink to fit the floor (the option says how much).

Sizes come from the owner's area for one unit (catalogue values are ASSUMED typical sizes).
Every number here is a starting value for an architect to check, not a rule.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass

from app.layout.program import Room, is_lift

MAX_ROOMS_PER_FLOOR = 36          # more separate rooms than this on one floor are merged into groups
POOL_UNITS = {"seat", "car", "bike", "guest", "worshipper", "bed", "person", "desk"}
BIG_SPAN_FT = 24.0                # ASSUMED deepest band (beam span) for non-house floors
HOUSE_USES = {"house"}
BATH_SQFT = 40.0                  # an attached bath taken out of a "... with bath" room

# floor-to-floor height by use (ft). ASSUMED typical values; the architect sets the real ones.
FLOOR_HEIGHT = {"house": 10.5, "apartments": 10.5, "hotel": 10.5, "parking": 10.0, "office": 12.0,
                "software_house": 12.0, "clinic": 12.0, "school": 12.0, "restaurant": 12.0, "retail": 13.0,
                "gym": 13.0, "banquet": 14.0, "mosque": 14.0, "warehouse": 16.0, "factory": 16.0, "other": 12.0}


@dataclass(frozen=True)
class Profile:
    kind: str
    type: str                     # Phase 5 RoomType the plan uses
    vent: str | None = "auto"     # see Room.vent
    parents: tuple[str, ...] | None = ("hub",)
    hub: bool = False
    column_ok: bool = False
    span: bool = False
    front: int = 0
    light_soft: bool = False
    drop: int = 60
    qibla: bool = True


P = {
    "sleep": Profile("sleep", "bedroom", parents=None, drop=99),
    "work": Profile("work", "other", vent="habitable", light_soft=True, drop=40),
    "learn": Profile("learn", "other", vent="habitable", drop=80),
    "hall": Profile("hall", "other", vent="other_room", hub=True, column_ok=True, span=True, light_soft=True, drop=90),
    "hub": Profile("hub", "other", vent=None, hub=True, front=1, drop=95),
    "wet": Profile("wet", "wc", drop=99),
    "bath": Profile("bath", "bath_wc", drop=99),
    "wuzu": Profile("wuzu", "bath", qibla=False, drop=99),
    "kitchen": Profile("kitchen", "kitchen", parents=("hub", "dining"), drop=95),
    "service": Profile("service", "other", vent=None, parents=("hub", "kitchen"), drop=20),
    "store": Profile("store", "store", vent=None, parents=("hub", "kitchen"), drop=10),
    "parking": Profile("parking", "garage", vent=None, parents=("hub",), column_ok=True, span=True, front=2, drop=90),
    "shop": Profile("shop", "other", vent=None, column_ok=True, front=2, drop=85),
    "unit": Profile("unit", "other", vent="habitable", column_ok=True, span=True, drop=85),
    "skip": Profile("skip", "passage"),
}

# House spaces keep the Phase 6/8 house types, so a house is planned exactly as before.
HOUSE = {
    "master_bed": ("bedroom", "Master bedroom", True), "bedroom": ("bedroom", "Bedroom", True),
    "drawing": ("drawing", "Drawing room", False), "lounge": ("lounge", "Lounge", False),
    "dining": ("dining", "Dining room", False), "kitchen": ("kitchen", "Kitchen", False),
    "dirty_kitchen": ("kitchen", "Dirty kitchen", False), "powder_room": ("wc", "Guest WC", False),
    "servant_room": ("servant", "Servant room", True), "prayer_room": ("prayer", "Prayer room", False),
    "study": ("other", "Study", False), "laundry": ("laundry", "Laundry", False), "store": ("store", "Store", False),
}

# (use, space key) or space key alone -> kind
BY_KEY = {
    # vertical / circulation: the solver makes its own lobby, stair and lift
    "stairs": "skip", "lift_lobby": "skip", "corridor": "skip",
    # parking
    "car_bay": "parking", "bike_bay": "parking", "ramp": "parking", "guard_room": "work",
    "driver_room": "work", "generator_room": "service", "pump_room": "service", "electric_room": "service",
    "store": "store", "meter_room": "service",
    # flats, hotel
    "flat_studio": "unit", "flat_1bed": "unit", "flat_2bed": "unit", "flat_3bed": "unit", "suite": "unit",
    "guest_room": "sleep", "housekeeping": "store", "lobby": "hub", "laundry": "service", "restaurant": "hall",
    "staff_room": "work",
    # offices / software house
    "workstations": "hall", "lead_room": "work", "cabin": "work", "ceo_office": "work",
    "director_office": "work", "meeting_room": "work", "conference_room": "work", "server_room": "service",
    "reception": "hub", "pantry": "kitchen", "cafeteria": "hall", "phone_booth": "service", "qa_lab": "work",
    "hr_room": "work", "prayer_room": "work", "washrooms": "wet", "accounts": "work", "record_room": "service",
    # clinic
    "consultation": "work", "exam_room": "work", "procedure_room": "work", "sample_room": "work",
    "lab": "work", "pharmacy": "shop", "xray": "service", "ultrasound": "service", "dental": "work",
    "nurse_station": "hub", "observation": "hall",
    # retail
    "shop": "shop", "showroom": "shop", "supermarket": "hall", "atm": "shop",
    # restaurant
    "dining_seats": "hall", "family_hall": "hall", "kitchen": "kitchen", "cold_store": "service",
    "dry_store": "store", "cash_counter": "hub", "staff_changing": "bath",
    # school
    "classroom": "learn", "principal": "work", "computer_lab": "learn", "science_lab": "learn",
    "library": "hall", "hall": "hall",
    # gym
    "workout": "hall", "cardio": "hall", "studio": "hall", "changing": "bath", "trainer_office": "work",
    "steam": "service",
    # banquet
    "stage": "hall", "bridal_room": "work",
    # warehouse / factory
    "storage_hall": "hall", "loading_bay": "parking", "cold_room": "service", "office": "work",
    "production_hall": "hall", "raw_store": "hall", "finished_store": "hall", "qc_lab": "work",
    "canteen": "hall",
    # mosque
    "prayer_hall": "hall", "women_area": "hall", "wuzu": "wuzu", "imam_room": "work",
}
BY_USE_KEY = {
    ("banquet", "kitchen"): "kitchen", ("restaurant", "kitchen"): "kitchen",
    ("hotel", "lobby"): "hub", ("mosque", "store"): "store",
    ("warehouse", "washrooms"): "wet", ("clinic", "lab"): "work",
}

# The owner's own spaces: the first matching words decide the kind
WORDS = [
    (r"\b(stair|stairs|staircase|seerhi|lift lobby|corridor|passage)\b", "skip"),
    (r"\b(toilets?|washrooms?|wc|baths?|loo|restrooms?)\b", "wet"),
    (r"\b(wuzu|wudu|ablution)\b", "wuzu"),
    (r"\b(kitchen|pantry|kitchenette)\b", "kitchen"),
    (r"\b(parking|car|cars|garage|bike|bikes)\b", "parking"),
    (r"\b(shop|shops|store front|showroom|counter shop|atm)\b", "shop"),
    (r"\b(store|storage|godown|record)\b", "store"),
    (r"\b(server|electric|panel|generator|pump|meter|ups|x-?ray|mri|ct scan|machine room|plant)\b", "service"),
    (r"\b(reception|waiting|lobby|foyer)\b", "hub"),
    (r"\b(class|classes|classrooms?|labs?|laboratory)\b", "learn"),
    (r"\b(beds?|bedrooms?|room with bath|guest rooms?|wards?|dorms?|hostel)\b", "sleep"),
    (r"\b(flat|apartment|suite|unit)\b", "unit"),
    (r"\b(hall|open|area|floor|gym|dining|cafeteria|canteen|library|studio|prayer)\b", "hall"),
]


def kind_for(use: str | None, key: str | None, name: str) -> str:
    if key and (use, key) in BY_USE_KEY:
        return BY_USE_KEY[(use, key)]
    if key and key in BY_KEY:
        return BY_KEY[key]
    low = (name or "").lower()
    for pat, k in WORDS:
        if re.search(pat, low):
            return k
    return "work"


def _shape(area: float, kind: str, max_short: float) -> tuple[float, float]:
    """Target (width, length) for an area: near square for rooms, longer for halls."""
    ratio = 1.6 if kind in ("hall", "parking", "unit") else 1.25
    short = min(math.sqrt(area / ratio), max_short)
    short = max(short, min(area, 3.0))
    return round(short * 2) / 2, round(area / short * 2) / 2


@dataclass
class Programme:
    floors: dict[int, list[Room]]
    notes: list[str]
    heights: dict[int, float]
    uses: dict[int, str]
    commercial: bool


def floor_label(level: int) -> str:
    from app.requirements.models import floor_name
    return floor_name(level)


def _room(level: int, n: int, prof: Profile, name: str, area: float, use: str, max_short: float,
          *, rtype: str | None = None, pool: bool = False) -> Room:
    w0, l0 = _shape(area, prof.kind, max_short)
    r = Room(id=f"L{level}-{n}", level=level, type=rtype or prof.type, name=name[:60], w0=w0, l0=l0,
             kind=prof.kind, vent=prof.vent, parent_types=prof.parents, column_ok=prof.column_ok,
             span=prof.span, front=prof.front, qibla=prof.qibla, light_soft=prof.light_soft,
             drop=prof.drop, pool=pool, use=use)
    if prof.hub:
        r.hub_rank = 1                     # the real ranks are set per floor below
    return r


def from_requirements(req: dict) -> Programme:
    """projects.requirements["requirements"] (a Requirements dict) -> rooms per floor."""
    from app.requirements.models import Requirements

    rq = Requirements.model_validate(req)
    floors: dict[int, list[Room]] = {}
    notes: list[str] = []
    heights: dict[int, float] = {}
    uses: dict[int, str] = {}
    commercial = any((f.use or "house") not in HOUSE_USES for f in rq.floors)
    max_short = BIG_SPAN_FT if commercial else 16.0
    for f in rq.floors:
        lv, use = f.level, f.use or "other"
        uses[lv] = use
        heights[lv] = FLOOR_HEIGHT.get(use, 12.0)
        fname = floor_label(lv)
        out: list[Room] = []
        n = 0
        for sp in f.spaces:
            if sp.count <= 0 or sp.area_sqft <= 0:
                continue
            if use in HOUSE_USES and sp.key in HOUSE:
                t, label, with_bath = HOUSE[sp.key]
                for i in range(sp.count):
                    n += 1
                    nm = sp.name if sp.count == 1 else f"{label} {i + 1}"
                    area = sp.area_sqft - (BATH_SQFT if with_bath else 0)
                    w0, l0 = _shape(max(area, 60), "sleep", 16.0)
                    r = Room(id=f"L{lv}-{n}", level=lv, type=t, name=nm[:60], w0=w0, l0=l0, use=use,
                             vent="habitable" if t == "other" else "auto")
                    if t == "other":
                        r.parent_types = ("passage", "lounge", "living", "dining")
                    out.append(r)
                    if with_bath:
                        n += 1
                        out.append(Room(id=f"L{lv}-{n}", level=lv, type="bath_wc", name=f"Bath ({nm.lower()})"[:60],
                                        w0=5.0, l0=8.0, owner=r.id, use=use))
                continue
            kind = kind_for(use, sp.key, sp.name)
            if kind == "skip":
                continue
            prof = P[kind]
            pooled = (sp.unit or "room") in POOL_UNITS
            small = sp.count * sp.area_sqft < 150
            if pooled and kind in ("sleep", "work", "learn") and small:
                pooled = False                          # 1 or 2 desks: an ordinary room, not an open hall
            if pooled and kind in ("sleep", "work", "learn"):
                kind, prof = "hall", P["hall"]          # 8 beds / 20 desks in one space = a ward / open hall
            if pooled or kind in ("hall",) and sp.count > 1 and sp.area_sqft < 60:
                n += 1
                total = sp.count * sp.area_sqft
                nm = f"{sp.name} ({sp.count} {sp.unit}{'s' if sp.count != 1 else ''})"
                if kind == "parking" and sp.unit in ("car", "bike"):
                    nm = f"Parking ({sp.count} {sp.unit}{'s' if sp.count != 1 else ''})"
                # an open hall or a parking area under 120 sq ft cannot be laid out (a car alone is ~150)
                least = 120.0 if kind in ("hall", "parking") else 40.0
                out.append(_room(lv, n, prof, nm, max(total, least), use, max_short, pool=True))
                continue
            count = sp.count
            if len(out) + count * (2 if kind == "sleep" else 1) > MAX_ROOMS_PER_FLOOR:
                room_left = max(1, (MAX_ROOMS_PER_FLOOR - len(out)) // (2 if kind == "sleep" else 1))
                notes.append(f"{fname}: {count} x {sp.name} is more rooms than one floor plan can hold; "
                             f"placed {min(count, room_left)}. Put the rest on another floor.")
                count = min(count, room_left)
            with_bath = kind == "sleep" and ("bath" in sp.name.lower() or sp.key in ("guest_room",))
            for i in range(count):
                n += 1
                nm = sp.name if count == 1 else f"{sp.name} {i + 1}"
                if kind == "wet" and count == 2 and "men" in sp.name.lower():
                    nm = f"{sp.name.split('(')[0].strip()} ({'men' if i == 0 else 'women'})"
                area = sp.area_sqft - (BATH_SQFT if with_bath else 0)
                rtype = "bath_wc" if kind == "wet" and area >= 35 else None
                r = _room(lv, n, prof, nm, max(area, 15.0 if kind in ("wet", "store", "service") else 40.0),
                          use, max_short, rtype=rtype)
                if kind == "sleep" and use not in HOUSE_USES:
                    r.parent_types = ("hub",)
                out.append(r)
                if with_bath:
                    n += 1
                    out.append(Room(id=f"L{lv}-{n}", level=lv, type="bath_wc", name=f"Bath ({nm.lower()})"[:60],
                                    w0=5.0, l0=8.0, owner=r.id, use=use, kind="bath"))
        if not out:
            notes.append(f"{fname}: no spaces chosen, so only the lobby and stair are drawn.")
        if lv < 0:
            for r in out:                  # below ground: no windows, air is mechanical
                if r.type not in ("wc", "bath", "bath_wc"):
                    r.vent = None
            if any(r.kind in ("sleep", "learn") for r in out):
                notes.append(f"{fname}: bedrooms or classrooms below ground get no daylight; "
                             "the city may not allow them.")
        floors[lv] = out
    levels = sorted(floors)
    if len(levels) > 1:
        stair_w, stair_l = (8.5, 14.0) if commercial else (7.5, 12.0)    # ASSUMED two flights of 4 ft / 3.5 ft
        for lv in levels:
            floors[lv].append(Room(id=f"L{lv}-stair", level=lv, type="stair", name="Stair", w0=stair_w, l0=stair_l,
                                   shared="stair", fixed=True, parent_types=("passage", "hub"), kind="core"))
    above = rq.floors_above
    want_lift = above >= 4 or any(sp.key == "lift_lobby" and sp.count > 0 for f in rq.floors for sp in f.spaces) \
        or (commercial and len(levels) >= 3)
    if want_lift and len(levels) > 1:
        for lv in levels:
            floors[lv].append(Room(id=f"L{lv}-lift", level=lv, type="other", name="Lift", w0=6.0, l0=6.5,
                                   shared="lift", fixed=True, parent_types=("passage", "hub"), kind="core"))
    if above >= 6:
        notes.append("Six or more floors: building codes usually ask for a second (fire) stair. "
                     "It is not drawn yet; keep space for it.")
    for lv in levels:
        _rank_hubs(floors[lv])
        floors[lv].insert(0, _lobby(lv, commercial))
    return Programme(floors, notes, heights, uses, commercial)


def _lobby(level: int, commercial: bool) -> Room:
    from app.layout.program import lobby
    r = lobby(level)
    if commercial:
        r.name = "Lobby / corridor"
    return r


def _rank_hubs(rooms: list[Room]) -> None:
    """Hubs chain to the lobby: reception and waiting first (rank 1, 2 ...), then the open halls.
    House rooms keep the Phase 8 order (lounge, living, dining)."""
    rank = 1
    for t in ("lounge", "living", "dining"):
        for r in rooms:
            if r.kind is None and r.type == t and r.hub_rank is None:
                r.hub_rank = rank
                rank += 1
    for k in ("hub", "hall"):
        for r in rooms:
            if r.kind == k:
                r.hub_rank = rank
                rank += 1


def signature(rooms: list[Room]) -> tuple:
    """Two floors with the same signature are planned once and repeated (a 'typical floor')."""
    return tuple((r.type, r.name, r.w0, r.l0, r.kind, r.shared, r.vent, r.owner is not None, r.use)
                 for r in rooms if r.type != "passage" or r.hub_rank != 0)


def is_hub(r: Room) -> bool:
    return r.hub_rank is not None


__all__ = ["from_requirements", "Programme", "kind_for", "signature", "is_lift", "FLOOR_HEIGHT"]
