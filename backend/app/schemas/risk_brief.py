"""Deterministic Pydantic v2 output schemas for Omni Risk assessments."""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

RuleStatus = Literal["PASS", "BREACH", "UNKNOWN", "NOT_APPLICABLE", "INSUFFICIENT_EVIDENCE"]


class RuleEvaluation(BaseModel):
    rule_id: str
    clause_id: str
    category: str
    description: str
    status: RuleStatus
    severity: Literal["Info", "Warning", "Major", "Critical"]
    threshold_source: str
    policy_version: str
    effective_date: str
    applicant_value: str
    policy_limit: str
    source_document: str
    explanation: str
    recommended_tier_floor: Optional[Literal["Low", "Moderate", "High", "Decline"]] = None
    deductible_floor_inr: Optional[int] = None
    mandatory_endorsements: list[str] = Field(default_factory=list)
    binding_conditions: list[str] = Field(default_factory=list)


class GuidelineBreach(BaseModel):
    clause_id: str = Field(..., description="Exact clause_id from retrieved/active Indian P&C rules (e.g., CL-4.2)")
    policy_limit: str = Field(..., description="Exact rule threshold from the active policy parameter")
    client_actual_value: str = Field(..., description="Observed value or skip status from the applicant profile")
    source_document: str = Field(..., description="Uploaded PDF filename or 'Skipped / Manual Entry'")
    severity: Literal["Warning", "Major", "Critical"]
    policy_version: str = "v1.0.0"
    evaluation_status: RuleStatus = "BREACH"
    evidence_excerpt: Optional[str] = None


class RetrievedClauseEvidence(BaseModel):
    clause_id: str
    category: str
    irdai_product_tier: str
    effective_date: str = ""
    excerpt: str
    source_document: str
    retrieval_score: Optional[float] = None
    policy_version: Optional[str] = None
    document_id: Optional[str] = None


class ClientDocumentSnippet(BaseModel):
    step_number: int
    source_document: str
    excerpt: str
    page_number: Optional[int] = None
    retrieval_score: Optional[float] = None


class IndianRiskBrief(BaseModel):
    recommended_irdai_product: Literal["BSUS", "BLUS", "SFSP", "IAR"]
    overall_risk_tier: Literal["Low", "Moderate", "High", "Decline"]
    skipped_documents: list[str] = Field(default_factory=list)
    key_risk_indicators: list[str] = Field(default_factory=list)
    guideline_breaches: list[GuidelineBreach] = Field(default_factory=list)
    rule_evaluations: list[RuleEvaluation] = Field(default_factory=list)
    mandatory_endorsements: list[str] = Field(default_factory=list)
    conditional_binding_requirements: list[str] = Field(default_factory=list)
    applicable_deductible_inr: int = Field(..., ge=5000)
    executive_summary: str
    retrieved_evidence: list[RetrievedClauseEvidence] = Field(default_factory=list)
    client_evidence_snippets: list[ClientDocumentSnippet] = Field(default_factory=list)
    execution_time_ms: Optional[int] = None
    policy_version: str = "v1.0.0"
    assessment_id: Optional[str] = None
    model_used: Optional[str] = None
    prompt_version: Optional[str] = None
    insufficient_evidence: bool = False
    token_usage: Optional[dict[str, Any]] = None
