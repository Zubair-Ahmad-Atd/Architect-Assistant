"""Phase 5: drawn plan column and rule_checks table.

Revision ID: p5_0001_rules
Revises: p4_0001_ground
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "p5_0001_rules"
down_revision = "p4_0001_ground"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("plan", JSONB(), nullable=True))
    op.create_table(
        "rule_checks",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("plan_kind", sa.String(20), nullable=False),
        sa.Column("pack", sa.String(50), nullable=False),
        sa.Column("pack_version", sa.String(20), nullable=False),
        sa.Column("pack_sha256", sa.String(64), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("flags", sa.Integer(), nullable=False),
        sa.Column("report", JSONB(), nullable=False),
    )
    op.create_index("ix_rule_checks_project_created", "rule_checks", ["project_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_rule_checks_project_created", table_name="rule_checks")
    op.drop_table("rule_checks")
    op.drop_column("projects", "plan")
