"""exports table (Phase 9, step 5): one row per PDF set made.

The PDF itself is a file in the private storage folder (STORAGE_DIR/exports/<user id>/), never
served as a static file. It only comes out through GET /api/exports/{id}/file, for its owner.
"""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base


class ExportRow(Base):
    __tablename__ = "exports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="pdf_set")
    filename: Mapped[str] = mapped_column(String(200), nullable=False)        # shown to the user
    stored_name: Mapped[str] = mapped_column(String(100), nullable=False)     # random, inside the user's folder
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    pages: Mapped[int] = mapped_column(Integer, nullable=False)
    sheets: Mapped[list] = mapped_column(JSONB, nullable=False)              # number, title, scale, size
    plan_hash: Mapped[str] = mapped_column(String(32), nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)            # rules check result in the set
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (Index("ix_exports_project_created", "project_id", "created_at"),
                      Index("ix_exports_owner", "owner_id"))
