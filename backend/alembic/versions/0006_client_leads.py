"""Add client_leads table for public landing-page Contact the Team inquiries.

Revision ID: 0006_client_leads
Revises: 0005_admin_governance_overhaul
Create Date: 2026-12-12 16:45:00
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0006_client_leads"
down_revision = "0005_admin_governance_overhaul"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("client_leads"):
        op.create_table(
            "client_leads",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("company_name", sa.String(length=255), nullable=False),
            sa.Column("contact_name", sa.String(length=255), nullable=False),
            sa.Column("email", sa.String(length=255), nullable=False),
            sa.Column("phone", sa.String(length=64), nullable=False),
            sa.Column("city_state", sa.String(length=255), nullable=True),
            sa.Column("business_type", sa.String(length=255), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("status", sa.String(length=32), nullable=False, server_default="NEW"),
            sa.Column(
                "onboarded_client_id",
                sa.String(length=36),
                sa.ForeignKey("clients.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("onboarded_file_id", sa.String(length=15), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_client_leads_email", "client_leads", ["email"])
        op.create_index("ix_client_leads_status", "client_leads", ["status"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("client_leads"):
        op.drop_index("ix_client_leads_status", table_name="client_leads")
        op.drop_index("ix_client_leads_email", table_name="client_leads")
        op.drop_table("client_leads")
