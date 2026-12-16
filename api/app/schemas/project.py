"""Project schema, version 1 (frozen).

One Project holds everything the user gives for one building: the plot, what surrounds
each side, the ground, the city rules to use, the needs, each floor and its rooms, budget
and style, and services. Units: feet, square feet, square yards, inches for stairs.

The core fields (plot, setbacks, footprint, floors, stair, parking) are required, because
the rules checker needs them. The other design groups are optional so a project can be
saved while the user is still filling it in.

Do not change field meanings in version 1. For a breaking change, add ProjectV2 and a
migration; keep this file as it is.
"""
from __future__ import annotations

from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1

Ft = Field(gt=0)          # a length that must be positive
NonNegFt = Field(ge=0)    # a length that may be zero (e.g. no side setback)


class Strict(BaseModel):
    """Base: unknown keys are an error, numbers must be numbers (no "120" strings)."""
    model_config = ConfigDict(extra="forbid", strict=False, str_strip_whitespace=True)


# --------------------------------------------------------------------------- 1. Plot
class SideFacing(str, Enum):
    road = "road"
    garden = "garden"
    building = "building"
    mosque = "mosque"
    school = "school"
    drain = "drain"          # nala
    open_space = "open_space"
    other = "other"


class Level(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"


class Point(Strict):
    x_ft: float
    y_ft: float


class PlotSide(Strict):
    """One side of the plot, in drawing order (index 0 = first side drawn)."""
    index: int = Field(ge=0)
    length_ft: float = Ft
    is_front: bool = False
    faces: SideFacing = SideFacing.building
    road_width_ft: Optional[float] = Field(default=None, gt=0)
    neighbour_height_ft: Optional[float] = Field(default=None, ge=0)
    noise: Optional[Level] = None
    needs_privacy: bool = False

    @model_validator(mode="after")
    def road_needs_width(self):
        if self.faces == SideFacing.road and self.road_width_ft is None:
            raise ValueError("a side facing a road needs road_width_ft")
        return self


class SiteFeature(Strict):
    kind: Literal["tree", "electric_pole", "other"]
    at: Point
    note: Optional[str] = Field(default=None, max_length=200)


class Plot(Strict):
    area_sqyd: float = Field(gt=0, le=20000)
    width_ft: float = Field(gt=0)     # frontage
    depth_ft: float = Field(gt=0)
    corner: bool = False
    road_width_ft: float = Field(gt=0)            # main (front) road
    # Optional detail from the canvas (design group 1 and 2)
    polygon_ft: Optional[list[Point]] = Field(default=None, min_length=3, max_length=50)
    sides: Optional[list[PlotSide]] = Field(default=None, min_length=3, max_length=50)
    north_deg: Optional[float] = Field(default=None, ge=0, lt=360)   # north, clockwise from plot "up"
    slope_pct: Optional[float] = Field(default=None, ge=0, le=100)
    level_above_road_ft: Optional[float] = Field(default=None, ge=-20, le=20)
    features: list[SiteFeature] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def sides_match_polygon(self):
        if self.polygon_ft and self.sides and len(self.sides) != len(self.polygon_ft):
            raise ValueError("sides and polygon_ft must have the same count")
        if self.sides:
            idx = sorted(s.index for s in self.sides)
            if idx != list(range(len(self.sides))):
                raise ValueError("side index values must be 0..n-1 with no gaps")
        return self


class Setbacks(Strict):
    front: float = NonNegFt
    rear: float = NonNegFt
    left: float = NonNegFt
    right: float = NonNegFt


# --------------------------------------------------------------------------- 3. Ground
class Ground(Strict):
    soil_type: Optional[Literal["rock", "gravel", "sand", "silt", "clay", "fill", "unknown"]] = None
    bearing_tsf: Optional[float] = Field(default=None, gt=0, le=100)
    water_table_ft: Optional[float] = Field(default=None, ge=0)
    seismic_zone: Optional[Literal["1", "2A", "2B", "3", "4"]] = None   # set from city if empty
    soil_report_file_id: Optional[str] = Field(default=None, max_length=100)


# --------------------------------------------------------------------------- 4. City rules
class CityRules(Strict):
    city: Literal["karachi"] = "karachi"
    rule_pack: Literal["karachi_sbca"] = "karachi_sbca"
    society: Optional[str] = Field(default=None, max_length=120)


# --------------------------------------------------------------------------- 5. Needs
class Needs(Strict):
    family_members: Optional[int] = Field(default=None, ge=1, le=50)
    elderly: bool = False
    disabled: bool = False              # needs ramp / lift
    cars: Optional[int] = Field(default=None, ge=0, le=20)
    floor_to_add_later: bool = False
    bedrooms: Optional[int] = Field(default=None, ge=0, le=20)
    extra_rooms: list[str] = Field(default_factory=list, max_length=30)   # e.g. "servant", "prayer"
    brief_text: Optional[str] = Field(default=None, max_length=4000)      # free text the LLM reads


# --------------------------------------------------------------------------- 6. Floors and rooms
class RoomType(str, Enum):
    bedroom = "bedroom"
    living = "living"
    drawing = "drawing"
    dining = "dining"
    lounge = "lounge"
    kitchen = "kitchen"
    wc = "wc"
    bath = "bath"
    bath_wc = "bath_wc"
    store = "store"
    servant = "servant"
    prayer = "prayer"
    laundry = "laundry"
    garage = "garage"
    porch = "porch"
    stair = "stair"
    passage = "passage"
    other = "other"


class Room(Strict):
    type: RoomType
    name: Optional[str] = Field(default=None, max_length=60)
    width_ft: float = Ft
    length_ft: float = Ft
    window_sqft: float = Field(default=0, ge=0)


class Floor(Strict):
    level: int = Field(ge=-1, le=10)          # -1 basement, 0 ground, 1 first ...
    use: Literal["house", "office", "workshop", "clinic", "shop", "parking", "other"] = "house"
    floor_height_ft: float = Field(gt=0, le=30)       # floor to floor
    clear_height_ft: float = Field(gt=0, le=30)       # finished floor to ceiling
    covered_area_sqft: float = Field(gt=0)
    rooms: list[Room] = Field(default_factory=list, max_length=60)
    people: Optional[int] = Field(default=None, ge=0)
    heavy_load_note: Optional[str] = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def clear_below_floor(self):
        if self.clear_height_ft > self.floor_height_ft:
            raise ValueError("clear_height_ft cannot be more than floor_height_ft")
        return self


class Stair(Strict):
    width_ft: float = Ft
    riser_in: float = Field(gt=0, le=12)
    tread_in: float = Field(gt=0, le=24)


# --------------------------------------------------------------------------- 7. Budget and style
class BudgetStyle(Strict):
    budget_pkr: Optional[int] = Field(default=None, gt=0)
    style: Optional[Literal["modern", "traditional", "mixed"]] = None
    reference_photo_file_id: Optional[str] = Field(default=None, max_length=100)


# --------------------------------------------------------------------------- 8. Services
class Services(Strict):
    overhead_tank_gal: Optional[int] = Field(default=None, ge=0)
    underground_tank_gal: Optional[int] = Field(default=None, ge=0)
    boring: bool = False
    solar_kw: Optional[float] = Field(default=None, ge=0)
    generator_kva: Optional[float] = Field(default=None, ge=0)
    ups: bool = False


# --------------------------------------------------------------------------- Project
class Project(Strict):
    schema_version: Literal[1]
    name: str = Field(min_length=1, max_length=200)
    sample: bool = False

    plot: Plot
    setbacks_ft: Setbacks
    footprint_sqft: float = Field(gt=0)
    floors: list[Floor] = Field(min_length=1, max_length=10)
    stair: Stair
    parking_spaces: int = Field(ge=0, le=50)

    # optional design groups
    city_rules: CityRules = Field(default_factory=CityRules)
    ground: Optional[Ground] = None
    needs: Optional[Needs] = None
    budget_style: Optional[BudgetStyle] = None
    services: Optional[Services] = None

    # golden-set metadata (tests only; ignored by the app)
    expected_violation: Optional[str] = None
    broken_from: Optional[str] = None
    what_is_wrong: Optional[str] = None
    expected_error: Optional[str] = None

    @model_validator(mode="after")
    def consistent(self):
        if self.footprint_sqft > self.plot.area_sqyd * 9:
            raise ValueError("footprint_sqft is larger than the plot")
        levels = sorted(f.level for f in self.floors)
        start = levels[0]
        if start not in (-1, 0) or levels != list(range(start, start + len(levels))):
            raise ValueError("floor levels must run without gaps from 0 (or -1 for a basement)")
        return self
