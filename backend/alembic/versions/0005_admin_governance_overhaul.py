"""Admin governance overhaul: User designation/wallet/termination, Client 15-digit file_id, Support closed_by_admin, WalletLedger.

Revision ID: 0005_admin_governance_overhaul
Revises: 0004_submissions_and_avatar
Create Date: 2026-12-12
"""
from datetime import datetime, timezone
import secrets
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_admin_governance_overhaul"
down_revision: Union[str, Sequence[str], None] = "0004_submissions_and_avatar"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column("designation", sa.String(length=64), nullable=False, server_default="Junior Underwriter")
        )
        batch_op.add_column(
            sa.Column("wallet_balance_inr", sa.Integer(), nullable=False, server_default="0")
        )
        batch_op.add_column(
            sa.Column("is_flagged_for_termination", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch_op.add_column(sa.Column("termination_reason", sa.Text(), nullable=True))
        batch_op.add_column(
            sa.Column("is_terminated", sa.Boolean(), nullable=False, server_default=sa.false())
        )

    op.execute(sa.text("UPDATE users SET designation = 'Admin' WHERE role = 'ADMIN'"))

    with op.batch_alter_table("clients") as batch_op:
        batch_op.add_column(sa.Column("file_id", sa.String(length=15), nullable=True))
        batch_op.add_column(sa.Column("created_by_admin_id", sa.String(length=36), nullable=True))

    # Backfill existing clients with unique 15-digit numeric file_id values
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id FROM clients")).fetchall()
    used_ids: set[str] = set()
    date_prefix = datetime.now(timezone.utc).strftime("%Y%m%d")
    for (cid,) in rows:
        while True:
            candidate = f"{date_prefix}{secrets.randbelow(10_000_000):07d}"
            if candidate not in used_ids:
                used_ids.add(candidate)
                break
        conn.execute(
            sa.text("UPDATE clients SET file_id = :fid WHERE id = :cid"),
            {"fid": candidate, "cid": cid},
        )

    with op.batch_alter_table("clients") as batch_op:
        batch_op.alter_column("file_id", existing_type=sa.String(length=15), nullable=False)
        batch_op.create_index("ix_clients_file_id", ["file_id"], unique=True)

    with op.batch_alter_table("support_tickets") as batch_op:
        batch_op.add_column(
            sa.Column("closed_by_admin", sa.Boolean(), nullable=False, server_default=sa.false())
        )

    op.create_table(
        "wallet_ledger",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("transaction_type", sa.String(length=32), nullable=False, server_default="DEDUCTION"),
        sa.Column("amount_inr", sa.Integer(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_wallet_ledger_user_id", "wallet_ledger", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_wallet_ledger_user_id", table_name="wallet_ledger")
    op.drop_table("wallet_ledger")

    with op.batch_alter_table("support_tickets") as batch_op:
        batch_op.drop_column("closed_by_admin")

    with op.batch_alter_table("clients") as batch_op:
        batch_op.drop_index("ix_clients_file_id")
        batch_op.drop_column("created_by_admin_id")
        batch_op.drop_column("file_id")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("is_terminated")
        batch_op.drop_column("termination_reason")
        batch_op.drop_column("is_flagged_for_termination")
        batch_op.drop_column("wallet_balance_inr")
        batch_op.drop_column("designation")
