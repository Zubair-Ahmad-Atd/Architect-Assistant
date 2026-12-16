"""Request and response bodies for /api/projects."""
import uuid
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=200)
    data: Optional[dict[str, Any]] = None       # full Project schema v1, checked before saving


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    data: Optional[dict[str, Any]] = None


class ProjectSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    schema_version: int
    created_at: datetime
    updated_at: datetime


class ProjectOut(ProjectSummary):
    data: Optional[dict[str, Any]] = None
