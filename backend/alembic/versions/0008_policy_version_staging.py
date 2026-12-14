"""Add staged activation, authoritative clauses snapshot, rollback & idempotency columns to policy_versions.

Revision ID: 0008_policy_version_staging
Revises: 0007_audit_actor_attribution
Create Date: 2026-12-14
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0008_policy_version_staging"
down_revision = "0007_audit_actor_attribution"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("policy_versions"):
        existing_cols = {col["name"] for col in inspector.get_columns("policy_versions")}
        with op.batch_alter_table("policy_versions") as batch_op:
            if "clauses_json" not in existing_cols:
                batch_op.add_column(sa.Column("clauses_json", sa.JSON(), nullable=True))
            if "status" not in existing_cols:
                batch_op.add_column(sa.Column("status", sa.String(length=32), nullable=False, server_default="ACTIVE"))
            if "vector_status" not in existing_cols:
                batch_op.add_column(sa.Column("vector_status", sa.String(length=32), nullable=False, server_default="INDEXED"))
            if "previous_version_tag" not in existing_cols:
                batch_op.add_column(sa.Column("previous_version_tag", sa.String(length=32), nullable=True))
            if "idempotency_key" not in existing_cols:
                batch_op.add_column(sa.Column("idempotency_key", sa.String(length=128), nullable=True))
            if "error_detail" not in existing_cols:
                batch_op.add_column(sa.Column("error_detail", sa.Text(), nullable=True))

        existing_indexes = {idx["name"] for idx in inspector.get_indexes("policy_versions")}
        if "ix_policy_versions_idempotency_key" not in existing_indexes:
            op.create_index("ix_policy_versions_idempotency_key", "policy_versions", ["idempotency_key"], unique=True)

        op.execute(sa.text("UPDATE policy_versions SET status = 'SUPERSEDED' WHERE is_active = 0 AND status = 'ACTIVE'"))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("policy_versions"):
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("policy_versions")}
        if "ix_policy_versions_idempotency_key" in existing_indexes:
            op.drop_index("ix_policy_versions_idempotency_key", table_name="policy_versions")
        existing_cols = {col["name"] for col in inspector.get_columns("policy_versions")}
        with op.batch_alter_table("policy_versions") as batch_op:
            for col in ("error_detail", "idempotency_key", "previous_version_tag", "vector_status", "status", "clauses_json"):
                if col in existing_cols:
                    batch_op.drop_column(col)
