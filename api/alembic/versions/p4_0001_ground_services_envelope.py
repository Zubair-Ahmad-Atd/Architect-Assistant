"""Phase 4: ground, services and envelope columns, uploads table, floor_envelopes table.

Revision ID: p4_0001_ground
Revises: p3_0001_site
"""
import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "p4_0001_ground"
down_revision = "p3_0001_site"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("ground", JSONB(), nullable=True))
    op.add_column("projects", sa.Column("services", JSONB(), nullable=True))
    op.add_column("projects", sa.Column("envelope", JSONB(), nullable=True))

    op.create_table(
        "uploads",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("original_name", sa.String(200), nullable=False),
        sa.Column("stored_name", sa.String(100), nullable=False),
        sa.Column("content_type", sa.String(50), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_uploads_owner_id", "uploads", ["owner_id"])
    op.create_index("ix_uploads_project_id", "uploads", ["project_id"])

    op.create_table(
        "floor_envelopes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("project_id", UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column("polygon", Geometry("MULTIPOLYGON", srid=0, spatial_index=False), nullable=False),
        sa.Column("buildable_sqft", sa.Float(), nullable=False),
        sa.Column("max_covered_sqft", sa.Float(), nullable=False),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("project_id", "level", name="uq_floor_envelopes_project_level"),
    )
    op.create_index("ix_floor_envelopes_project_id", "floor_envelopes", ["project_id"])
    op.create_index("idx_floor_envelopes_polygon", "floor_envelopes", ["polygon"], postgresql_using="gist")


def downgrade() -> None:
    op.drop_table("floor_envelopes")
    op.drop_table("uploads")
    op.drop_column("projects", "envelope")
    op.drop_column("projects", "services")
    op.drop_column("projects", "ground")
