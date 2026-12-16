"""The room programme for the solver: which rooms go on which floor, the sizes each room may
take, which rooms it may open into, and whether it needs a window (Phase 8, step 1 inputs).

Sources
- The Needs brief (Phase 6): projects.brief["rooms"] = the room list per floor with target sizes.
- Or a Project v1 (the golden set): its rooms per floor, plus a stair when there is more than one
  floor. Used by the tests and by anyone who has no brief yet.

Every floor also gets a lobby/passage (type "passage"). It is the place the stair lands on and
the rooms open from, so every room can be reached. Its size is free (3.5 to 6 ft wide).

Sizes: a room may be 10% smaller or larger than its target (roadmap), never below the KBTPR
minimum for its type, never narrower than 3/4 of its target width, and no side longer than
16 ft (the longest column bay in Phase 7, so no column has to stand inside a room).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from app.layout.context import U, to_u

AREA_TOL = 0.10
MAX_SIDE_FT = 16.0
DOOR_FT = 4.0                # a 3 ft door + room for a 9 in column at each end of the wall it is on
SMALL_DOOR_FT = 3.5          # a 2.5 ft door (toilets, store, laundry) + the same
SMALL_DOOR_TYPES = {"wc", "bath", "bath_wc", "store", "laundry"}
LOBBY_W = (4.0, 6.0)         # lobby/passage width range, ft

# KBTPR 2002 minimums from the rule pack (room.*.min_area / min_width)
MIN_SIZE = {
    "habitable": (100.0, 8.0), "kitchen": (50.0, 6.0), "wc": (15.0, 3.5), "bath": (15.0, 3.5),
    "bath_wc": (35.0, 4.5),
}
HABITABLE = {"bedroom", "living", "drawing", "dining", "lounge", "servant"}
TOILETS = {"wc", "bath", "bath_wc", "laundry"}
HUB_TYPES = ("passage", "lounge", "living", "dining")
VENT_PCT = {"habitable": 10.0, "kitchen": 15.0, "other_room": 7.5, "garage": 5.0}   # rule pack values
VENT_WC_SQFT = 2.0
WINDOW_MARGIN = 1.15         # windows are drawn 15% bigger than the rule minimum
WINDOW_HEIGHT_FT = 4.5       # sill 2.5 ft, head 7 ft (ASSUMED)

PARENTS = {
    "bedroom": ("passage", "lounge", "living"),
    "servant": ("passage", "kitchen", "porch"),
    "kitchen": ("passage", "lounge", "living", "dining"),
    "drawing": ("passage", "lounge", "living", "dining", "porch"),
    "wc": ("passage", "lounge", "living", "dining", "drawing"),
    "bath": ("passage", "lounge", "living", "dining"),
    "bath_wc": ("passage", "lounge", "living", "dining"),
    "store": ("kitchen", "passage", "lounge", "dining"),
    "laundry": ("kitchen", "passage", "lounge", "dining"),
    "prayer": ("passage", "lounge", "living", "dining"),
    "other": ("passage", "lounge", "living", "dining"),
    "garage": ("passage", "lounge", "drawing"),
    "stair": ("passage", "lounge", "living", "dining"),
    "porch": ("passage", "drawing", "lounge"),
}


def is_lift(rtype: str, name: str) -> bool:
    return rtype == "other" and "lift" in (name or "").lower()


@dataclass
class Room:
    id: str
    level: int
    type: str
    name: str
    w0: float                 # target width, ft
    l0: float                 # target length, ft
    owner: str | None = None  # an attached bath: the bedroom it opens from
    shared: str | None = None # "stair" / "lift": one rectangle on every floor
    hub_rank: int | None = None   # order among the rooms people walk through (0 = lobby)
    optional: bool = False
    fixed: bool = False       # size cannot change (stair, lift)
    why: str = ""
    sizes: list[tuple[int, int]] = field(default_factory=list)   # (w, h) in solver units
    # --- any-use fields (app/layout/spaces.py). The defaults keep the house behaviour unchanged.
    kind: str | None = None           # behaviour profile: sleep, work, hall, hub, wet, kitchen, service, parking, unit ...
    vent: str | None = "auto"         # "auto" = from the type; None = no window needed; else a VENT_PCT key / "wc"
    parent_types: tuple[str, ...] | None = None   # types it may open from; "hub" = any lobby/reception/hall
    column_ok: bool = False           # a column may stand inside it (open halls, parking, flats)
    span: bool = False                # may run through several bands (big halls, parking)
    front: int = 0                    # ground floor: 1 = likes the road side, 2 = must touch it
    qibla: bool = True                # toilet: keep the WC seat off the Qibla line
    light_soft: bool = False          # a window is wanted, not required (mechanical air allowed)
    drop: int = 99                    # order to drop it when the floor is too small (lower = first)
    pool: bool = False                # seats/cars/guests: the area may shrink to fit the floor
    use: str | None = None            # the floor's use (catalogue key)

    @property
    def area0(self) -> float:
        return self.w0 * self.l0

    @property
    def wet(self) -> str | None:
        if self.type in TOILETS:
            return "toilet"
        if self.type == "kitchen":
            return "kitchen"
        return None

    @property
    def vent_kind(self) -> str | None:
        if self.vent != "auto":
            return self.vent
        if self.type in HABITABLE:
            return "habitable"
        if self.type == "kitchen":
            return "kitchen"
        if self.type in ("wc", "bath", "bath_wc"):
            return "wc"
        if self.type in ("store", "laundry", "prayer"):
            return "other_room"
        if self.type == "garage":
            return "garage"
        return None

    def window_sqft(self, area_sqft: float) -> float:
        k = self.vent_kind
        if k is None:
            return 0.0
        if k == "wc":
            return round(VENT_WC_SQFT * WINDOW_MARGIN + 0.2, 1)
        return round(math.ceil(VENT_PCT[k] / 100 * area_sqft * WINDOW_MARGIN * 2) / 2, 1)

    def light_len_u(self, area_sqft: float) -> int:
        """Length of outside wall (solver units) the window needs."""
        k = self.vent_kind
        if k is None:
            return 0
        if k == "wc":
            return to_u(2.0)
        width = self.window_sqft(area_sqft) / WINDOW_HEIGHT_FT
        return to_u(math.ceil(width * 2) / 2 + 1.0)

    @property
    def parents(self) -> tuple[str, ...]:
        if self.owner:
            return ()
        if self.parent_types:
            return self.parent_types
        t = "other" if is_lift(self.type, self.name) else self.type
        return PARENTS.get(t, ("passage", "lounge", "living", "dining"))

    @property
    def door_ft(self) -> float:
        return SMALL_DOOR_FT if self.type in SMALL_DOOR_TYPES else DOOR_FT

    @property
    def door_w(self) -> float:
        return 2.5 if self.type in SMALL_DOOR_TYPES else 3.0

    def min_size(self) -> tuple[float, float]:
        if self.type in HABITABLE:
            return MIN_SIZE["habitable"]
        return MIN_SIZE.get(self.type, (0.0, 0.0))


def size_choices(r: Room, toilet_axes: list[str], front: str, max_n: int = 28) -> list[tuple[int, int]]:
    """Allowed (width along x, length along y) pairs, in solver units, nearest to the target first."""
    if r.fixed:
        a, b = to_u(r.w0), to_u(r.l0)
        return [(a, b)] if a == b else [(a, b), (b, a)]
    if r.type == "porch":                     # cars park side by side, at right angles to the road
        along, depth = to_u(r.w0), to_u(r.l0)
        out = []
        for d in range(depth - 2, depth + 3):
            out.append((along, d) if front in ("bottom", "top") else (d, along))
        return out
    min_area, min_w = r.min_size()
    lo = max(min_area, r.area0 * (1 - AREA_TOL))
    hi = max(r.area0 * (1 + AREA_TOL), lo * (1 + AREA_TOL))   # a room made smaller never goes under its minimum
    short0 = min(r.w0, r.l0)
    s_lo = max(min_w, 0.75 * short0, 3.0)
    ratio = 1.6 if r.type in HABITABLE else 2.2
    cands = []
    s = math.ceil(s_lo / U) * U
    while s <= MAX_SIDE_FT + 1e-9:
        lmin = max(s, lo / s)
        lmax = min(MAX_SIDE_FT, hi / s, s * ratio)
        l = math.ceil(lmin / U - 1e-9) * U
        while l <= lmax + 1e-9:
            area = s * l
            if lo - 1e-9 <= area <= hi + 1e-9:
                cost = abs(area - r.area0) / r.area0 + 0.5 * abs(l / s - max(r.w0, r.l0) / short0)
                cands.append((cost, s, l))
            l += U
        s += U
    cands.sort()
    out: list[tuple[int, int]] = []
    for _, s, l in cands:
        for w, h in ((s, l), (l, s)):
            if r.wet == "toilet" and r.type != "laundry" and w != h:
                axis = "x" if w > h else "y"
                if axis not in toilet_axes:
                    continue
            p = (to_u(w), to_u(h))
            if p not in out:
                out.append(p)
        if len(out) >= max_n:
            break
    return out


def lobby(level: int) -> Room:
    return Room(id=f"L{level}-lobby", level=level, type="passage", name="Lobby / passage", w0=4.0, l0=10.0,
                hub_rank=0, why="the stair lands here and rooms open from it")


def _finish(floors: dict[int, list[Room]]) -> dict[int, list[Room]]:
    for lv, rooms in floors.items():
        rank = 1
        for t in ("lounge", "living", "dining"):
            for r in rooms:
                if r.type == t and r.hub_rank is None:
                    r.hub_rank = rank
                    rank += 1
        rooms.insert(0, lobby(lv))
    return floors


def from_brief_rooms(rooms: dict) -> dict[int, list[Room]]:
    """projects.brief['rooms'] (Phase 6 room list) -> rooms per floor."""
    floors: dict[int, list[Room]] = {}
    for fl in rooms["floors"]:
        lv = int(fl["level"])
        out: list[Room] = []
        for r in fl["rooms"]:
            t, name = r["type"], r.get("name") or r["type"]
            room = Room(id=r["id"], level=lv, type=t, name=name, w0=float(r["width_ft"]), l0=float(r["length_ft"]),
                        why=r.get("why", ""))
            if t == "stair":
                room.shared, room.fixed = "stair", True
            elif is_lift(t, name):
                room.shared, room.fixed = "lift", True
            # the template always lists a bedroom's own bath straight after it
            if t in ("bath", "bath_wc") and out and out[-1].type == "bedroom" and not any(
                    x.owner == out[-1].id for x in out):
                room.owner = out[-1].id
            out.append(room)
        floors[lv] = out
    return _finish(floors)


NAMES = {"drawing": "Drawing room", "dining": "Dining room", "kitchen": "Kitchen", "lounge": "Lounge",
         "living": "Living room", "bedroom": "Bedroom", "bath_wc": "Bath", "bath": "Bath", "wc": "WC",
         "store": "Store", "servant": "Servant room", "prayer": "Prayer room", "laundry": "Laundry",
         "garage": "Garage", "porch": "Car porch", "passage": "Passage", "other": "Room"}


def from_project(project: dict) -> dict[int, list[Room]]:
    """A Project v1 (golden plan) -> rooms per floor. Baths pair with bedrooms in order."""
    floors: dict[int, list[Room]] = {}
    many = len(project["floors"]) > 1
    st = project.get("stair") or {"width_ft": 3.5}
    stair_w = max(7.0, 2 * float(st["width_ft"]) + 0.5)
    for fl in sorted(project["floors"], key=lambda f: f["level"]):
        lv = fl["level"]
        out: list[Room] = []
        beds = [i for i, r in enumerate(fl["rooms"]) if r["type"] == "bedroom"]
        counts: dict[str, int] = {}
        for i, r in enumerate(fl["rooms"]):
            t = r["type"]
            counts[t] = counts.get(t, 0) + 1
            name = NAMES.get(t, t) + (f" {counts[t]}" if sum(1 for x in fl["rooms"] if x["type"] == t) > 1 else "")
            out.append(Room(id=f"L{lv}-{i + 1}", level=lv, type=t, name=name, w0=float(r["width_ft"]),
                            l0=float(r["length_ft"])))
        bed_rooms = [out[i] for i in beds]
        for bath in [r for r in out if r.type in ("bath_wc", "bath")]:
            if bed_rooms:
                b = bed_rooms.pop(0)
                bath.owner = b.id
                bath.name = f"Bath ({b.name.lower()})"
        if many:
            out.append(Room(id=f"L{lv}-stair", level=lv, type="stair", name="Stair", w0=stair_w, l0=12.0,
                            shared="stair", fixed=True))
        floors[lv] = out
    return _finish(floors)


def drop_order(r: Room) -> int:
    """Which rooms go first when the floor is too small (lower = dropped first)."""
    order = {"store": 0, "laundry": 1, "prayer": 2, "other": 3, "dining": 4}
    if r.shared or r.type in ("passage", "stair") or r.owner:
        return 99
    if r.kind is not None:
        return r.drop
    return order.get(r.type, 99)
