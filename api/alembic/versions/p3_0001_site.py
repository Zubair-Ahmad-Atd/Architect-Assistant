"""Phase 3: projects.site (the plot editor's site, JSONB).

Revision ID: p3_0001_site
Revises: p2_0002_projects
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "p3_0001_site"
down_revision = "p2_0002_projects"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("site", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "site")
