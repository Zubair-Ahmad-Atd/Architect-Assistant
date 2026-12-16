"""A drawn (or generated) floor plan: rooms as rectangles placed on the plot (Phase 5).

The frozen Project schema v1 (app/schemas/project.py) gives each room a width and length but
no position, so it cannot say which wall sits in a setback. A Plan adds the position. It is
stored in its own column, projects.plan, so schema v1 stays exactly as it is.

Coordinates are the same as the plot editor (Phase 3): feet, y pointing UP, the plot corners
from the saved site. A room is a rectangle: (x_ft, y_ft) is its bottom-left corner, width_ft
runs along x and length_ft along y. Its four walls are called bottom, right, top and left.

The Phase 8 generator will produce the same Plan, so drawn and generated plans are checked
by the same code.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.project import RoomType, Stair

PLAN_VERSION = 1
MAX_BASEMENTS = 5            # any-use update: same limits as Requirements (5 basements, ground + 79)
MAX_LEVEL = 79
WALLS = ("bottom", "right", "top", "left")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class PlanRoom(Strict):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    type: RoomType
    name: Optional[str] = Field(default=None, max_length=60)
    x_ft: float = Field(ge=-5000, le=5000)
    y_ft: float = Field(ge=-5000, le=5000)
    width_ft: float = Field(gt=0, le=500)        # along x
    length_ft: float = Field(gt=0, le=500)       # along y
    window_sqft: float = Field(default=0, ge=0, le=5000)
    clear_height_ft: Optional[float] = Field(default=None, gt=0, le=30)   # empty = the floor's
    kind: Optional[str] = Field(default=None, max_length=20, pattern=r"^[a-z_]+$")   # any-use profile (layout/spaces.py)

    def corners(self) -> list[tuple[float, float]]:
        x, y, w, l = self.x_ft, self.y_ft, self.width_ft, self.length_ft
        return [(x, y), (x + w, y), (x + w, y + l), (x, y + l)]

    def wall(self, name: str) -> list[tuple[float, float]]:
        """The two end points of one wall."""
        c = self.corners()
        i = WALLS.index(name)
        return [c[i], c[(i + 1) % 4]]


class PlanFloor(Strict):
    level: int = Field(ge=-MAX_BASEMENTS, le=MAX_LEVEL)   # -1 basement, 0 ground, 1 first ...
    floor_height_ft: float = Field(default=10.5, gt=0, le=30)
    clear_height_ft: float = Field(default=9.5, gt=0, le=30)
    rooms: list[PlanRoom] = Field(default_factory=list, max_length=200)
    use: Optional[str] = Field(default=None, max_length=40, pattern=r"^[a-z_]+$")   # any-use: catalogue key

    @model_validator(mode="after")
    def clear_below_floor(self):
        if self.clear_height_ft > self.floor_height_ft:
            raise ValueError("clear_height_ft cannot be more than floor_height_ft")
        return self


class PlanGrid(Strict):
    """Column lines proposed with a generated plan (Phase 8). Phase 7 uses them while no column
    from them stands inside a room; after the rooms are moved it works out its own grid."""
    x_ft: list[float] = Field(min_length=2, max_length=40)
    y_ft: list[float] = Field(min_length=2, max_length=40)

    @model_validator(mode="after")
    def increasing(self):
        for v in (self.x_ft, self.y_ft):
            if any(b - a < 1.0 for a, b in zip(v, v[1:])):
                raise ValueError("grid lines must increase, at least 1 ft apart")
        return self


class Plan(Strict):
    plan_version: Literal[1] = PLAN_VERSION
    floors: list[PlanFloor] = Field(min_length=1, max_length=MAX_BASEMENTS + MAX_LEVEL + 1)
    stair: Optional[Stair] = None
    parking_spaces: int = Field(default=0, ge=0, le=5000)
    grid: Optional[PlanGrid] = None              # Phase 8: column lines that came with a generated plan

    @model_validator(mode="after")
    def consistent(self):
        levels = sorted(f.level for f in self.floors)
        start = levels[0]
        if not -MAX_BASEMENTS <= start <= 0 or levels != list(range(start, start + len(levels))):
            raise ValueError("floor levels must run without gaps from 0 (or from the lowest basement)")
        ids = [r.id for f in self.floors for r in f.rooms]
        if len(ids) != len(set(ids)):
            raise ValueError("every room needs its own id")
        return self
