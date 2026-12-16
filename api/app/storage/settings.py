"""Settings for Phase 4 (uploads, signed links, soil-report reader). Read from api/.env.

Only the names below are read here; every other line in .env is ignored (extra="ignore").
"""
from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Phase4Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Same secret as login (AUTH_SECRET). Used to sign download links.
    auth_secret: str

    # Private folder for uploads, relative to the api folder (you already have STORAGE_DIR=storage).
    # It is never served as static files: files only come out through the API.
    storage_dir: str = "storage"
    upload_max_mb: int = 10
    link_ttl_s: int = 600                   # download links work for 10 minutes

    # Soil report reader. "text" (default) = read numbers with patterns, free, no account.
    # "llm" = also ask Claude (needs ANTHROPIC_API_KEY and `uv add anthropic`); the user
    # still confirms every number, and the text can never change rules or setbacks.
    soil_reader: Literal["text", "llm"] = "text"
    soil_llm_model: str = "claude-opus-5-5"
    anthropic_api_key: str | None = None


@lru_cache
def get_phase4_settings() -> Phase4Settings:
    return Phase4Settings()
