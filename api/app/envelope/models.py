"""floor_envelopes table (Phase 4, step 4): the buildable polygon of every allowed floor,
stored as PostGIS geometry in local feet (SRID 0), the same plane as projects.plot_polygon."""
import uuid
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import DateTime, Float, ForeignKey, Integer, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base


class FloorEnvelopeRow(Base):
    __tablename__ = "floor_envelopes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    level: Mapped[int] = mapped_column(Integer, nullable=False)          # 0 = ground
    polygon = mapped_column(Geometry("MULTIPOLYGON", srid=0, spatial_index=True), nullable=False)
    buildable_sqft: Mapped[float] = mapped_column(Float, nullable=False)
    max_covered_sqft: Mapped[float] = mapped_column(Float, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (UniqueConstraint("project_id", "level", name="uq_floor_envelopes_project_level"),)
