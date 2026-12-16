"""Services model (Phase 4, step 2). Saved in projects.services (JSONB).

Same names as Services in the frozen Project schema v1, plus a few size fields
(boring depth, UPS size). Gallons as written on Pakistani tank labels.
"""
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic_core import PydanticCustomError


class ServicesIn(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    overhead_tank_gal: Optional[int] = Field(default=None, ge=0, le=20_000)
    underground_tank_gal: Optional[int] = Field(default=None, ge=0, le=100_000)
    boring: bool = False
    boring_depth_ft: Optional[float] = Field(default=None, gt=0, le=1500)
    solar_kw: Optional[float] = Field(default=None, ge=0, le=500)
    generator_kva: Optional[float] = Field(default=None, ge=0, le=1000)
    ups: bool = False
    ups_kva: Optional[float] = Field(default=None, gt=0, le=100)

    @model_validator(mode="after")
    def details_need_the_box(self):
        if self.boring_depth_ft is not None and not self.boring:
            raise PydanticCustomError("services", "Boring depth is only for a plot with a boring. Tick Boring.")
        if self.ups_kva is not None and not self.ups:
            raise PydanticCustomError("services", "UPS size is only needed when there is a UPS. Tick UPS.")
        return self


def notes(s: ServicesIn) -> list[str]:
    """Plain hints for later phases (roof load, shafts). Not rules."""
    out = []
    if s.overhead_tank_gal:
        lb = s.overhead_tank_gal * 10                     # 1 imperial gallon of water is about 10 lb
        out.append(f"Overhead tank full of water weighs about {lb:,} lb on the roof; the structure step will include it.")
    if s.solar_kw:
        out.append(f"{s.solar_kw:g} kW of solar needs roughly {s.solar_kw * 70:,.0f} sq ft of roof (about 70 sq ft per kW).")
    if s.generator_kva:
        out.append("Keep the generator away from bedrooms and windows; the layout step will look for a place.")
    return out
