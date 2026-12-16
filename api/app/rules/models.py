"""rule_checks table (Phase 5, step 3): every saved check, stamped with the rule pack it used."""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base


class RuleCheckRow(Base):
    __tablename__ = "rule_checks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    plan_kind: Mapped[str] = mapped_column(String(20), nullable=False)          # plan or project_v1
    pack: Mapped[str] = mapped_column(String(50), nullable=False)
    pack_version: Mapped[str] = mapped_column(String(20), nullable=False)
    pack_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    flags: Mapped[int] = mapped_column(Integer, nullable=False)
    report: Mapped[dict] = mapped_column(JSONB, nullable=False)

    __table_args__ = (Index("ix_rule_checks_project_created", "project_id", "created_at"),)
