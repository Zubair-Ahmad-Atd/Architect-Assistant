"""Requirements: what the owner wants on every floor (the new flow after Plot and Surroundings).

  1. How many floors (and basements).
  2. What each floor is for: one use from the catalogue, or "other" with their own words.
  3. The spaces on each floor: ticked from that use's list, counts and sizes, plus their own.
  4. The load on each floor: people (usual and at the busiest time) and machines.

Stored in projects.requirements. City rules are NOT checked here; this is the owner's wish
list. The rules are checked later, after plans are made, and only give advice here.
"""
from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.requirements.catalogue import use_keys

MAX_FLOORS_ABOVE = 80          # ground + 79
MAX_BASEMENTS = 5
MAX_SPACES = 80
MAX_MACHINES = 60

Text40 = Field(min_length=1, max_length=80)

class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

class Space(Strict):
    key: str | None = Field(default=None, max_length=40)     # catalogue key, None = the owner's own
    name: str = Field(min_length=1, max_length=80)
    count: int = Field(ge=0, le=2000)
    area_sqft: float = Field(ge=0, le=100_000)                # for one unit
    unit: str = Field(default="room", max_length=20)

class Machine(Strict):
    key: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=1, max_length=80)
    count: int = Field(ge=0, le=5000)
    weight_kg: float = Field(ge=0, le=200_000)               # for one
    power_kw: float = Field(ge=0, le=5_000)                  # for one

class People(Strict):
    regular: int | None = Field(default=None, ge=0, le=20_000)   # on a normal day
    peak: int | None = Field(default=None, ge=0, le=20_000)      # at the busiest time

    @model_validator(mode="after")
    def _peak_not_below(self):
        if self.regular is not None and self.peak is not None and self.peak < self.regular:
            raise ValueError("The busiest-time number cannot be less than the normal-day number")
        return self

class Floor(Strict):
    level: int = Field(ge=-MAX_BASEMENTS, le=MAX_FLOORS_ABOVE - 1)   # -1 basement 1, 0 ground, 1 first...
    use: str | None = Field(default=None, max_length=40)              # None = not chosen yet
    use_name: str = Field(default="", max_length=80)                  # the owner's words for "other"
    spaces: list[Space] = Field(default_factory=list, max_length=MAX_SPACES)
    notes: str = Field(default="", max_length=2000)
    people: People = Field(default_factory=People)
    machines: list[Machine] = Field(default_factory=list, max_length=MAX_MACHINES)
    load_notes: str = Field(default="", max_length=2000)

    @field_validator("use")
    @classmethod
    def _known_use(cls, v):
        if v is not None and v not in use_keys():
            raise ValueError(f"Unknown use: {v}")
        return v

    @model_validator(mode="after")
    def _other_needs_words(self):
        if self.use == "other" and not self.use_name:
            raise ValueError(f"{floor_name(self.level)}: write what the floor is for")
        return self

class Priorities(Strict):
    """What matters most to the owner when rooms are placed, each 0 (does not matter) to 5 (very
    important). Shown and edited on the Generate page summary; used to set the option weights."""
    sun: int = Field(default=3, ge=0, le=5)        # daylight in living rooms and bedrooms
    air: int = Field(default=3, ge=0, le=5)        # breeze and cross-ventilation
    quiet: int = Field(default=3, ge=0, le=5)      # away from road, school, mosque noise
    privacy: int = Field(default=3, ge=0, le=5)    # nobody looks in
    view: int = Field(default=2, ge=0, le=5)       # look out on a park or open side
    cost: int = Field(default=3, ge=0, le=5)       # keep the cost down


class Requirements(Strict):
    version: int = 1
    basements: int = Field(default=0, ge=0, le=MAX_BASEMENTS)
    floors_above: int = Field(default=1, ge=1, le=MAX_FLOORS_ABOVE)   # ground counts as 1
    description: str = Field(default="", max_length=4000)
    floors: list[Floor] = Field(default_factory=list)
    priorities: Priorities = Field(default_factory=Priorities)

    @model_validator(mode="after")
    def _levels_match(self):
        want = list(range(-self.basements, self.floors_above))
        got = [f.level for f in self.floors]
        if sorted(got) != want:
            raise ValueError("Floors must be exactly the basements, the ground and the floors above, once each")
        self.floors.sort(key=lambda f: f.level)
        return self

def floor_name(level: int) -> str:
    if level < 0:
        return f"Basement {-level}"
    if level == 0:
        return "Ground floor"
    suffix = "th" if 10 <= level % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(level % 10, "th")
    return f"{level}{suffix} floor"

def blank(basements: int = 0, floors_above: int = 1) -> Requirements:
    return Requirements(basements=basements, floors_above=floors_above,
                        floors=[Floor(level=lv) for lv in range(-basements, floors_above)])
