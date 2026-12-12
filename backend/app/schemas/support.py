"""Pydantic v2 schemas for Support & Escalation Tickets and Portfolio/Profile Analytics."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

TicketCategory = Literal[
    "Guideline Exception",
    "Client Escalation",
    "Document Discrepancy",
    "System Issue",
]
TicketStatus = Literal["OPEN", "WAITING_ON_USER", "CLOSED"]


class SupportTicketCreateRequest(BaseModel):
    subject: str = Field(..., min_length=4, max_length=255)
    category: TicketCategory = "Guideline Exception"
    client_id: str | None = None
    clause_id: str | None = Field(default=None, max_length=32)
    description: str = Field(..., min_length=8, max_length=4000)


class SupportTicketReplyRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=4000)


class SupportTicketUpdateRequest(BaseModel):
    status: TicketStatus


class SupportTicketMessageOut(BaseModel):
    id: str
    ticket_id: str
    sender_id: str
    sender_name: str
    sender_role: str
    body: str
    created_at: datetime


class SupportTicketOut(BaseModel):
    id: str
    ticket_number: int
    created_by_user_id: str
    created_by_name: str
    created_by_email: str
    client_id: str | None = None
    client_name: str | None = None
    clause_id: str | None = None
    subject: str
    category: TicketCategory
    description: str
    status: TicketStatus
    closed_by_admin: bool = False
    created_at: datetime
    updated_at: datetime
    message_count: int = 0
    messages: list[SupportTicketMessageOut] = Field(default_factory=list)


class BreachRankItem(BaseModel):
    clause_id: str
    label: str
    count: int
    share_pct: float
    severity: str = "Major"


class DailyActivityPoint(BaseModel):
    date: str
    label: str
    assessments_run: int
    updates_count: int


class AnalyticsSummaryResponse(BaseModel):
    # Projects & Rule Evaluation metrics
    total_clients: int
    pending_clients: int
    assessed_clients: int
    active_rules_count: int
    runs_audited: int
    rules_evaluated: int
    compliance_score_pct: float
    clean_pass_rate_pct: float
    bindable_rate_pct: float

    # Outcome mix across evaluated rules
    outcome_pass_count: int
    outcome_conditional_count: int
    outcome_breach_count: int
    outcome_pass_pct: float
    outcome_conditional_pct: float
    outcome_breach_pct: float

    # Top triggered breaches
    top_breaches: list[BreachRankItem] = Field(default_factory=list)

    # Profile & Underwriter Activity metrics
    assessments_this_week: int
    completion_pct: float
    pending_reviews_count: int
    total_assessments_count: int
    onboarding_steps_completed: int
    onboarding_steps_total: int
    conditions_total: int
    conditions_verified: int

    # Daily bar chart series
    range_days: int
    daily_activity: list[DailyActivityPoint] = Field(default_factory=list)
