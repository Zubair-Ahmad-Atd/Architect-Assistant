"""Settings for Phase 6 (needs brief and style photo readers). Read from api/.env.

Only the names below are read here; every other line in .env is ignored (extra="ignore").
With nothing added to .env, everything works with no AI and no key (BRIEF_READER=text).
"""
from functools import lru_cache
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Phase6Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # "text" (default) = the built-in English / Roman Urdu reader. Free, offline, no account.
    # "llm" = ask Claude first (needs ANTHROPIC_API_KEY and `uv add anthropic`). If Claude fails or
    # answers anything that does not fit the brief schema, the text reader is used instead.
    brief_reader: Literal["text", "llm"] = "text"
    brief_llm_model: str = "claude-opus-5-5"
    # SecretStr: printing the settings shows '**********', never the key.
    anthropic_api_key: SecretStr | None = None
    # How many "fill from text" / "read photo" calls one user may make per minute.
    brief_reads_per_min: int = 20


@lru_cache
def get_phase6_settings() -> Phase6Settings:
    return Phase6Settings()
