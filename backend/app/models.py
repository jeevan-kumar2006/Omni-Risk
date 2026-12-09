"""SQLAlchemy ORM models for multi-tenant Indian commercial P&C underwriting."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="UNDERWRITER")  # ADMIN | UNDERWRITER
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
    underwriter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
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
    brief_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    execution_time_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="assessments")
    underwriter: Mapped["User"] = relationship(back_populates="assessments")
