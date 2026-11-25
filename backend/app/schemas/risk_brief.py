"""Deterministic Pydantic v2 output schemas for Omni Risk assessments."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class GuidelineBreach(BaseModel):
    clause_id: str = Field(..., description="Exact clause_id from retrieved global_indian_pc_rules (e.g., CL-4.2)")
    policy_limit: str = Field(..., description="Exact rule threshold from the retrieved clause")
    client_actual_value: str = Field(..., description="Observed value or skip status from the applicant profile")
    source_document: str = Field(..., description="Uploaded PDF filename or 'Skipped / Manual Entry'")
    severity: Literal["Warning", "Major", "Critical"]


class RetrievedClauseEvidence(BaseModel):
    clause_id: str
    category: str
    irdai_product_tier: str
    effective_date: str = ""
    excerpt: str
    source_document: str


class ClientDocumentSnippet(BaseModel):
    step_number: int
    source_document: str
    excerpt: str


class IndianRiskBrief(BaseModel):
    recommended_irdai_product: Literal["BSUS", "BLUS", "SFSP", "IAR"]
    overall_risk_tier: Literal["Low", "Moderate", "High", "Decline"]
    skipped_documents: list[str] = Field(default_factory=list)
    key_risk_indicators: list[str] = Field(default_factory=list)
    guideline_breaches: list[GuidelineBreach] = Field(default_factory=list)
    mandatory_endorsements: list[str] = Field(default_factory=list)
    conditional_binding_requirements: list[str] = Field(default_factory=list)
    applicable_deductible_inr: int = Field(..., ge=5000)
    executive_summary: str
    retrieved_evidence: list[RetrievedClauseEvidence] = Field(default_factory=list)
    client_evidence_snippets: list[ClientDocumentSnippet] = Field(default_factory=list)
    execution_time_ms: Optional[int] = None
