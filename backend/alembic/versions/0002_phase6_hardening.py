"""Phase 6 hardening: metadata, sync status, document artifacts, policy versions, binding conditions, versioned assessments.

Revision ID: 0002_phase6_hardening
Revises: 0001_initial_schema
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_phase6_hardening"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("client_step_data") as batch_op:
        batch_op.add_column(sa.Column("extraction_metadata", sa.JSON(), nullable=True))
        batch_op.add_column(
            sa.Column("vector_sync_status", sa.String(length=32), nullable=False, server_default="SYNCED")
        )

    with op.batch_alter_table("assessment_audits") as batch_op:
        batch_op.add_column(
            sa.Column("version_number", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.add_column(sa.Column("policy_version", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("input_snapshot_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("deterministic_findings_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("model_used", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("prompt_version", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("token_usage_json", sa.JSON(), nullable=True))

    op.create_table(
        "document_artifacts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("step_number", sa.Integer(), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("file_size_bytes", sa.Integer(), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("ocr_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("uploaded_by", sa.String(length=255), nullable=True),
        sa.Column("uploaded_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_document_artifacts_client_id", "document_artifacts", ["client_id"], unique=False)
    op.create_index("ix_document_artifacts_sha256", "document_artifacts", ["sha256"], unique=False)

    op.create_table(
        "policy_versions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("version_tag", sa.String(length=32), nullable=False),
        sa.Column("effective_date", sa.String(length=32), nullable=False),
        sa.Column("parameters_json", sa.JSON(), nullable=False),
        sa.Column("change_note", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.String(length=255), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_policy_versions_version_tag", "policy_versions", ["version_tag"], unique=True)

    op.create_table(
        "binding_conditions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=36), nullable=False),
        sa.Column("assessment_id", sa.String(length=36), nullable=True),
        sa.Column("clause_id", sa.String(length=32), nullable=True),
        sa.Column("condition_text", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="OPEN"),
        sa.Column("evidence_note", sa.Text(), nullable=True),
        sa.Column("waiver_reason", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["assessment_id"], ["assessment_audits.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_binding_conditions_client_id", "binding_conditions", ["client_id"], unique=False)
    op.create_index("ix_binding_conditions_assessment_id", "binding_conditions", ["assessment_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_binding_conditions_assessment_id", table_name="binding_conditions")
    op.drop_index("ix_binding_conditions_client_id", table_name="binding_conditions")
    op.drop_table("binding_conditions")
    op.drop_index("ix_policy_versions_version_tag", table_name="policy_versions")
    op.drop_table("policy_versions")
    op.drop_index("ix_document_artifacts_sha256", table_name="document_artifacts")
    op.drop_index("ix_document_artifacts_client_id", table_name="document_artifacts")
    op.drop_table("document_artifacts")

    with op.batch_alter_table("assessment_audits") as batch_op:
        batch_op.drop_column("token_usage_json")
        batch_op.drop_column("prompt_version")
        batch_op.drop_column("model_used")
        batch_op.drop_column("deterministic_findings_json")
        batch_op.drop_column("input_snapshot_json")
        batch_op.drop_column("policy_version")
        batch_op.drop_column("version_number")

    with op.batch_alter_table("client_step_data") as batch_op:
        batch_op.drop_column("vector_sync_status")
        batch_op.drop_column("extraction_metadata")
