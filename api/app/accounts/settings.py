"""Settings for accounts, projects and security (Phase 2). Read from api/.env.

Only the names below are read here; other lines in .env are ignored.
"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Phase2Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str                       # same line you already have (postgresql+psycopg://...)
    redis_url: str = "redis://localhost:6379"

    # Long random string. Make one with:
    #   uv run python -c "import secrets; print(secrets.token_urlsafe(32))"
    auth_secret: str

    # Login cookie. Secure=true also works on http://localhost in Chrome, Edge and Firefox.
    # Set COOKIE_SECURE=false only if your browser drops the cookie on localhost.
    cookie_name: str = "naqsha_auth"
    cookie_secure: bool = True
    session_days: int = 7

    # Websites allowed to call the API from a browser, comma separated.
    cors_origins: str = "http://localhost:3000"

    # Rate limits (Redis). Failed logins per email+IP, and per IP, in one window.
    login_fail_limit: int = 5
    login_fail_limit_ip: int = 20
    login_window_s: int = 60
    register_limit_ip: int = 20             # sign-ups per IP per hour

    @property
    def async_database_url(self) -> str:
        """FastAPI-Users needs async SQLAlchemy. asyncpg works on Windows without event-loop tricks."""
        url = self.database_url
        for sync in ("postgresql+psycopg2://", "postgresql+psycopg://", "postgresql://"):
            if url.startswith(sync):
                return "postgresql+asyncpg://" + url[len(sync):]
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Phase2Settings:
    return Phase2Settings()
