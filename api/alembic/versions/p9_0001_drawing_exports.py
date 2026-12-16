"""Phase 9: projects.drawing (doors, windows, ramp, locked columns) and the exports table.

Revision ID: p9_0001_drawing_exports
Revises: p8_0001_layout
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "p9_0001_drawing_exports"
down_revision = "p8_0001_layout"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("drawing", JSONB(), nullable=True))
    op.create_table(
        "exports",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False, server_default="pdf_set"),
        sa.Column("filename", sa.String(200), nullable=False),
        sa.Column("stored_name", sa.String(100), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("pages", sa.Integer(), nullable=False),
        sa.Column("sheets", JSONB(), nullable=False),
        sa.Column("plan_hash", sa.String(32), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_exports_project_created", "exports", ["project_id", "created_at"])
    op.create_index("ix_exports_owner", "exports", ["owner_id"])


def downgrade() -> None:
    op.drop_index("ix_exports_owner", table_name="exports")
    op.drop_index("ix_exports_project_created", table_name="exports")
    op.drop_table("exports")
    op.drop_column("projects", "drawing")
