"""Personal trial sessions and resumable workspaces, independent of temporary identities."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"


def upgrade():
    # Historical imports do not have a trustworthy creation time.
    op.add_column("reports", sa.Column("created_at", sa.String))
    op.add_column("chapter_versions", sa.Column("edited", sa.Boolean, nullable=False,
                                               server_default=sa.false()))
    op.create_table("reading_positions",
        sa.Column("owner_id", sa.String, primary_key=True),
        sa.Column("report_id", sa.String, sa.ForeignKey("reports.id"), primary_key=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("page", sa.String, nullable=False),
        sa.Column("chapter", sa.Integer),
        sa.Column("updated_at", sa.String, nullable=False),
        sa.CheckConstraint("chapter IS NULL OR chapter BETWEEN 1 AND 9"))
    op.create_table("personal_sessions",
        sa.Column("digest", sa.String(64), primary_key=True),
        sa.Column("owner_id", sa.String, nullable=False, index=True),
        sa.Column("expires_at", sa.Integer, nullable=False))
    op.create_table("login_attempts",
        sa.Column("source", sa.String(64), primary_key=True),
        sa.Column("start", sa.Integer, nullable=False),
        sa.Column("failures", sa.Integer, nullable=False))
