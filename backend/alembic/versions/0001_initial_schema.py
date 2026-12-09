"""Initial Omni-Risk relational schema (users, clients, client_step_data, assessment_audits).

Revision ID: 0001_initial_schema
Revises: None
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=255), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "clients",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("underwriter_id", sa.String(length=36), nullable=False),
        sa.Column("display_name", sa.String(length=255), nullable=False),
        sa.Column("slug", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["underwriter_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_clients_underwriter_id", "clients", ["underwriter_id"], unique=False)
    op.create_index("ix_clients_slug", "clients", ["slug"], unique=False)

    op.create_table(
        "client_step_data",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("step_number", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("source_document", sa.String(length=255), nullable=True),
        sa.Column("raw_text", sa.Text(), nullable=True),
        sa.Column("extracted_json", sa.JSON(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("client_id", "step_number", name="uq_client_step"),
    )
    op.create_index("ix_client_step_data_client_id", "client_step_data", ["client_id"], unique=False)

    op.create_table(
        "assessment_audits",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("underwriter_id", sa.String(length=36), nullable=False),
        sa.Column("overall_risk_tier", sa.String(length=32), nullable=False),
        sa.Column("recommended_irdai_product", sa.String(length=16), nullable=False),
        sa.Column("brief_json", sa.JSON(), nullable=False),
        sa.Column("execution_time_ms", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["underwriter_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_assessment_audits_client_id", "assessment_audits", ["client_id"], unique=False)
    op.create_index("ix_assessment_audits_underwriter_id", "assessment_audits", ["underwriter_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_assessment_audits_underwriter_id", table_name="assessment_audits")
    op.drop_index("ix_assessment_audits_client_id", table_name="assessment_audits")
    op.drop_table("assessment_audits")
    op.drop_index("ix_client_step_data_client_id", table_name="client_step_data")
    op.drop_table("client_step_data")
    op.drop_index("ix_clients_slug", table_name="clients")
    op.drop_index("ix_clients_underwriter_id", table_name="clients")
    op.drop_table("clients")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
