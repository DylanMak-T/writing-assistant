"""Private Word assets. Export IDs are the only storage keys."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"


def upgrade():
    op.create_table("report_exports",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("owner_id", sa.String, nullable=False, index=True),
        sa.Column("report_id", sa.String, sa.ForeignKey("reports.id"), nullable=False, index=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("revisions", sa.JSON, nullable=False),
        sa.Column("format", sa.String, nullable=False),
        sa.Column("filename", sa.String, nullable=False),
        sa.Column("characters", sa.Integer, nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("state", sa.String, nullable=False),
        sa.Column("created_at", sa.String, nullable=False),
        sa.CheckConstraint("format = 'docx' AND state = 'ready' AND size > 0 AND characters > 0"))
