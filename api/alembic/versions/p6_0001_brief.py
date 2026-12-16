"""Phase 6: needs brief column (household, floors, budget, style, room list).

Revision ID: p6_0001_brief
Revises: p5_0001_rules
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "p6_0001_brief"
down_revision = "p5_0001_rules"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("brief", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "brief")
