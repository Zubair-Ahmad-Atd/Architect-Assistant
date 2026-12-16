"""Phase 8 settings (layout solver and jobs). Read from api/.env; other lines are ignored."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Phase8Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    redis_url: str = "redis://localhost:6379"
    layout_queue: str = "layout"            # the worker listens on this queue
    layout_solver_s: float = 30.0           # OR-Tools stops after this many seconds (all 5 options)
    layout_job_s: float = 60.0              # the whole job is killed after this many seconds
    layout_jobs_per_user: int = 2           # jobs queued or running at once, per user
    layout_threads: int = 8                 # CP-SAT search workers (lower it on a slow laptop)
    layout_result_ttl_s: int = 86400        # RQ keeps job results 24 h (the options stay in Postgres)


@lru_cache
def get_phase8_settings() -> Phase8Settings:
    return Phase8Settings()
