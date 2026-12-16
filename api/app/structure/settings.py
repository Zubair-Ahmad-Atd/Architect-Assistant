"""Settings for Phase 7 (structure). Read from api/.env.

Only the names below are read here; every other line in .env is ignored (extra="ignore").
Nothing needs adding to .env: the defaults are the usual Karachi house values. Change them
only if your engineer asks (for example STRUCTURE_FC_PSI=4000 for stronger concrete).
"""
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Phase7Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    structure_fc_psi: float = Field(default=3000, ge=2000, le=8000)       # concrete strength f'c
    structure_fy_psi: float = Field(default=60000, ge=40000, le=80000)    # steel bars, Grade 60
    structure_footing_depth_ft: float = Field(default=5.0, ge=2, le=20)   # bottom of footing below ground


@lru_cache
def get_phase7_settings() -> Phase7Settings:
    return Phase7Settings()
