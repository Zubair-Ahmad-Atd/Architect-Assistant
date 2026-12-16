"""Phase 7: structure sheet column (column grid, loads, preliminary sizes).

Revision ID: p7_0001_structure
Revises: p6_0001_brief
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "p7_0001_structure"
down_revision = "p6_0001_brief"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("structure", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "structure")
