"""Pydantic v2 schemas for Underwriter Submissions & Portfolio Audit Views."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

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
    deduct_commission: bool = False
    deduction_amount_inr: int = Field(default=0, ge=0, le=500000)


class UnderwriterSubmissionOut(BaseModel):
    id: str
    client_id: str
    file_id: str | None = None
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
    returned_count_for_underwriter: int = 0


class WalletTransactionOut(BaseModel):
    id: str
    user_id: str
    transaction_type: str
    amount_inr: int
    reason: str
    created_by: str
    created_at: datetime


class UnderwriterWalletOut(BaseModel):
    user_id: str
    full_name: str
    email: str
    designation: str
    wallet_balance_inr: int
    verified_files_count: int
    submitted_files_count: int = 0
    returned_count: int
    total_credited_inr: int = 0
    total_deducted_inr: int
    is_flagged_for_termination: bool = False
    termination_reason: str | None = None
    is_terminated: bool = False
    transactions: list[WalletTransactionOut] = Field(default_factory=list)


class WalletDeductionRequest(BaseModel):
    amount_inr: int = Field(..., ge=1, le=500000)
    reason: str = Field(..., min_length=5, max_length=1000)
    submission_id: str | None = Field(default=None, max_length=36)


class ReturnedItemOut(BaseModel):
    submission_id: str
    client_id: str
    file_id: str | None = None
    client_name: str
    decision: str
    admin_notes: str | None = None
    returned_at: datetime | None = None
    reviewed_by: str | None = None


class UnderwriterActivityOut(BaseModel):
    user_id: str
    full_name: str
    email: str
    designation: str
    is_flagged_for_termination: bool = False
    termination_reason: str | None = None
    is_terminated: bool = False
    assigned_clients: int
    completed_assessments: int
    submitted_files: int
    approved_count: int
    returned_count: int
    compliance_score_pct: float
    wallet_balance_inr: int
    total_deducted_inr: int
    returned_items: list[ReturnedItemOut] = Field(default_factory=list)
    weekly_activity: list[dict[str, Any]] = Field(default_factory=list)


class AdminDailyActivityPoint(BaseModel):
    date: str
    label: str
    approved_count: int
    returned_count: int
    clients_created_count: int


class AdminProfileStatsOut(BaseModel):
    files_approved: int
    files_returned: int
    clients_created_assigned: int
    active_underwriters: int
    flagged_underwriters: int
    open_support_tickets: int
    total_deductions_count: int
    approval_rate_pct: float = 0.0
    total_submissions_reviewed: int = 0
    assigned_clients_count: int = 0
    range_days: int = 7
    daily_activity: list[AdminDailyActivityPoint] = Field(default_factory=list)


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
