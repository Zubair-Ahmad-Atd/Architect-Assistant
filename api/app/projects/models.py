"""projects table."""
import uuid
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base


class ProjectRow(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # The Project schema v1 JSON (app/schemas/project.py). Empty until the user fills it in.
    data: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    # Plot outline in local feet (x, y), SRID 0. Filled from data.plot. Later phases can add a
    # real map position (SRID 4326) once the plot is drawn on a map.
    plot_polygon = mapped_column(Geometry("POLYGON", srid=0, spatial_index=False), nullable=True)
    # Phase 3: the plot editor's site (outline, side tags, north, slope, objects). See
    # app/site/models.py. Saving it also sets plot_polygon.
    site: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Phase 4: ground (soil, water table, seismic zone), services (tanks, solar...), and the
    # last worked-out envelope summary. The per-floor polygons are in floor_envelopes.
    ground: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    services: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    envelope: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Phase 5: the drawn (or generated) plan: rooms as rectangles on the plot. See app/rules/plan.py.
    plan: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Phase 6: the needs brief (household, floors, budget, style) and its room list. See app/brief/.
    brief: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Phase 7: the last saved structure sheet (grid, loads, sizes, flags). See app/structure/.
    structure: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Phase 9: doors, windows, ramp and locked columns of the plan, plus the undo history.
    # See app/layout/openings.py. Rebuilt when projects.plan changes outside the 2D editor.
    drawing: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Requirements: floors, the use of each floor, its spaces, people and machines (the
    # floor-by-floor wish list after Plot and Surroundings). See app/requirements/.
    requirements: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        Index("ix_projects_plot_polygon", "plot_polygon", postgresql_using="gist"),
        Index("ix_projects_owner_updated", "owner_id", "updated_at"),
    )
