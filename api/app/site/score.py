"""Side scores (Phase 3, step 4).

Every side of the plot gets five scores from 0 to 10. Higher is always better:

    access   how easily people and cars get in from this side
    view     how pleasant it is to look out of this side
    privacy  how hard it is for others to look in
    noise    how QUIET this side is (10 = quiet)
    sun      good daylight without harsh heat, for Karachi (about 25° N)

The numbers come from simple, written-down rules so an architect can read and change them.
They are a starting point for later phases (where to put the entrance, the drawing room,
windows, the stair), not a final answer.

Direction: each side faces along its outward normal. north_deg says where north points,
measured clockwise from "up" on the drawing. So with north_deg = 0 a side whose outside
is up faces north; with north_deg = 90 (north to the right) the same side faces west.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from app.site.models import Edge, EdgeTag, Site

CRITERIA = ("access", "view", "privacy", "noise", "sun")
COMPASS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")

# Daylight quality by the direction a side faces, for Karachi. North: steady light, no glare.
# South: winter sun, easy to shade with a chajja. East: mild morning sun. West: hot afternoon sun.
SUN_BY_DIRECTION = {"N": 8, "NE": 7, "E": 6, "SE": 6.5, "S": 7, "SW": 4, "W": 2, "NW": 5}

# Base scores by tag. Roads, buildings and flags are adjusted below.
BASE = {
    #               access view privacy noise
    EdgeTag.road:     (0,    4,   3,      0),   # access and noise depend on road width
    EdgeTag.park:     (2,   10,   4,      6),
    EdgeTag.building: (0,    3,   6,      8),   # view and privacy depend on gap and height
    EdgeTag.mosque:   (0,    5,   5,      3),   # loudspeakers five times a day
    EdgeTag.school:   (0,    4,   2,      3),   # many people, crowds at start and end of day
    EdgeTag.nala:     (0,    0,   7,      8),   # open drain: smell and mosquitoes, but nobody looks in
    EdgeTag.open:     (1,    6,   6,      8),   # empty plot: open for now
}


@dataclass
class SideScore:
    index: int
    tag: str
    faces: str                 # compass direction, e.g. "SW"
    bearing_deg: float         # 0 = north, 90 = east
    length_ft: float
    access: float
    view: float
    privacy: float
    noise: float
    sun: float
    total: float               # plain average of the five
    reasons: list[str]


def clamp(v: float) -> float:
    return round(max(0.0, min(10.0, v)), 1)


def bearing_of(normal: tuple[float, float], north_deg: float) -> float:
    """Compass bearing (0 = N, clockwise) of a direction given in drawing coordinates (y up)."""
    nx, ny = normal
    clockwise_from_up = math.degrees(math.atan2(nx, ny)) % 360.0
    return (clockwise_from_up - north_deg) % 360.0


def compass(bearing: float) -> str:
    return COMPASS[int(((bearing % 360) + 22.5) // 45) % 8]


def sun_for(bearing: float) -> float:
    """Interpolate SUN_BY_DIRECTION between the eight compass points."""
    b = bearing % 360.0
    i = int(b // 45) % 8
    t = (b - i * 45) / 45
    a, c = SUN_BY_DIRECTION[COMPASS[i]], SUN_BY_DIRECTION[COMPASS[(i + 1) % 8]]
    return a + (c - a) * t


def score_edge(edge: Edge, bearing: float) -> tuple[dict[str, float], list[str]]:
    access, view, privacy, noise = BASE[edge.tag]
    sun = sun_for(bearing)
    why: list[str] = []

    if edge.tag == EdgeTag.road:
        w = edge.road_width_ft or 0
        access = 4 + min(6.0, w / 10)            # 20 ft lane 6, 40 ft road 8, 60 ft+ 10
        noise = 8 - min(6.0, w / 10)             # wider road, more traffic
        view = 4 + min(3.0, w / 20)              # wider road, more open view
        why.append(f"{w:g} ft road")

    if edge.tag == EdgeTag.building:
        gap = edge.gap_ft if edge.gap_ft is not None else 0.0
        h = edge.neighbour_height_ft if edge.neighbour_height_ft is not None else 20.0
        view = 1 + min(4.0, gap / 5) - min(2.0, max(0.0, h - 20) / 10)
        privacy = 7 - min(4.0, h / 12) + min(2.0, gap / 10)
        why.append(f"neighbour {h:g} ft high, {gap:g} ft away")

    # A tall wall close by blocks sky and sun, whatever the direction.
    if edge.tag in (EdgeTag.building, EdgeTag.mosque, EdgeTag.school):
        h = edge.neighbour_height_ft
        if h is None:
            h = 20.0 if edge.tag == EdgeTag.building else 15.0
        gap = edge.gap_ft if edge.gap_ft is not None else (0.0 if edge.tag == EdgeTag.building else 10.0)
        ratio = h / max(gap, 1.0)
        block = min(0.85, ratio / 8)
        if block > 0.05:
            sun *= 1 - block
            why.append(f"sun cut {round(block * 100)}% by the neighbour")

    # Their ground higher than ours: they look down into the plot.
    if edge.level_diff_ft > 0:
        privacy -= min(3.0, edge.level_diff_ft / 2)
        why.append(f"their ground {edge.level_diff_ft:g} ft higher")

    if edge.noisy:
        noise -= 4
        why.append("marked noisy")
    if edge.privacy:
        privacy -= 3
        why.append("marked overlooked")

    return {
        "access": clamp(access), "view": clamp(view), "privacy": clamp(privacy),
        "noise": clamp(noise), "sun": clamp(sun),
    }, why


def score_site(site: Site) -> list[SideScore]:
    shape = site.shape
    out = []
    for i, edge in enumerate(site.edges):
        bearing = bearing_of(shape.outward_normal(i), site.north_deg)
        s, why = score_edge(edge, bearing)
        out.append(SideScore(
            index=i, tag=edge.tag.value, faces=compass(bearing), bearing_deg=round(bearing, 1),
            length_ft=round(shape.side_lengths_ft[i], 2), **s,
            total=round(sum(s.values()) / len(s), 1), reasons=why,
        ))
    return out


def best_sides(scores: list[SideScore]) -> dict[str, int]:
    """Index of the best side for each criterion (first one wins a tie)."""
    return {c: max(scores, key=lambda s: getattr(s, c)).index for c in CRITERIA}


def scores_dict(site: Site) -> dict:
    scores = score_site(site)
    return {"sides": [asdict(s) for s in scores], "best": best_sides(scores)}
