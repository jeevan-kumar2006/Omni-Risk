"""SQLAlchemy ORM models for multi-tenant Indian commercial P&C underwriting."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Boolean, JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _generate_file_id() -> str:
    """Generate a 15-digit numeric file identifier (YYYYMMDD + 7 secure random digits)."""
    date_prefix = datetime.now(timezone.utc).strftime("%Y%m%d")
    suffix = secrets.randbelow(10_000_000)
    return f"{date_prefix}{suffix:07d}"


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="UNDERWRITER")  # ADMIN | UNDERWRITER
    designation: Mapped[str] = mapped_column(String(64), nullable=False, default="Junior Underwriter")
    wallet_balance_inr: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_flagged_for_termination: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    termination_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_terminated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    clients: Mapped[list["Client"]] = relationship(
        back_populates="underwriter",
        cascade="all, delete-orphan",
    )
    assessments: Mapped[list["AssessmentAudit"]] = relationship(
        back_populates="underwriter",
        cascade="all, delete-orphan",
    )


class Client(Base):
    __tablename__ = "clients"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    file_id: Mapped[str] = mapped_column(
        String(15),
        unique=True,
        index=True,
        nullable=False,
        default=_generate_file_id,
    )
    underwriter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    created_by_admin_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str | None] = mapped_column(String(128), index=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )

    underwriter: Mapped["User"] = relationship(back_populates="clients")
    steps: Mapped[list["ClientStepData"]] = relationship(
        back_populates="client",
        cascade="all, delete-orphan",
        order_by="ClientStepData.step_number",
    )
    assessments: Mapped[list["AssessmentAudit"]] = relationship(
        back_populates="client",
        cascade="all, delete-orphan",
        order_by="AssessmentAudit.created_at.desc()",
    )
    artifacts: Mapped[list["DocumentArtifact"]] = relationship(
        back_populates="client",
        cascade="all, delete-orphan",
        order_by="DocumentArtifact.uploaded_at.desc()",
    )
    binding_conditions: Mapped[list["BindingCondition"]] = relationship(
        back_populates="client",
        cascade="all, delete-orphan",
        order_by="BindingCondition.created_at.asc()",
    )


class ClientStepData(Base):
    __tablename__ = "client_step_data"
    __table_args__ = (UniqueConstraint("client_id", "step_number", name="uq_client_step"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    client_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    step_number: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..4
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING")  # PENDING | UPLOADED | MANUAL | SKIPPED
    source_document: Mapped[str | None] = mapped_column(String(255), nullable=True)
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    extracted_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    extraction_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    vector_sync_status: Mapped[str] = mapped_column(String(32), nullable=False, default="SYNCED")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )

    client: Mapped["Client"] = relationship(back_populates="steps")


class AssessmentAudit(Base):
    __tablename__ = "assessment_audits"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    client_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    underwriter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    overall_risk_tier: Mapped[str] = mapped_column(String(32), nullable=False)
    recommended_irdai_product: Mapped[str] = mapped_column(String(16), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    policy_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    actor_user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    actor_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    actor_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    input_snapshot_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    deterministic_findings_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    model_used: Mapped[str | None] = mapped_column(String(128), nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    token_usage_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    brief_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    execution_time_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="assessments")
    underwriter: Mapped["User"] = relationship(back_populates="assessments")
    binding_conditions: Mapped[list["BindingCondition"]] = relationship(
        back_populates="assessment",
    )


class DocumentArtifact(Base):
    __tablename__ = "document_artifacts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    client_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    step_number: Mapped[int] = mapped_column(Integer, nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    ocr_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    uploaded_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="artifacts")


class PolicyVersion(Base):
    __tablename__ = "policy_versions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    version_tag: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    effective_date: Mapped[str] = mapped_column(String(32), nullable=False)
    parameters_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    clauses_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ACTIVE")  # STAGED | ACTIVE | SUPERSEDED | FAILED | ROLLED_BACK
    vector_status: Mapped[str] = mapped_column(String(32), nullable=False, default="INDEXED")  # PENDING | INDEXED | FAILED
    previous_version_tag: Mapped[str | None] = mapped_column(String(32), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, index=True, nullable=True)
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    change_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class BindingCondition(Base):
    __tablename__ = "binding_conditions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    client_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    assessment_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("assessment_audits.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    clause_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    condition_text: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="OPEN",
    )  # OPEN | EVIDENCE_SUBMITTED | VERIFIED | WAIVED
    evidence_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    waiver_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )

    client: Mapped["Client"] = relationship(back_populates="binding_conditions")
    assessment: Mapped["AssessmentAudit | None"] = relationship(back_populates="binding_conditions")


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    ticket_number: Mapped[int] = mapped_column(Integer, unique=True, index=True, nullable=False)
    created_by_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    client_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    clause_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="Guideline Exception",
    )  # Guideline Exception | Client Escalation | Document Discrepancy | System Issue
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="OPEN",
    )  # OPEN | WAITING_ON_USER | CLOSED
    closed_by_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )

    creator: Mapped["User"] = relationship()
    client: Mapped["Client | None"] = relationship()
    messages: Mapped[list["SupportTicketMessage"]] = relationship(
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="SupportTicketMessage.created_at.asc()",
    )


class SupportTicketMessage(Base):
    __tablename__ = "support_ticket_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    ticket_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("support_tickets.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    sender_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    sender_name: Mapped[str] = mapped_column(String(255), nullable=False)
    sender_role: Mapped[str] = mapped_column(String(32), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    ticket: Mapped["SupportTicket"] = relationship(back_populates="messages")


class UnderwriterSubmission(Base):
    __tablename__ = "underwriter_submissions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    client_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    underwriter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    assessment_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("assessment_audits.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    decision: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="RECOMMEND_APPROVE",
    )  # RECOMMEND_APPROVE | CONDITIONAL_APPROVAL | FLAG_FOR_ADMIN | RECOMMEND_DECLINE
    remarks: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(
        String(32),
        index=True,
        nullable=False,
        default="SUBMITTED",
    )  # SUBMITTED | ADMIN_APPROVED | ADMIN_RETURNED
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    reviewed_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    client: Mapped["Client"] = relationship()
    underwriter: Mapped["User"] = relationship()
    assessment: Mapped["AssessmentAudit | None"] = relationship()


class WalletLedger(Base):
    __tablename__ = "wallet_ledger"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    transaction_type: Mapped[str] = mapped_column(String(32), nullable=False, default="DEDUCTION")  # DEDUCTION | CREDIT | PAYOUT
    amount_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_by: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user: Mapped["User"] = relationship()



class ClientLead(Base):
    __tablename__ = "client_leads"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    contact_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    phone: Mapped[str] = mapped_column(String(64), nullable=False)
    city_state: Mapped[str | None] = mapped_column(String(255), nullable=True)
    business_type: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), index=True, nullable=False, default="NEW")  # NEW | CONTACTED | ONBOARDED
    onboarded_client_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("clients.id", ondelete="SET NULL"),
        nullable=True,
    )
    onboarded_file_id: Mapped[str | None] = mapped_column(String(15), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)
