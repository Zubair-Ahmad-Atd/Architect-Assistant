"""Requirements: projects.requirements (floors, use of each floor, spaces, people, machines).

Revision ID: rq_0001_requirements
Revises: p9_0001_drawing_exports
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "rq_0001_requirements"
down_revision = "p9_0001_drawing_exports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("requirements", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "requirements")
