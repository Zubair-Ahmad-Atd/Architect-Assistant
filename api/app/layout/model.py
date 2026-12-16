"""The layout model (Phase 8, steps 1 and 2): OR-Tools CP-SAT places every room of every floor
as a rectangle on a 6 inch grid. No AI: the same input and settings give plans of the same kind.

How a plan is built (the way most Karachi houses are drawn)
- The house is cut into BANDS running across the plot, one behind the other from the road
  (front) to the back. Each band is 3.5 to 16 ft deep. The band lines are the same on every
  floor, so they are full walls on every floor and become column lines in Phase 7: no column
  has to land inside a room.
- Rooms sit side by side in a band, each as deep as its band. Small rooms (toilets, store,
  laundry, lift, stair, cupboards) may take only the front or back part of a band, with another
  small room or a passage behind them.
- The lobby is a hall in one band or a corridor through several bands.
- Every floor is filled: the rooms add up to the floor's outline (left-over space is heavily
  penalised and reported).
- An upper floor uses the same width and all or some of the bands of the floor below (a terrace
  at the front or back), never more.

Hard rules (a plan that breaks one is never produced)
- Rooms inside the building box (plot minus setbacks), no overlaps, each room's area within 10%
  of its target, KBTPR minimum sizes, no side over 16 ft.
- The stair and the lift are the same rectangle on every floor.
- Wet stacks: every toilet sits on a drain stack (a point inside it or on its wall), and every
  stack has a toilet on it on every floor that has toilets: the toilets line up floor to floor.
  Kitchens line up the same way when more than one floor has a kitchen.
- Every room can be reached: it shares a wall long enough for a door (3.5 ft) with a room it may
  open from (a bedroom from the lobby or a lounge, an attached bath from its bedroom ...). The
  rooms people walk through (lobby, lounges, dining) chain back to the lobby, which the stair
  opens from on every floor.
- Ground floor: the main door is on the road (front) side; the drawing room and the car porch
  are on the front wall.
- A window for every room the KBTPR asks one for, on an outside wall long enough for it, on a side
  where a window may open (a road, park or drain side, or 3 ft or more from a neighbour's plot
  line), or on the airwell.
- Bedrooms never touch the wall facing a mosque or a school.
- Toilets run lengthwise at least 45 degrees off the Qibla line (WC seat never faces it or has
  its back to it).
- Footprint within the coverage limit and total floor area within FAR (the checker checks again).

Soft rules (the objective; each option leans on a different mix, see FLAVOURS)
- small, cheap outline, room sizes near their targets (or bigger, for "Roomy");
- daylight: habitable rooms on sunny / open sides (Phase 3 sun and view scores);
- privacy: bedrooms on private, quiet sides, a park side when there is one, not on the road;
- stair, lift, toilets and store towards the weakest (tight) side;
- kitchen next to dining; rooms open from the lobby rather than through other rooms.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from app.layout.context import WINDOW_GAP_FT, Context, to_u
from app.layout.program import AREA_TOL, DOOR_FT, HABITABLE, LOBBY_W, MAX_SIDE_FT, MIN_SIZE, Room

# Any use on any floor (app/layout/spaces.py): when a floor is not a house, bands may be deeper
# (longer beams) so classrooms, halls and parking fit. ASSUMED; the engineer checks the beams.
BIG_BAND_FT = 24.0
SPAN_RATIO = 4                # a hall or parking area may be up to 4 times as long as it is wide

BAND_MIN_FT = 3.5
BAND_MAX_FT = MAX_SIDE_FT
BACK_GAP_FT = 3.0             # a half-depth room leaves at least this much behind it
FILLERS = 2                   # spare pieces per floor (passage or cupboard) to fill leftovers
CUPBOARD_MAX_SQFT = 30.0
AIRWELL = {2: (5.0, 50.0), 5: (8.0, 100.0)}    # rule pack vent.airwell_habitable.*: width, area
HALF_TYPES = {"wc", "bath", "bath_wc", "store", "laundry", "stair", "passage", "other", "prayer", "porch"}
OPPOSITE = {"bottom": "top", "top": "bottom", "left": "right", "right": "left"}


@dataclass
class Flavour:
    key: str
    label: str
    gap: int = 40
    cost: int = 2
    size: int = 2
    big: int = 0
    light: int = 4
    privacy: int = 3
    core: int = 4
    adj: int = 30


FLAVOURS = [
    Flavour("balanced", "Balanced"),
    Flavour("daylight", "Most daylight", light=16, privacy=1, cost=1),
    Flavour("privacy", "Most private", privacy=16, light=1, core=1),
    Flavour("roomy", "Roomy", size=0, big=2, cost=0),
    Flavour("economy", "Lowest cost", cost=7, light=1, privacy=1, size=3),
]


@dataclass
class Placed:
    room: Room
    x: int
    y: int
    w: int
    h: int
    window_sqft: float = 0.0
    light: list[str] = field(default_factory=list)          # box sides (or "airwell") its window faces
    parent: str | None = None                               # the room it opens from


@dataclass
class Solution:
    levels: list[int]
    rooms: dict[int, list[Placed]]
    outline: dict[int, tuple[int, int, int, int]]           # per floor: x0, y0, x1, y1 (units, box frame)
    airwell: tuple[int, int, int, int] | None
    stacks: list[dict]
    bands: list[int]                                        # band lines across the depth (units from the front)
    lit: dict[int, dict[str, bool]]
    entrance: dict
    gaps: dict[int, int]
    status: str
    objective: float
    wall_time: float
    relaxed: list[str] = field(default_factory=list)
    dropped: list[str] = field(default_factory=list)
    frame: dict | None = None          # solver-frame values, so other floors can be pinned to this one


class Infeasible(Exception):
    pass


class _I:
    """One item (room, lobby, filler, airwell) in the solver: a rectangle in the front frame.
    u runs along the front, v runs from the front to the back."""

    def __init__(self, room, u, v, w, d, area, ui, vi, bands, pres=None):
        self.room, self.u, self.v, self.w, self.d, self.area = room, u, v, w, d, area
        self.ui, self.vi, self.bands, self.pres = ui, vi, bands, pres
        self.half = self.back = None
        self.lobby_adj = None


class LayoutModel:
    def __init__(self, ctx: Context, floors: dict[int, list[Room]], flavour: Flavour,
                 previous: list[Solution] | None = None, airwell: bool = True, relax: set[str] | None = None,
                 diversity: float = 1.0, pins: dict | None = None, city_rules: bool = True):
        """pins (any-use, floor by floor): values from a floor already solved that this model must
        keep: band depths "d"/"used", width "fu", stair/lift "shared", "stacks", "airwell",
        "below_on" (bands of the floor below) or "above_on" (a basement: bands of the floor above),
        "n_floors" (floors in the whole building)."""
        self.ctx, self.floors, self.fl = ctx, floors, flavour
        self.pins = pins or {}
        self.city_rules = city_rules       # False: no coverage / FAR limits (Karachi rules put aside)
        self.previous = previous or []
        self.relax = relax or set()
        self.diversity = diversity
        self.use_airwell = airwell
        self.m = cp_model.CpModel()
        self.levels = sorted(floors)
        self.obj: list = []
        f = ctx.front
        # frame: u along the front, v from the front to the back
        self.BW, self.BD = (ctx.W, ctx.H) if f in ("bottom", "top") else (ctx.H, ctx.W)
        self.fside = {"front": f, "back": OPPOSITE[f],
                      "uleft": {"bottom": "left", "top": "right", "left": "bottom", "right": "bottom"}[f],
                      "uright": {"bottom": "right", "top": "left", "left": "top", "right": "top"}[f]}
        axes = ctx.toilet_axes()
        u_axis = "x" if f in ("bottom", "top") else "y"
        self.toilet_long = None if len(axes) == 2 else ("u" if axes[0] == u_axis else "v")
        self.NB = max(2, min(7, math.ceil(self.BD / to_u(8.0))))
        self.ground = 0 if 0 in floors else (None if self.pins else min(floors))
        if self.pins.get("inside"):        # planning inside a flat: no main door, no car porch
            self.ground = None
        self.anyuse = self.pins.get("anyuse", any(r.kind is not None for rs in floors.values() for r in rs))
        self.big = self.pins.get("big", any(r.kind is not None and r.use not in (None, "house")
                                            for rs in floors.values() for r in rs))
        self.band_max = to_u(BIG_BAND_FT if self.big else BAND_MAX_FT)
        self.bay_aim = to_u(18 if self.big else 12)
        self.shared: dict[str, _I] = {}
        self.items: dict[int, list[_I]] = {}
        self.fillers: dict[int, list[_I]] = {}
        self.adj_cache: dict[str, cp_model.IntVar] = {}
        self.light_vars: dict[tuple, cp_model.IntVar] = {}
        self.parent_of: dict[tuple, list] = {}
        self.status = "NOT_SOLVED"
        self._build()

    # ------------------------------------------------------------------ bands and floors
    def _bands(self):
        m, NB = self.m, self.NB
        self.d = [m.NewIntVar(0, self.band_max, f"d{b}") for b in range(NB)]
        self.used = [m.NewBoolVar(f"used{b}") for b in range(NB)]
        for b in range(NB):
            m.Add(self.d[b] >= to_u(BAND_MIN_FT)).OnlyEnforceIf(self.used[b])
            m.Add(self.d[b] == 0).OnlyEnforceIf(self.used[b].Not())
            if b:
                m.AddImplication(self.used[b], self.used[b - 1])
        m.Add(self.used[0] == 1)
        P = self.pins
        if "d" in P:
            for b in range(NB):
                m.Add(self.d[b] == P["d"][b])
                m.Add(self.used[b] == P["used"][b])
        self.vline = []                        # v at the front of band b (linear expressions)
        acc = 0
        for b in range(NB):
            self.vline.append(acc)
            acc = acc + self.d[b]
        self.depth0 = m.NewIntVar(0, self.BD, "depth0")
        m.Add(self.depth0 == acc)
        for k, L in enumerate(self.pins.get("band_lines") or []):
            # inside a flat: the building's band (column) lines must be band lines here too
            hits = [m.NewBoolVar(f"bl{k}_{b}") for b in range(1, NB)]
            for b, h in zip(range(1, NB), hits):
                m.Add(self.vline[b] == L).OnlyEnforceIf(h)
                m.AddImplication(h, self.used[b])
            if self.pins.get("band_lines_soft"):
                any_hit = m.NewBoolVar(f"blh{k}")
                m.AddBoolOr(hits).OnlyEnforceIf(any_hit)
                self.obj.append(3000 * any_hit)       # a wall on the column line, if it can be done
            else:
                m.AddBoolOr(hits)
        self.on, self.fv0, self.fv1, self.farea = {}, {}, {}, {}
        self.fu0 = m.NewIntVar(0, self.BW, "fu0")
        self.fu1 = m.NewIntVar(0, self.BW, "fu1")
        self.fw = m.NewIntVar(to_u(8), self.BW, "fw")
        m.Add(self.fw == self.fu1 - self.fu0)
        if "fu" in P:
            m.Add(self.fu0 == P["fu"][0])
            m.Add(self.fu1 == P["fu"][1])
        if P.get("min_outline"):           # the ground floor must be big enough for the biggest floor above
            full = m.NewIntVar(0, self.BW * self.BD, "full_outline")
            m.AddMultiplicationEquality(full, [self.fw, self.depth0])
            m.Add(full >= min(P["min_outline"], self.BW * self.BD))
        prev = None
        for lv in self.levels:
            on = [m.NewBoolVar(f"on{lv}_{b}") for b in range(NB)]
            for b in range(NB):
                m.AddImplication(on[b], self.used[b])
                if prev is None and ("below_on" in P or "above_on" in P):
                    if "below_on" in P and not P["below_on"][b]:
                        m.Add(on[b] == 0)
                    if "above_on" in P and P["above_on"][b]:
                        m.Add(on[b] == 1)
                elif prev is None:
                    m.Add(on[b] == self.used[b])
                else:
                    m.AddImplication(on[b], prev[b])
                for c in range(b + 2, NB):
                    for k in range(b + 1, c):
                        m.AddBoolOr([on[b].Not(), on[c].Not(), on[k]])
            m.AddBoolOr(on)
            fv0 = m.NewIntVar(0, self.BD, f"fv0_{lv}")
            fv1 = m.NewIntVar(0, self.BD, f"fv1_{lv}")
            first = [m.NewBoolVar(f"first{lv}_{b}") for b in range(NB)]
            last = [m.NewBoolVar(f"last{lv}_{b}") for b in range(NB)]
            m.AddExactlyOne(first)
            m.AddExactlyOne(last)
            for b in range(NB):
                m.AddImplication(first[b], on[b])
                m.AddImplication(last[b], on[b])
                if b:
                    m.AddImplication(first[b], on[b - 1].Not())
                    m.AddBoolOr([on[b].Not(), on[b - 1], first[b]])
                else:
                    m.AddImplication(on[b], first[b])
                if b + 1 < NB:
                    m.AddImplication(last[b], on[b + 1].Not())
                    m.AddBoolOr([on[b].Not(), on[b + 1], last[b]])
                else:
                    m.AddImplication(on[b], last[b])
                m.Add(fv0 == self.vline[b]).OnlyEnforceIf(first[b])
                m.Add(fv1 == self.vline[b] + self.d[b]).OnlyEnforceIf(last[b])
            dep = m.NewIntVar(0, self.BD, f"dep{lv}")
            m.Add(dep == fv1 - fv0)
            fa = m.NewIntVar(0, self.BW * self.BD, f"fa{lv}")
            m.AddMultiplicationEquality(fa, [self.fw, dep])
            self.on[lv], self.fv0[lv], self.fv1[lv], self.farea[lv] = on, fv0, fv1, fa
            prev = on

    # ------------------------------------------------------------------ items
    def _band_item(self, room, lv_list: list[int], name: str, *, wr=None, dr=None, area=None,
                   half_ok=False, pres=None, fixed=None, ratio=None):
        """An item living in one band: full depth, or the front or back part of it."""
        m, NB = self.m, self.NB
        u = m.NewIntVar(0, self.BW, f"u_{name}")
        v = m.NewIntVar(0, self.BD, f"v_{name}")
        if fixed:
            a, b = fixed
            rot = m.NewBoolVar(f"rot_{name}")
            dom = cp_model.Domain.FromValues(sorted({a, b}))
            w = m.NewIntVarFromDomain(dom, f"w_{name}")
            d = m.NewIntVarFromDomain(dom, f"dd_{name}")
            m.Add(w == a).OnlyEnforceIf(rot.Not())
            m.Add(d == b).OnlyEnforceIf(rot.Not())
            m.Add(w == b).OnlyEnforceIf(rot)
            m.Add(d == a).OnlyEnforceIf(rot)
            ar = m.NewConstant(a * b)
        else:
            w = m.NewIntVar(wr[0], wr[1], f"w_{name}")
            d = m.NewIntVar(dr[0], dr[1], f"dd_{name}")
            ar = m.NewIntVar(area[0], area[1], f"a_{name}")
            m.AddMultiplicationEquality(ar, [w, d])
            if ratio:
                p, q = ratio            # long <= p/q * short
                m.Add(q * d <= p * w)
                m.Add(q * w <= p * d)
        ue = m.NewIntVar(0, self.BW, f"ue_{name}")
        ve = m.NewIntVar(0, self.BD, f"ve_{name}")
        if pres is None:
            ui = m.NewIntervalVar(u, w, ue, f"ui_{name}")
            vi = m.NewIntervalVar(v, d, ve, f"vi_{name}")
        else:
            ui = m.NewOptionalIntervalVar(u, w, ue, pres, f"ui_{name}")
            vi = m.NewOptionalIntervalVar(v, d, ve, pres, f"vi_{name}")
        bands = [m.NewBoolVar(f"in_{name}_{b}") for b in range(NB)]
        if pres is None:
            m.AddExactlyOne(bands)
        else:
            m.Add(sum(bands) == 1).OnlyEnforceIf(pres)
            m.Add(sum(bands) == 0).OnlyEnforceIf(pres.Not())
        half = m.NewBoolVar(f"half_{name}") if half_ok else None
        back = m.NewBoolVar(f"back_{name}") if half_ok else None
        for b in range(NB):
            for lv in lv_list:
                m.AddImplication(bands[b], self.on[lv][b])
            vb, db = self.vline[b], self.d[b]
            if half is None:
                m.Add(v == vb).OnlyEnforceIf(bands[b])
                m.Add(d == db).OnlyEnforceIf(bands[b])
            else:
                m.Add(v == vb).OnlyEnforceIf([bands[b], half.Not()])
                m.Add(d == db).OnlyEnforceIf([bands[b], half.Not()])
                m.Add(v == vb).OnlyEnforceIf([bands[b], half, back.Not()])
                m.Add(v + d == vb + db).OnlyEnforceIf([bands[b], half, back])
                m.Add(d + to_u(BACK_GAP_FT) <= db).OnlyEnforceIf([bands[b], half])
        if pres is None:
            m.Add(u >= self.fu0)
            m.Add(u + w <= self.fu1)
        else:
            m.Add(u >= self.fu0).OnlyEnforceIf(pres)
            m.Add(u + w <= self.fu1).OnlyEnforceIf(pres)
        it = _I(room, u, v, w, d, ar, ui, vi, bands, pres)
        it.half, it.back = half, back
        return it

    def _room_item(self, r: Room, lv: int) -> _I:
        if r.shared and r.shared in self.shared:
            return self.shared[r.shared]
        lvs = self.levels if r.shared else [lv]
        name = r.id if not r.shared else r.shared
        sq = to_u(1) ** 2
        half_ok = (r.type in HALF_TYPES or bool(r.shared)) and r.kind not in ("parking", "hall", "unit", "shop", "hub")
        if not r.span and "span_all" in self.relax and r.kind in ("work", "learn", "hub", "shop", "sleep") \
                and not r.shared:
            from dataclasses import replace as _replace
            r = _replace(r, span=True, column_ok=True, why="column allowed inside (floor below sets the grid)")
        if r.span:
            it = self._span_item(r, lvs, name)
        elif r.fixed:
            it = self._band_item(r, lvs, name, fixed=(to_u(r.w0), to_u(r.l0)), half_ok=half_ok)
        elif r.type == "porch":
            along, dep = to_u(r.w0), to_u(r.l0)
            it = self._band_item(r, lvs, name, wr=(along, along), dr=(dep - 2, dep + 2),
                                 area=(along * (dep - 2), along * (dep + 2)), half_ok=True)
        else:
            min_area, min_w = MIN_SIZE["habitable"] if r.type in HABITABLE else MIN_SIZE.get(r.type, (0.0, 0.0))
            lo = max(min_area, r.area0 * (1 - AREA_TOL))
            hi = max(r.area0, lo) * (1 + AREA_TOL)      # a room made smaller never goes under its minimum
            s_lo = max(min_w, 0.75 * min(r.w0, r.l0), 3.0)
            # depth is capped by the band (16 ft); a big room may run wider along its band
            big = max(self.band_max, to_u(max(r.w0, r.l0) * 1.05))
            ratio = (8, 5) if r.type in HABITABLE else (11, 5)
            it = self._band_item(r, lvs, name, wr=(to_u(s_lo), big), dr=(to_u(s_lo), big),
                                 area=(math.ceil(lo * sq), math.floor(hi * sq)), half_ok=half_ok, ratio=ratio)
            if r.wet == "toilet" and r.type != "laundry" and self.toilet_long and r.qibla:
                if self.toilet_long == "u":
                    self.m.Add(it.w >= it.d)
                else:
                    self.m.Add(it.d >= it.w)
        if r.shared:
            self.shared[r.shared] = it
            pin = self.pins.get("shared", {}).get(r.shared)
            if pin:
                for var, val in zip((it.u, it.v, it.w, it.d), pin):
                    self.m.Add(var == val)
        return it

    def _span_item(self, r: Room, lvs: list[int], n: str) -> _I:
        """A big open space (hall, open work area, parking, flat block) that may run through one
        or more bands, front to back. Columns on the band lines then stand inside it (allowed)."""
        m, NB = self.m, self.NB
        sq = to_u(1) ** 2
        lo = int(math.ceil(r.area0 * (1 - AREA_TOL) * sq))
        hi = int(math.floor(r.area0 * (1 + AREA_TOL) * sq))
        short = to_u(max(6.0, min(r.w0, r.l0) * 0.6))
        u = m.NewIntVar(0, self.BW, f"u_{n}")
        v = m.NewIntVar(0, self.BD, f"v_{n}")
        w = m.NewIntVar(min(short, self.BW), self.BW, f"w_{n}")
        d = m.NewIntVar(min(short, self.BD), self.BD, f"dd_{n}")
        ar = m.NewIntVar(lo, max(lo, hi), f"a_{n}")
        m.AddMultiplicationEquality(ar, [w, d])
        if r.kind == "unit":               # a flat is a compact block (at most 2 : 1)
            m.Add(w <= 2 * d)
            m.Add(d <= 2 * w)
        else:
            m.Add(w <= SPAN_RATIO * d)
            m.Add(d <= SPAN_RATIO * w)
        ue = m.NewIntVar(0, self.BW, f"ue_{n}")
        ve = m.NewIntVar(0, self.BD, f"ve_{n}")
        ui = m.NewIntervalVar(u, w, ue, f"ui_{n}")
        vi = m.NewIntervalVar(v, d, ve, f"vi_{n}")
        st = [m.NewBoolVar(f"sst_{n}_{b}") for b in range(NB)]
        en = [m.NewBoolVar(f"sen_{n}_{b}") for b in range(NB)]
        m.AddExactlyOne(st)
        m.AddExactlyOne(en)
        inb = [m.NewBoolVar(f"sin_{n}_{b}") for b in range(NB)]
        for b in range(NB):
            m.Add(v == self.vline[b]).OnlyEnforceIf(st[b])
            m.Add(v + d == self.vline[b] + self.d[b]).OnlyEnforceIf(en[b])
            for lv in lvs:
                m.AddImplication(inb[b], self.on[lv][b])
            started = sum(st[:b + 1])
            ended_before = sum(en[:b])
            m.Add(started - ended_before == 1).OnlyEnforceIf(inb[b])
            m.Add(started - ended_before == 0).OnlyEnforceIf(inb[b].Not())
        m.Add(u >= self.fu0)
        m.Add(u + w <= self.fu1)
        return _I(r, u, v, w, d, ar, ui, vi, inb)

    def _lobby(self, lv: int) -> _I:
        """A hall in one band, or a corridor (3.5 to 6 ft wide) through several bands."""
        m, NB = self.m, self.NB
        r = next(x for x in self.floors[lv] if x.type == "passage" and x.hub_rank == 0)
        n = r.id
        u = m.NewIntVar(0, self.BW, f"u_{n}")
        v = m.NewIntVar(0, self.BD, f"v_{n}")
        w = m.NewIntVar(to_u(LOBBY_W[0]), self.BW, f"w_{n}")
        d = m.NewIntVar(to_u(LOBBY_W[0]), self.BD, f"dd_{n}")
        ue = m.NewIntVar(0, self.BW, f"ue_{n}")
        ve = m.NewIntVar(0, self.BD, f"ve_{n}")
        ar = m.NewIntVar(0, self.BW * self.BD, f"a_{n}")
        m.AddMultiplicationEquality(ar, [w, d])
        ui = m.NewIntervalVar(u, w, ue, f"ui_{n}")
        vi = m.NewIntervalVar(v, d, ve, f"vi_{n}")
        st = [m.NewBoolVar(f"lst_{n}_{b}") for b in range(NB)]
        en = [m.NewBoolVar(f"len_{n}_{b}") for b in range(NB)]
        m.AddExactlyOne(st)
        m.AddExactlyOne(en)
        inb = [m.NewBoolVar(f"lin_{n}_{b}") for b in range(NB)]
        for b in range(NB):
            m.Add(v == self.vline[b]).OnlyEnforceIf(st[b])
            m.Add(v + d == self.vline[b] + self.d[b]).OnlyEnforceIf(en[b])
            m.AddImplication(inb[b], self.on[lv][b])
            started = sum(st[:b + 1])
            ended_before = sum(en[:b])
            m.Add(started - ended_before == 1).OnlyEnforceIf(inb[b])
            m.Add(started - ended_before == 0).OnlyEnforceIf(inb[b].Not())
        single = m.NewBoolVar(f"single_{n}")
        m.Add(sum(inb) == 1).OnlyEnforceIf(single)
        m.Add(sum(inb) >= 2).OnlyEnforceIf(single.Not())
        m.Add(w <= to_u(LOBBY_W[1])).OnlyEnforceIf(single.Not())
        if self.anyuse:                    # offices, schools ...: a hall, or a corridor running across the band
            wide = m.NewBoolVar(f"wide_{n}")
            m.Add(w <= to_u(14)).OnlyEnforceIf([single, wide.Not()])
            m.Add(d <= to_u(8)).OnlyEnforceIf(wide)
            m.AddImplication(wide, single)
        else:
            m.Add(w <= to_u(14)).OnlyEnforceIf(single)
        m.Add(u >= self.fu0)
        m.Add(u + w <= self.fu1)
        return _I(r, u, v, w, d, ar, ui, vi, inb)

    def _filler(self, lv: int, k: int) -> _I:
        pres = self.m.NewBoolVar(f"fp_{lv}_{k}")
        room = Room(f"L{lv}-fill{k + 1}", lv, "passage", "Passage", 0, 0, hub_rank=0)
        big = self.band_max
        it = self._band_item(room, [lv], f"fill{lv}_{k}", wr=(0, big), dr=(0, big), area=(0, big * big),
                             half_ok=True, pres=pres)
        self.m.Add(it.w >= to_u(3)).OnlyEnforceIf(pres)
        self.m.Add(it.d >= to_u(3)).OnlyEnforceIf(pres)
        self.m.Add(it.w == 0).OnlyEnforceIf(pres.Not())
        self.m.Add(it.d == 0).OnlyEnforceIf(pres.Not())
        narrow = self.m.NewBoolVar(f"fn_{lv}_{k}")         # a spare passage is a corridor, not a hall
        self.m.Add(it.w <= to_u(6)).OnlyEnforceIf(narrow)
        self.m.Add(it.d <= to_u(6)).OnlyEnforceIf(narrow.Not())
        return it

    def adjacent(self, a: _I, b: _I, length: int, name: str):
        """A bool that, when true, makes a and b share a wall at least `length` long."""
        m = self.m
        if name in self.adj_cache:
            return self.adj_cache[name]
        adj = m.NewBoolVar(f"adj_{name}")
        dirs = []
        for k, (p, q, axis) in enumerate(((a, b, "u"), (b, a, "u"), (a, b, "v"), (b, a, "v"))):
            t = m.NewBoolVar(f"adj_{name}_{k}")
            if axis == "u":
                m.Add(p.u + p.w == q.u).OnlyEnforceIf(t)
                m.Add(p.v + p.d >= q.v + length).OnlyEnforceIf(t)
                m.Add(q.v + q.d >= p.v + length).OnlyEnforceIf(t)
                m.Add(p.d >= length).OnlyEnforceIf(t)
                m.Add(q.d >= length).OnlyEnforceIf(t)
            else:
                m.Add(p.v + p.d == q.v).OnlyEnforceIf(t)
                m.Add(p.u + p.w >= q.u + length).OnlyEnforceIf(t)
                m.Add(q.u + q.w >= p.u + length).OnlyEnforceIf(t)
                m.Add(p.w >= length).OnlyEnforceIf(t)
                m.Add(q.w >= length).OnlyEnforceIf(t)
            dirs.append(t)
        m.AddBoolOr(dirs).OnlyEnforceIf(adj)
        self.adj_cache[name] = adj
        return adj

    # ------------------------------------------------------------------ build
    def _build(self):
        m, ctx = self.m, self.ctx
        self._bands()
        for lv in self.levels:
            items = [self._lobby(lv)]
            for r in self.floors[lv]:
                if r.type == "passage" and r.hub_rank == 0:
                    continue
                items.append(self._room_item(r, lv))
            self.items[lv] = items
            self.fillers[lv] = [self._filler(lv, k) for k in range(FILLERS)]

        self.aw = None
        if "airwell" in self.pins and self.pins["airwell"] is None:
            self.use_airwell = False
        if self.use_airwell:
            nfl = self.pins.get("n_floors", len(self.levels))
            wmin, amin = AIRWELL[2] if nfl <= 2 else AIRWELL[5]
            pres = m.NewBoolVar("airwell")
            sq = to_u(1) ** 2
            aw = self._band_item(None, self.levels, "airwell", wr=(to_u(wmin), to_u(wmin + 6)),
                                 dr=(to_u(wmin), to_u(16)), area=(int(amin * sq), int(amin * 1.6 * sq)),
                                 half_ok=True, pres=pres)
            for lv in self.levels:
                m.Add(aw.u >= self.fu0 + to_u(1)).OnlyEnforceIf(pres)
                m.Add(aw.u + aw.w <= self.fu1 - to_u(1)).OnlyEnforceIf(pres)
                m.Add(aw.v >= self.fv0[lv] + to_u(1)).OnlyEnforceIf(pres)
                m.Add(aw.v + aw.d <= self.fv1[lv] - to_u(1)).OnlyEnforceIf(pres)
            self.aw = aw
            self.obj.append(-200 * max(1, self.fl.cost) * pres)
            if self.pins.get("airwell"):
                if "airwell_free" in self.relax:
                    self.obj.append(2000 * pres)   # keep it open if at all possible
                else:
                    m.Add(pres == 1)
                for var, val in zip((aw.u, aw.v, aw.w, aw.d), self.pins["airwell"]):
                    m.Add(var == val).OnlyEnforceIf(pres)

        for lv in self.levels:
            its = self.items[lv] + self.fillers[lv] + ([self.aw] if self.aw is not None else [])
            m.AddNoOverlap2D([i.ui for i in its], [i.vi for i in its])

        sq = to_u(1) ** 2
        self.gap = {}
        room_total = []
        for lv in self.levels:
            rooms_area = sum(i.area for i in self.items[lv]) + sum(i.area for i in self.fillers[lv])
            used = rooms_area
            if self.aw is not None:
                awa = m.NewIntVar(0, self.BW * self.BD, f"awa{lv}")
                m.Add(awa == self.aw.area).OnlyEnforceIf(self.aw.pres)
                m.Add(awa == 0).OnlyEnforceIf(self.aw.pres.Not())
                used = used + awa
            gap = m.NewIntVar(0, self.BW * self.BD, f"gap{lv}")
            m.Add(gap == self.farea[lv] - used)
            self.gap[lv] = gap
            self.obj.append(-self.fl.gap * gap)
            self.obj.append(-self.fl.cost * self.farea[lv])
            if lv >= 0:                      # basements do not count in the FAR
                room_total.append(rooms_area)
            for f in self.fillers[lv]:
                self.obj.append(-12 * f.area)
        if self.ground is not None and self.city_rules:
            m.Add(self.farea[self.ground] <= int(ctx.coverage_cap_sqft * sq))
        if ctx.far_total_sqft != float("inf") and room_total and self.city_rules:
            m.Add(sum(room_total) <= int(ctx.far_total_sqft * sq))
        for b in range(self.NB):                     # bays near 12 ft keep beams ordinary
            dev = m.NewIntVar(0, self.band_max, f"bdev{b}")
            m.AddAbsEquality(dev, self.d[b] - self.bay_aim)
            self.obj.append(-2 * dev)

        door = to_u(DOOR_FT)
        self._access(door)
        if self.pins.get("entry"):
            self._entry(to_u(DOOR_FT))
        if self.ground is not None:
            self._entrance(door)
        self._light()
        self._stacks()
        self._preferences()
        self._diversity()
        m.Maximize(sum(self.obj))

    # ------------------------------------------------------------------ reachability
    def _entry(self, door: int):
        """Inside a flat: its entry hall must touch the wall it shares with the corridor, along
        the part of that wall the corridor covers (so the flat's front door opens on the corridor)."""
        m = self.m
        side, lo, hi = self.pins["entry"]
        for lv in self.levels:
            lob = self.items[lv][0]
            if side in ("front", "back"):
                m.Add(lob.v == 0) if side == "front" else m.Add(lob.v + lob.d == self.BD)
                m.Add(lob.u + lob.w >= lo + door)
                m.Add(lob.u <= hi - door)
            else:
                m.Add(lob.u == 0) if side == "uleft" else m.Add(lob.u + lob.w == self.BW)
                m.Add(lob.v + lob.d >= lo + door)
                m.Add(lob.v <= hi - door)

    def _access(self, door: int):
        m = self.m
        for lv in self.levels:
            its = self.items[lv]
            by_id = {i.room.id: i for i in its}
            lobby = its[0]
            for it in its[1:]:
                r = it.room
                if r.hub_rank:
                    cands = [p for p in its if p.room.hub_rank is not None and p.room.hub_rank < r.hub_rank]
                elif r.owner:
                    cands = [by_id[r.owner]] if r.owner in by_id else []
                else:
                    allowed = set(r.parents)
                    cands = [p for p in its if p is not it and not p.room.owner
                             and (p.room.type in allowed or ("hub" in allowed and p.room.hub_rank is not None))
                             and (p.room.type != "porch" or lv == self.ground)]
                if not cands:
                    raise Infeasible(f"{r.name} has no room it can open from")
                opts = []
                for p in cands:
                    a = self.adjacent(it, p, to_u(r.door_ft), f"{lv}_{r.shared or r.id}_{p.room.id}")
                    opts.append((p.room.id, a))
                    if p is lobby:
                        self.obj.append(4 * a)
                m.AddBoolOr([a for _, a in opts])
                self.parent_of[(lv, r.id)] = opts
            for f in self.fillers[lv]:
                a = self.adjacent(f, lobby, to_u(3), f"{lv}_{f.room.id}_lobby")
                small = m.NewBoolVar("")
                m.Add(f.area <= int(CUPBOARD_MAX_SQFT * to_u(1) ** 2)).OnlyEnforceIf(small)
                m.AddBoolOr([f.pres.Not(), a, small])
                f.lobby_adj = a

    def _entrance(self, door: int):
        m = self.m
        its = self.items[self.ground]
        lobby = its[0]
        direct = m.NewBoolVar("ent_direct")
        m.Add(lobby.v == 0).OnlyEnforceIf(direct)
        ways = [direct]
        self.entrance_vars = {"direct": direct}
        for it in its:
            if it.room.type == "porch":
                m.Add(it.v == 0)
                a = self.adjacent(lobby, it, door, "ent_porch")
                ways.append(a)
                self.entrance_vars[it.room.id] = a
            if it.room.front == 2:              # parking and shops open on the road
                if "front_soft" in self.relax:
                    t = m.NewBoolVar("")
                    m.Add(it.v == 0).OnlyEnforceIf(t)
                    self.obj.append(400 * t)
                else:
                    m.Add(it.v == 0)
                if it.room.kind == "parking":
                    a = self.adjacent(lobby, it, door, f"ent_{it.room.id}")
                    ways.append(a)
                    self.entrance_vars[it.room.id] = a
            elif it.room.front == 1:
                t = m.NewBoolVar("")
                m.Add(it.v == 0).OnlyEnforceIf(t)
                self.obj.append(60 * t)
            if it.room.type == "drawing":
                if "drawing_front" in self.relax:
                    t = m.NewBoolVar("")
                    m.Add(it.v == 0).OnlyEnforceIf(t)
                    self.obj.append(400 * t)
                else:
                    m.Add(it.v == 0)
        m.AddBoolOr(ways)

    # ------------------------------------------------------------------ light
    def _light(self):
        m, ctx = self.m, self.ctx
        need_gap = to_u(WINDOW_GAP_FT)
        gaps = {k: to_u(ctx.sides[s].gap_ft) for k, s in self.fside.items()}
        self.lit = {}
        for lv in self.levels:
            dist = {"front": self.fv0[lv] + gaps["front"], "back": (self.BD - self.fv1[lv]) + gaps["back"],
                    "uleft": self.fu0 + gaps["uleft"], "uright": (self.BW - self.fu1) + gaps["uright"]}
            lits = {}
            for k, s in self.fside.items():
                b = m.NewBoolVar(f"lit{lv}_{k}")
                if not ctx.sides[s].public:
                    m.Add(dist[k] >= need_gap).OnlyEnforceIf(b)
                lits[k] = b
            self.lit[lv] = lits
            if lv < 0:                         # below ground: no windows (mechanical air)
                continue
            for it in self.items[lv][1:]:
                r = it.room
                if r.vent_kind is None:
                    continue
                # all_soft (any use, last steps): every room may use a fan / AC when no wall can take a window
                soft = (r.light_soft and "light_soft" in self.relax) or "all_soft" in self.relax
                need = self._need(r)
                ways = []
                for k, s in self.fside.items():
                    if r.type == "bedroom" and ctx.sides[s].tag in ("mosque", "school"):
                        continue
                    t = m.NewBoolVar(f"lt{lv}_{r.id}_{k}")
                    m.AddImplication(t, lits[k])
                    if k == "front":
                        m.Add(it.v == self.fv0[lv]).OnlyEnforceIf(t)
                        m.Add(it.w >= need).OnlyEnforceIf(t)
                    elif k == "back":
                        m.Add(it.v + it.d == self.fv1[lv]).OnlyEnforceIf(t)
                        m.Add(it.w >= need).OnlyEnforceIf(t)
                    elif k == "uleft":
                        m.Add(it.u == self.fu0).OnlyEnforceIf(t)
                        m.Add(it.d >= need).OnlyEnforceIf(t)
                    else:
                        m.Add(it.u + it.w == self.fu1).OnlyEnforceIf(t)
                        m.Add(it.d >= need).OnlyEnforceIf(t)
                    ways.append(t)
                    self.light_vars[(lv, r.id, s)] = t
                    self._score_light(it, s, t)
                if self.aw is not None:
                    t = self.adjacent(it, self.aw, need, f"aw{lv}_{r.id}")
                    m.AddImplication(t, self.aw.pres)
                    ways.append(t)
                    self.light_vars[(lv, r.id, "airwell")] = t
                    self.obj.append(self.fl.light * (12 if r.vent_kind == "habitable" else 3) * t)
                if soft:
                    if ways:                       # a wish: rewarded, not required
                        got = m.NewBoolVar(f"soft_{lv}_{r.id}")
                        m.AddBoolOr(ways).OnlyEnforceIf(got)
                        self.obj.append(60 * max(1, self.fl.light) * got)
                    continue
                if not ways:
                    raise Infeasible(f"{r.name} cannot get a window")
                m.AddBoolOr(ways)
                if r.type == "bedroom":
                    one = to_u(1)
                    for k, s in self.fside.items():
                        if ctx.sides[s].tag not in ("mosque", "school"):
                            continue
                        if k == "front":
                            m.Add(it.v >= self.fv0[lv] + one)
                        elif k == "back":
                            m.Add(it.v + it.d <= self.fv1[lv] - one)
                        elif k == "uleft":
                            m.Add(it.u >= self.fu0 + one)
                        else:
                            m.Add(it.u + it.w <= self.fu1 - one)

    @staticmethod
    def _need(r: Room) -> int:
        """Outside wall length the window needs (units), from the largest area the room may take."""
        n = r.light_len_u(r.area0 if r.fixed else r.area0 * (1 + AREA_TOL))
        if r.kind in ("unit", "hall"):     # a flat or hall has windows on more than one wall
            n = min(n, to_u(12))
        return n

    def _score_light(self, it: _I, s: str, t):
        r, sd = it.room, self.ctx.sides[s]
        weight = 3 if r.vent_kind == "habitable" else 1
        self.obj.append(int(round(self.fl.light * weight * (sd.scores["sun"] + 0.5 * sd.scores["view"]))) * t)
        if r.type in ("bedroom", "servant"):
            p = sd.scores["privacy"] + sd.scores["noise"] + (4 if sd.tag == "park" else 0)
            self.obj.append(int(round(self.fl.privacy * 2 * p)) * t)
            if sd.tag == "road":
                self.obj.append(-self.fl.privacy * 8 * t)
        if r.type == "drawing" and s == self.ctx.front:
            self.obj.append(10 * t)

    # ------------------------------------------------------------------ wet stacks
    def _stacks(self):
        m = self.m
        self.stack_vars = []
        toilets = {lv: [i for i in self.items[lv] if i.room.wet == "toilet"] for lv in self.levels}
        kitchens = {lv: [i for i in self.items[lv] if i.room.wet == "kitchen"] for lv in self.levels}
        counts = [sum(1 for i in toilets[lv] if i.room.type != "laundry") for lv in self.levels if toilets[lv]]
        groups = []
        pinned = self.pins.get("stacks")
        have = set()
        for st in pinned or []:
            if st[0] == "toilet" or any(kitchens[lv] for lv in self.levels):
                self.stack_vars.append((st[0], st[1], m.NewConstant(st[2]), m.NewConstant(st[3])))
            have.add(st[0])
        if True:
            if counts and "toilet" not in have:
                groups += [("toilet", k) for k in range(max(1, min(2, min(counts))))]
            if "kitchen" not in have and (sum(1 for lv in self.levels if kitchens[lv]) >= 2
                                          or (self.anyuse and any(kitchens.values()))):
                groups.append(("kitchen", 0))
            for kind, k in groups:
                self.stack_vars.append((kind, k, m.NewIntVar(0, self.BW, f"su_{kind}{k}"),
                                        m.NewIntVar(0, self.BD, f"sv_{kind}{k}")))
        for lv in self.levels:
            for kind, rooms in (("toilet", toilets[lv]), ("kitchen", kitchens[lv])):
                mine = [(k, su, sv) for kd, k, su, sv in self.stack_vars if kd == kind]
                if not rooms or not mine:
                    continue
                on: dict[int, list] = {}
                for it in rooms:
                    cs = []
                    for k, su, sv in mine:
                        c = m.NewBoolVar(f"st{lv}_{it.room.id}_{kind}{k}")
                        m.Add(su >= it.u).OnlyEnforceIf(c)
                        m.Add(su <= it.u + it.w).OnlyEnforceIf(c)
                        m.Add(sv >= it.v).OnlyEnforceIf(c)
                        m.Add(sv <= it.v + it.d).OnlyEnforceIf(c)
                        cs.append(c)
                        on.setdefault(k, []).append(c)
                    if self.anyuse:
                        # many toilets (hotel, school): each one near a stack is a wish, not a must
                        near = m.NewBoolVar("")
                        m.AddBoolOr(cs).OnlyEnforceIf(near)
                        self.obj.append(40 * near)
                    else:
                        m.AddBoolOr(cs)
                for k, _, _ in mine:
                    if self.anyuse and (k > 0 or kind == "kitchen"):
                        hit = m.NewBoolVar("")
                        m.AddBoolOr(on[k]).OnlyEnforceIf(hit)
                        self.obj.append(150 * hit)
                    else:
                        m.AddBoolOr(on[k])      # the first stack has a toilet on every floor with toilets

    # ------------------------------------------------------------------ preferences
    def _preferences(self):
        m, ctx = self.m, self.ctx
        weak = next(k for k, s in self.fside.items() if s == ctx.weak)
        for lv in self.levels:
            for it in self.items[lv]:
                r = it.room
                core = r.type in ("stair", "store", "wc", "bath", "bath_wc", "laundry") or r.shared == "lift"
                if core and not (r.shared and lv != self.levels[0]):
                    c = {"front": 2 * it.v + it.d, "back": 2 * (self.BD - it.v) - it.d,
                         "uleft": 2 * it.u + it.w, "uright": 2 * (self.BW - it.u) - it.w}[weak]
                    self.obj.append(-self.fl.core * c)
                    if r.shared == "stair" and "stair_weak" not in self.relax:
                        # hard: the stair's centre is in the half of the house next to the weak side
                        m.Add(c <= (self.BD if weak in ("front", "back") else self.BW))
                if r.type not in ("passage", "porch") and not r.fixed:
                    dev = m.NewIntVar(0, self.BW * self.BD, "")
                    m.AddAbsEquality(dev, it.area - int(r.area0 * to_u(1) ** 2))
                    self.obj.append(-self.fl.size * dev)
                    if self.fl.big and r.vent_kind == "habitable":
                        self.obj.append(self.fl.big * it.area)
            kit = [i for i in self.items[lv] if i.room.type == "kitchen"]
            din = [i for i in self.items[lv] if i.room.type == "dining"]
            for k in kit:
                for d in din:
                    self.obj.append(self.fl.adj * self.adjacent(k, d, to_u(DOOR_FT), f"{lv}_{k.room.id}_{d.room.id}"))

    # ------------------------------------------------------------------ diversity
    def _diversity(self):
        if not self.previous:
            return
        m = self.m
        keys = []
        for lv in self.levels:
            for it in self.items[lv]:
                r = it.room
                if r.shared and lv != self.levels[0]:
                    continue
                if r.type in ("stair", "drawing", "lounge", "living", "dining", "kitchen", "bedroom") or r.shared \
                        or r.kind in ("work", "learn", "hall", "hub", "unit", "shop", "parking", "sleep"):
                    keys.append((lv, it))
        if not keys:
            return
        need = int(self.diversity * (self.BW + self.BD) * max(1.0, len(keys) / 4))
        for p in self.previous:
            pos = {(lv, pl.room.id): pl for lv, rooms in p.rooms.items() for pl in rooms}
            terms = []
            for lv, it in keys:
                pl = pos.get((lv, it.room.id))
                if pl is None:
                    continue
                cu, cv = self._frame_center(pl)
                du = m.NewIntVar(0, 2 * self.BW, "")
                dv = m.NewIntVar(0, 2 * self.BD, "")
                m.AddAbsEquality(du, 2 * it.u + it.w - cu)
                m.AddAbsEquality(dv, 2 * it.v + it.d - cv)
                terms += [du, dv]
            if terms:
                m.Add(sum(terms) >= need)

    # ------------------------------------------------------------------ frame <-> box
    def to_box(self, u: int, v: int, w: int, d: int) -> tuple[int, int, int, int]:
        f, W, H = self.ctx.front, self.ctx.W, self.ctx.H
        if f == "bottom":
            return u, v, w, d
        if f == "top":
            return W - u - w, H - v - d, w, d
        if f == "left":
            return v, u, d, w
        return W - v - d, u, d, w

    def _frame_center(self, pl: Placed) -> tuple[int, int]:
        """2 x the centre of a placed room, in the frame (u, v)."""
        f, W, H = self.ctx.front, self.ctx.W, self.ctx.H
        cx, cy = 2 * pl.x + pl.w, 2 * pl.y + pl.h
        if f == "bottom":
            return cx, cy
        if f == "top":
            return 2 * W - cx, 2 * H - cy
        if f == "left":
            return cy, cx
        return cy, 2 * W - cx

    # ------------------------------------------------------------------ solve
    def solve(self, seconds: float, threads: int = 8) -> Solution | None:
        s = cp_model.CpSolver()
        s.parameters.max_time_in_seconds = max(0.5, seconds)
        s.parameters.num_workers = max(1, threads)
        s.parameters.random_seed = 7
        st = s.Solve(self.m)
        self.status = s.StatusName(st)
        if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return None
        return self._extract(s)

    def _extract(self, s: cp_model.CpSolver) -> Solution:
        V = s.Value
        rooms: dict[int, list[Placed]] = {}
        sq = to_u(1) ** 2
        for lv in self.levels:
            out = []
            for it in self.items[lv]:
                r = it.room
                x, y, w, h = self.to_box(V(it.u), V(it.v), V(it.w), V(it.d))
                pl = Placed(r, x, y, w, h)
                pl.light = [k[2] for k, var in self.light_vars.items() if k[0] == lv and k[1] == r.id and V(var)]
                pl.window_sqft = r.window_sqft(w * h / sq) if pl.light else 0.0
                for pid, a in self.parent_of.get((lv, r.id), []):
                    if V(a):
                        pl.parent = pid
                        break
                out.append(pl)
            for k, f in enumerate(self.fillers[lv]):
                if V(f.pres):
                    x, y, w, h = self.to_box(V(f.u), V(f.v), V(f.w), V(f.d))
                    if V(f.lobby_adj):
                        rm = Room(f"L{lv}-pass{k + 1}", lv, "passage", "Passage", 0, 0, hub_rank=0)
                        out.append(Placed(rm, x, y, w, h, parent=f"L{lv}-lobby"))
                    else:
                        rm = Room(f"L{lv}-cup{k + 1}", lv, "other", "Cupboard / duct", 0, 0)
                        out.append(Placed(rm, x, y, w, h))
            rooms[lv] = out
        outline = {}
        fu0, fu1 = V(self.fu0), V(self.fu1)
        for lv in self.levels:
            x, y, w, h = self.to_box(fu0, V(self.fv0[lv]), fu1 - fu0, V(self.fv1[lv]) - V(self.fv0[lv]))
            outline[lv] = (x, y, x + w, y + h)
        aw = None
        if self.aw is not None and V(self.aw.pres):
            aw = self.to_box(V(self.aw.u), V(self.aw.v), V(self.aw.w), V(self.aw.d))
        stacks = []
        for kind, k, su, sv in self.stack_vars:
            x, y, _, _ = self.to_box(V(su), V(sv), 0, 0)
            stacks.append({"kind": kind, "x": x, "y": y})
        lit = {lv: {self.fside[k]: bool(V(b)) for k, b in self.lit[lv].items()} for lv in self.levels}
        ent = {"via": next((k for k, var in getattr(self, "entrance_vars", {}).items() if V(var)), "direct")}
        bands, acc = [0], 0
        for b in range(self.NB):
            if V(self.used[b]):
                acc += V(self.d[b])
                bands.append(acc)
        frame = {"d": [V(x) for x in self.d], "used": [V(x) for x in self.used], "fu": (fu0, fu1),
                 "on": {lv: [V(x) for x in self.on[lv]] for lv in self.levels},
                 "shared": {k: (V(it.u), V(it.v), V(it.w), V(it.d)) for k, it in self.shared.items()},
                 "stacks": [(kind, k, V(su), V(sv)) for kind, k, su, sv in self.stack_vars],
                 "airwell": (V(self.aw.u), V(self.aw.v), V(self.aw.w), V(self.aw.d))
                 if self.aw is not None and V(self.aw.pres) else None,
                 "big": self.big, "anyuse": self.anyuse}
        return Solution(self.levels, rooms, outline, aw, stacks, bands, lit, ent,
                        {lv: V(g) for lv, g in self.gap.items()}, self.status, s.ObjectiveValue(), s.WallTime(),
                        relaxed=sorted(self.relax), frame=frame)
