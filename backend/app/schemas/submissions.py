"""Pydantic v2 schemas for Underwriter Submissions & Portfolio Audit Views."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

SubmissionDecision = Literal[
    "RECOMMEND_APPROVE",
    "CONDITIONAL_APPROVAL",
    "FLAG_FOR_ADMIN",
    "RECOMMEND_DECLINE",
]
SubmissionStatus = Literal["SUBMITTED", "ADMIN_APPROVED", "ADMIN_RETURNED"]


class SubmissionCreateRequest(BaseModel):
    decision: SubmissionDecision
    remarks: str = Field(default="", max_length=2000)


class SubmissionReviewRequest(BaseModel):
    status: Literal["ADMIN_APPROVED", "ADMIN_RETURNED"]
    admin_notes: str = Field(default="", max_length=2000)


class UnderwriterSubmissionOut(BaseModel):
    id: str
    client_id: str
    client_name: str
    underwriter_id: str
    underwriter_name: str
    underwriter_email: str
    assessment_id: str | None = None
    overall_risk_tier: str | None = None
    recommended_irdai_product: str | None = None
    decision: SubmissionDecision
    remarks: str
    status: SubmissionStatus
    submitted_at: datetime
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    admin_notes: str | None = None


class MySubmissionsResponse(BaseModel):
    submitted_count: int
    submissions: list[UnderwriterSubmissionOut] = Field(default_factory=list)


class PortfolioBreachItem(BaseModel):
    client_id: str
    client_name: str
    risk_tier: str
    irdai_product: str
    clause_id: str
    severity: str
    policy_limit: str
    client_actual_value: str
    source_document: str
    evidence_excerpt: str | None = None
    policy_version: str | None = None


class PortfolioConditionItem(BaseModel):
    id: str
    client_id: str
    client_name: str
    assessment_id: str | None = None
    clause_id: str | None = None
    condition_text: str
    status: Literal["OPEN", "EVIDENCE_SUBMITTED", "VERIFIED", "WAIVED"]
    evidence_note: str | None = None
    waiver_reason: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
