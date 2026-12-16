"""Ground model (Phase 4, step 1).

Saved in projects.ground (JSONB). Field names match Ground in the frozen Project schema v1
(soil_type, bearing_tsf, water_table_ft, seismic_zone, soil_report_file_id), plus a few
Phase 4 fields (source, water_table_not_found, numbers_confirmed).

The seismic zone is not typed by the user: it always comes from the city.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic_core import PydanticCustomError

SoilType = Literal["rock", "gravel", "sand", "silt", "clay", "fill", "unknown"]

# Shown next to the soil list as a rough guide only. Not stored, not used in any calculation.
# Typical presumed allowable bearing values from general textbook tables; a soil test decides.
SOIL_TYPES = [
    {"key": "rock", "label": "Rock (limestone, sandstone)", "typical_tsf": "4 to 10+"},
    {"key": "gravel", "label": "Gravel or gravelly sand", "typical_tsf": "2 to 6"},
    {"key": "sand", "label": "Sand", "typical_tsf": "1 to 3"},
    {"key": "silt", "label": "Silt", "typical_tsf": "0.5 to 1.5"},
    {"key": "clay", "label": "Clay", "typical_tsf": "0.5 to 2"},
    {"key": "fill", "label": "Filled ground (made-up soil)", "typical_tsf": "test needed"},
    {"key": "unknown", "label": "I don't know", "typical_tsf": "test needed"},
]


class GroundIn(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)

    source: Literal["list", "report"] = "list"
    soil_type: Optional[SoilType] = None
    bearing_tsf: Optional[float] = Field(default=None, gt=0, le=100)
    water_table_ft: Optional[float] = Field(default=None, ge=0, le=500)
    water_table_not_found: bool = False
    soil_report_file_id: Optional[str] = Field(default=None, max_length=100)
    numbers_confirmed: bool = False

    @model_validator(mode="after")
    def rules(self):
        if self.source == "list" and self.soil_type is None:
            raise PydanticCustomError("ground", "Pick a soil type from the list, or upload a soil report.")
        if self.source == "report":
            if not self.soil_report_file_id:
                raise PydanticCustomError("ground", "Upload the soil report first.")
            if self.bearing_tsf is None:
                raise PydanticCustomError("ground", "Type the bearing capacity from the report.")
            if self.water_table_ft is None and not self.water_table_not_found:
                raise PydanticCustomError(
                    "ground", "Type the water table depth, or tick 'not found in the report'.")
            if not self.numbers_confirmed:
                raise PydanticCustomError("ground", "Please confirm the numbers read from the report.")
        if self.water_table_not_found and self.water_table_ft is not None:
            raise PydanticCustomError("ground", "Give a water table depth or tick 'not found', not both.")
        return self
