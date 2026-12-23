from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None


def upgrade():
    op.create_table(
        "reports",
        sa.Column("id", sa.String, primary_key=True),
        sa.Column("owner_id", sa.String, nullable=False, index=True),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("facts", sa.JSON, nullable=False),
        sa.Column("state", sa.String, nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("updated_at", sa.String, nullable=False),
        sa.Column("error", sa.String),
        sa.Column("calls", sa.JSON, nullable=False),
        sa.CheckConstraint("state IN ('ready','generating','draft','confirmed','failed')"),
    )
    op.create_table(
        "outlines",
        sa.Column("report_id", sa.String, sa.ForeignKey("reports.id"), primary_key=True),
        sa.Column("version", sa.Integer, primary_key=True),
        sa.Column("owner_id", sa.String, nullable=False),
        sa.Column("facts", sa.JSON, nullable=False),
        sa.Column("tree", sa.JSON, nullable=False),
        sa.Column("mode", sa.String, nullable=False),
        sa.Column("model", sa.String),
        sa.Column("created_at", sa.String, nullable=False),
        sa.Column("confirmed_at", sa.String),
    )
