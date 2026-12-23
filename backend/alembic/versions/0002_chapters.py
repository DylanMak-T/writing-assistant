"""Chapter tasks, nine independent positions and immutable drafts."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"


def scope(*, primary=False):
    return (
        sa.Column("report_id", sa.String, sa.ForeignKey("reports.id"), primary_key=primary, nullable=False),
        sa.Column("outline_version", sa.Integer, primary_key=primary, nullable=False),
        sa.Column("owner_id", sa.String, nullable=False, index=True),
    )


def position():
    return (*scope(primary=True), sa.Column("number", sa.Integer, primary_key=True),
            sa.CheckConstraint("number BETWEEN 1 AND 9"))


def upgrade():
    op.create_table("chapter_jobs",
        sa.Column("id", sa.String, primary_key=True), *scope(),
        sa.Column("mode", sa.String, nullable=False),
        sa.Column("model", sa.String),
        sa.Column("numbers", sa.JSON, nullable=False),
        sa.Column("state", sa.String, nullable=False),
        sa.Column("results", sa.JSON, nullable=False),
        sa.Column("created_at", sa.String, nullable=False),
        sa.Column("updated_at", sa.String, nullable=False),
        sa.CheckConstraint("state IN ('queued','running','completed','partial','interrupted')"))
    op.create_index("one_active_job", "chapter_jobs", ["report_id"], unique=True,
                    sqlite_where=sa.text("state IN ('queued','running')"))
    op.create_table("chapters", *position(),
        sa.Column("state", sa.String, nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("retries", sa.Integer, nullable=False),
        sa.Column("error", sa.String),
        sa.CheckConstraint("state IN ('pending','running','completed','failed')"))
    op.create_table("chapter_versions", *position(),
        sa.Column("revision", sa.Integer, primary_key=True),
        sa.Column("content", sa.JSON, nullable=False),
        sa.Column("mode", sa.String, nullable=False),
        sa.Column("model", sa.String),
        sa.Column("created_at", sa.String, nullable=False),
        sa.Column("adopted_at", sa.String),
        sa.Column("method", sa.String))
