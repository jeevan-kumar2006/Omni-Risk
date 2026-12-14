"""Add immutable actor attribution snapshot columns on assessment_audits.

Revision ID: 0007_audit_actor_attribution
Revises: 0006_client_leads
Create Date: 2026-12-14
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0007_audit_actor_attribution"
down_revision = "0006_client_leads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("assessment_audits"):
        existing_cols = {col["name"] for col in inspector.get_columns("assessment_audits")}
        with op.batch_alter_table("assessment_audits") as batch_op:
            if "actor_user_id" not in existing_cols:
                batch_op.add_column(sa.Column("actor_user_id", sa.String(length=36), nullable=True))
            if "actor_email" not in existing_cols:
                batch_op.add_column(sa.Column("actor_email", sa.String(length=255), nullable=True))
            if "actor_name" not in existing_cols:
                batch_op.add_column(sa.Column("actor_name", sa.String(length=255), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("assessment_audits"):
        existing_cols = {col["name"] for col in inspector.get_columns("assessment_audits")}
        with op.batch_alter_table("assessment_audits") as batch_op:
            if "actor_name" in existing_cols:
                batch_op.drop_column("actor_name")
            if "actor_email" in existing_cols:
                batch_op.drop_column("actor_email")
            if "actor_user_id" in existing_cols:
                batch_op.drop_column("actor_user_id")
