"""Add underwriter_submissions table and User.avatar_url column.

Revision ID: 0004_submissions_and_avatar
Revises: 0003_support_tickets
Create Date: 2026-12-11
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_submissions_and_avatar"
down_revision: Union[str, Sequence[str], None] = "0003_support_tickets"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("avatar_url", sa.Text(), nullable=True))

    op.create_table(
        "underwriter_submissions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("underwriter_id", sa.String(length=36), nullable=False),
        sa.Column("assessment_id", sa.String(length=36), nullable=True),
        sa.Column("decision", sa.String(length=32), nullable=False, server_default="RECOMMEND_APPROVE"),
        sa.Column("remarks", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="SUBMITTED"),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_by", sa.String(length=255), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("admin_notes", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["assessment_id"], ["assessment_audits.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["underwriter_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_underwriter_submissions_client_id", "underwriter_submissions", ["client_id"], unique=False)
    op.create_index("ix_underwriter_submissions_underwriter_id", "underwriter_submissions", ["underwriter_id"], unique=False)
    op.create_index("ix_underwriter_submissions_assessment_id", "underwriter_submissions", ["assessment_id"], unique=False)
    op.create_index("ix_underwriter_submissions_status", "underwriter_submissions", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_underwriter_submissions_status", table_name="underwriter_submissions")
    op.drop_index("ix_underwriter_submissions_assessment_id", table_name="underwriter_submissions")
    op.drop_index("ix_underwriter_submissions_underwriter_id", table_name="underwriter_submissions")
    op.drop_index("ix_underwriter_submissions_client_id", table_name="underwriter_submissions")
    op.drop_table("underwriter_submissions")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("avatar_url")
