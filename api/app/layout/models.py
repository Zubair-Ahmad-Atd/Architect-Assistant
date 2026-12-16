"""jobs and layout_options tables (Phase 8, step 4).

jobs            one row per background job (Phase 8: kind "layout"; later phases add exports).
                The owner is stored so GET /api/jobs/{id} can answer 404 to anyone else.
layout_options  the options a layout job made, A to E, each a Plan v1 that passed the rules
                checker, with its four scores and the extra drawing data (doors, stacks ...).
"""
import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base

ACTIVE = ("queued", "running")


class JobRow(Base):
    __tablename__ = "jobs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="layout")
    # queued -> running -> finished | failed | killed
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="queued")
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    message: Mapped[str | None] = mapped_column(String(300), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    weights: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    result: Mapped[dict | None] = mapped_column(JSONB, nullable=True)     # summary: rejected, dropped, timings
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_jobs_owner_status", "owner_id", "status"),
        Index("ix_jobs_project_created", "project_id", "created_at"),
    )


class LayoutOptionRow(Base):
    __tablename__ = "layout_options"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False)
    label: Mapped[str] = mapped_column(String(1), nullable=False)          # A to E
    variant: Mapped[str] = mapped_column(String(20), nullable=False)       # balanced, daylight ...
    rank: Mapped[int] = mapped_column(Integer, nullable=False)             # with the job's weights
    total: Mapped[float] = mapped_column(Float, nullable=False)
    scores: Mapped[dict] = mapped_column(JSONB, nullable=False)            # area, cost, daylight, privacy
    cost_pkr: Mapped[int] = mapped_column(BigInteger, nullable=False)
    plan: Mapped[dict] = mapped_column(JSONB, nullable=False)              # Plan v1 (Phase 5)
    detail: Mapped[dict] = mapped_column(JSONB, nullable=False)            # doors, stacks, check summary ...
    chosen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (Index("ix_layout_options_job", "job_id"), Index("ix_layout_options_project", "project_id"))
