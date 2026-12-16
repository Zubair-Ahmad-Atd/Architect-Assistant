"""Site and edge models (Phase 3, steps 2 and 3).

What the plot editor sends: the plot outline, a tag for every side, north, slope, level
above the road, and objects on the plot such as a tree or an electric pole.

Saved in projects.site (JSONB) as "site version 1". The frozen Project schema v1 in
app/schemas/project.py is not changed.

Limits (anything else is refused with 422):
- at most 50 corners; every side from 1 ft to 1,000 ft
- tags only from EdgeTag; unknown keys are refused
- at most 100 objects
- at most 100 surroundings ("features": road, park, building... drawn as rectangles with a
  size, a turn and a place around the plot). Added 2026-12-15; older saved sites have none.
"""
from __future__ import annotations

from enum import Enum
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, model_validator
from pydantic_core import PydanticCustomError

from app.geometry.plot import (
    MAX_CORNERS,
    MAX_SIDE_FT,
    MIN_SIDE_FT,
    PlotShape,
    PlotShapeError,
    from_corners,
    from_sides,
    rectangle,
)

SITE_VERSION = 1
MAX_OBJECTS = 100


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


# --------------------------------------------------------------------------- plot outline
class PointFt(Strict):
    x_ft: float = Field(ge=-5000, le=5000)
    y_ft: float = Field(ge=-5000, le=5000)


class RectPlot(Strict):
    mode: Literal["rect"]
    width_ft: float = Field(ge=MIN_SIDE_FT, le=MAX_SIDE_FT)
    depth_ft: float = Field(ge=MIN_SIDE_FT, le=MAX_SIDE_FT)


class SidesPlot(Strict):
    mode: Literal["sides"]
    lengths_ft: list[Annotated[float, Field(ge=MIN_SIDE_FT, le=MAX_SIDE_FT)]] = Field(
        min_length=3, max_length=MAX_CORNERS)
    angles_deg: list[Annotated[float, Field(gt=0, lt=360)]] = Field(min_length=3, max_length=MAX_CORNERS)


class CornersPlot(Strict):
    mode: Literal["corners"]
    corners: list[PointFt] = Field(min_length=3, max_length=MAX_CORNERS + 1)  # +1: a closed ring


PlotIn = Annotated[Union[RectPlot, SidesPlot, CornersPlot], Field(discriminator="mode")]


def build_shape(plot: RectPlot | SidesPlot | CornersPlot) -> PlotShape:
    if isinstance(plot, RectPlot):
        return rectangle(plot.width_ft, plot.depth_ft)
    if isinstance(plot, SidesPlot):
        return from_sides(plot.lengths_ft, plot.angles_deg)
    return from_corners([(p.x_ft, p.y_ft) for p in plot.corners])


# --------------------------------------------------------------------------- edges (step 3)
class EdgeTag(str, Enum):
    road = "road"
    park = "park"
    building = "building"
    mosque = "mosque"
    school = "school"
    nala = "nala"            # open drain
    open = "open"            # empty plot / nothing known yet (the default)


class Edge(Strict):
    """What one side of the plot faces. edges[i] belongs to side i (corner i to corner i+1)."""
    tag: EdgeTag = EdgeTag.open
    road_width_ft: Optional[float] = Field(default=None, ge=5, le=300)
    neighbour_height_ft: Optional[float] = Field(default=None, ge=0, le=500)
    gap_ft: Optional[float] = Field(default=None, ge=0, le=500)       # to the neighbour's wall
    level_diff_ft: float = Field(default=0, ge=-20, le=20)             # their ground minus ours
    noisy: bool = False
    privacy: bool = False             # people can look in from this side
    is_front: bool = False

    @model_validator(mode="after")
    def tag_details(self):
        if self.tag == EdgeTag.road and self.road_width_ft is None:
            raise PydanticCustomError("edge", "A side facing a road needs the road width.")
        if self.tag != EdgeTag.road and self.road_width_ft is not None:
            raise PydanticCustomError("edge", "Road width is only for a side facing a road.")
        return self


# --------------------------------------------------------------------------- site (step 2)
class SiteObject(Strict):
    kind: Literal["tree", "electric_pole"]
    x_ft: float = Field(ge=-5000, le=5000)
    y_ft: float = Field(ge=-5000, le=5000)
    action: Literal["keep", "remove"] = "keep"
    note: Optional[str] = Field(default=None, max_length=200)
    size_ft: Optional[float] = Field(default=None, ge=0.5, le=150)    # tree canopy across


FeatureKind = Literal[
    "road", "park", "building", "mosque", "school", "nala",
    "hospital", "market", "open_plot",
]


class Feature(Strict):
    """Something around the plot, drawn as a rectangle: x_ft/y_ft is its centre (same feet as the
    plot, y up), length_ft runs along angle_deg (anticlockwise from +x), width_ft across it."""
    kind: FeatureKind
    x_ft: float = Field(ge=-5000, le=5000)
    y_ft: float = Field(ge=-5000, le=5000)
    length_ft: float = Field(ge=1, le=3000)
    width_ft: float = Field(ge=1, le=1000)
    angle_deg: float = Field(default=0, ge=-360, le=360)
    name: Optional[str] = Field(default=None, max_length=60)
    height_ft: Optional[float] = Field(default=None, ge=0, le=500)


class Site(Strict):
    site_version: Literal[1] = SITE_VERSION
    plot: PlotIn
    edges: Optional[list[Edge]] = Field(default=None, max_length=MAX_CORNERS)
    north_deg: float = Field(default=0, ge=0, lt=360)       # where north points, clockwise from "up"
    slope_pct: float = Field(default=0, ge=0, le=100)
    level_above_road_ft: float = Field(default=0, ge=-20, le=20)
    objects: list[SiteObject] = Field(default_factory=list, max_length=MAX_OBJECTS)
    features: list[Feature] = Field(default_factory=list, max_length=MAX_OBJECTS)

    _shape: PlotShape = PrivateAttr()

    @model_validator(mode="after")
    def outline_and_edges(self):
        try:
            shape = build_shape(self.plot)
        except PlotShapeError as e:
            raise PydanticCustomError("plot_shape", str(e))
        if self.edges is None:
            self.edges = [Edge() for _ in range(shape.n)]
        elif len(self.edges) != shape.n:
            raise PydanticCustomError(
                "edges", "The plot has {n} sides but {m} side tags were given.",
                {"n": shape.n, "m": len(self.edges)},
            )
        self._shape = shape
        return self

    @property
    def shape(self) -> PlotShape:
        return self._shape
