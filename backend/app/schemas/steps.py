"""Strict Pydantic v2 schemas for 4-step Indian Commercial Property onboarding & JSON import."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

GSTIN_PATTERN = r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$"
PINCODE_PATTERN = r"^[1-9][0-9]{5}$"

# Valid Indian GST State / UT codes (01-38 plus 97 Other Territory)
VALID_INDIAN_GST_STATE_CODES = {f"{i:02d}" for i in range(1, 39)} | {"97"}


class ExtractionMetadata(BaseModel):
    provenance: Literal["PDF_DETERMINISTIC", "PDF_LLM_FALLBACK", "JSON_IMPORT", "MANUAL", "SKIPPED"] = "PDF_DETERMINISTIC"
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    needs_review: bool = False
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    uncertain_fields: list[str] = Field(default_factory=list)
    sha256: Optional[str] = None
    file_size_bytes: Optional[int] = None
    page_count: Optional[int] = None
    duplicate_detected: bool = False
    warnings: list[str] = Field(default_factory=list)


class Step1BusinessValuation(BaseModel):
    gstin: str = Field(..., pattern=GSTIN_PATTERN)
    legal_entity_name: str = Field(..., min_length=2, max_length=255)
    pincode: str = Field(..., pattern=PINCODE_PATTERN)
    occupancy_type: str = Field(..., min_length=2, max_length=255)
    reinstatement_value_inr: float = Field(..., gt=0)
    sum_insured_inr: float = Field(..., gt=0)
    valuation_status: Literal["VERIFIED", "UNVERIFIED"] = "VERIFIED"
    source_document: Optional[str] = None

    @field_validator("gstin", mode="before")
    @classmethod
    def _normalize_gstin(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().upper()
        return value

    @field_validator("gstin")
    @classmethod
    def _validate_gstin_state_code(cls, value: str) -> str:
        state_code = value[:2]
        if state_code not in VALID_INDIAN_GST_STATE_CODES:
            raise ValueError(f"Invalid Indian GSTIN state code '{state_code}'. Must be 01-38 or 97.")
        return value

    @field_validator("pincode", mode="before")
    @classmethod
    def _normalize_pincode(cls, value: Any) -> Any:
        if isinstance(value, (str, int)):
            return str(value).strip()
        return value

    def compute_underinsurance_pct(self) -> float:
        if self.reinstatement_value_inr <= 0:
            return 0.0
        diff = self.reinstatement_value_inr - self.sum_insured_inr
        return round(max(0.0, (diff / self.reinstatement_value_inr) * 100.0), 2)


class Step2BuildingHazard(BaseModel):
    building_age_years: Optional[int] = Field(None, ge=0, le=150)
    roof_construction: Optional[Literal["RCC", "Asbestos", "Metal Sheet"]] = None
    floor_area_sqft: Optional[float] = Field(None, gt=0)
    bis_seismic_zone: Optional[Literal["Zone II", "Zone III", "Zone IV", "Zone V"]] = None
    stfi_flood_proximity: Optional[str] = None
    structural_docs: Literal["VERIFIED", "SKIPPED"] = "VERIFIED"
    source_document: Optional[str] = None


class Step3FireSafety(BaseModel):
    fire_noc_number: Optional[str] = None
    fire_noc_expiry_date: Optional[date] = None
    nbc_group: Optional[str] = None
    sprinkler_installed: Optional[bool] = None
    hydrant_status: Optional[str] = None
    cea_electrical_audit_valid: Optional[bool] = None
    fire_noc_status: Literal["VALID", "EXPIRED", "MISSING"] = "VALID"
    source_document: Optional[str] = None

    @model_validator(mode="after")
    def _sync_and_validate_noc(self) -> "Step3FireSafety":
        if self.fire_noc_status == "MISSING":
            return self
        if self.fire_noc_expiry_date is not None:
            if self.fire_noc_expiry_date < date.today():
                self.fire_noc_status = "EXPIRED"
            else:
                self.fire_noc_status = "VALID"
        elif self.fire_noc_status == "VALID" and not self.fire_noc_number:
            raise ValueError(
                "fire_noc_status cannot be 'VALID' without fire_noc_number and fire_noc_expiry_date."
            )
        return self


class Step4ClaimsLedger(BaseModel):
    prior_claims_count_3yr: Optional[int] = Field(None, ge=0)
    total_loss_inr: Optional[float] = Field(None, ge=0)
    peril_categories: list[str] = Field(default_factory=list)
    claims_history: Literal["VERIFIED", "UNVERIFIED"] = "VERIFIED"
    source_document: Optional[str] = None

    @model_validator(mode="after")
    def _validate_claims_consistency(self) -> "Step4ClaimsLedger":
        if self.prior_claims_count_3yr == 0 and self.total_loss_inr is not None and self.total_loss_inr > 0:
            raise ValueError("total_loss_inr must be 0 when prior_claims_count_3yr is 0.")
        if (
            self.claims_history == "VERIFIED"
            and self.prior_claims_count_3yr is not None
            and self.prior_claims_count_3yr > 0
            and self.total_loss_inr is None
        ):
            raise ValueError("total_loss_inr is required when verified prior_claims_count_3yr > 0.")
        return self


class StepSkipRequest(BaseModel):
    """Payload for explicitly skipping a step (with optional manual Step 1 fallback)."""

    manual_data: Optional[dict[str, Any]] = None
    reason: Optional[str] = None


class StepPatchRequest(BaseModel):
    """Payload for updating extracted step attributes via Live JSON Inspector."""

    data: dict[str, Any]


class StepReviewRequest(BaseModel):
    """Human underwriter sign-off for LLM-extracted or uncertain fields."""

    approved: bool = True
    notes: Optional[str] = None


class ClientCreateRequest(BaseModel):
    display_name: str = Field(..., min_length=2, max_length=255)
    underwriter_id: Optional[str] = None


class ClientUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=255)
    underwriter_id: Optional[str] = None


class JsonProfileImportRequest(BaseModel):
    """Direct normalized JSON profile ingestion (supports canonical 4-step and flat PS JSON)."""

    display_name: Optional[str] = Field(None, min_length=2, max_length=255)
    step1: Optional[dict[str, Any]] = None
    step2: Optional[dict[str, Any]] = None
    step3: Optional[dict[str, Any]] = None
    step4: Optional[dict[str, Any]] = None
    # Flat PS-style fields
    business_name: Optional[str] = None
    legal_entity_name: Optional[str] = None
    gstin: Optional[str] = None
    pincode: Optional[str] = None
    occupancy_type: Optional[str] = None
    reinstatement_value_inr: Optional[float] = None
    sum_insured_inr: Optional[float] = None
    building_age_years: Optional[int] = None
    roof_age_years: Optional[int] = None
    roof_construction: Optional[Literal["RCC", "Asbestos", "Metal Sheet"]] = None
    floor_area_sqft: Optional[float] = None
    bis_seismic_zone: Optional[Literal["Zone II", "Zone III", "Zone IV", "Zone V"]] = None
    stfi_flood_proximity: Optional[str] = None
    flood_zone: Optional[str] = None
    fire_noc_number: Optional[str] = None
    fire_noc_expiry_date: Optional[date] = None
    fire_noc_valid: Optional[bool] = None
    fire_noc_status: Optional[Literal["VALID", "EXPIRED", "MISSING"]] = None
    nbc_group: Optional[str] = None
    sprinkler_installed: Optional[bool] = None
    hydrant_status: Optional[str] = None
    cea_electrical_audit_valid: Optional[bool] = None
    prior_claims_count_3yr: Optional[int] = None
    total_loss_inr: Optional[float] = None
    peril_categories: Optional[list[str]] = None
    underwriter_id: Optional[str] = None
    run_assessment: bool = False


class StepStateResponse(BaseModel):
    step_number: int
    status: Literal["PENDING", "UPLOADED", "MANUAL", "SKIPPED"]
    source_document: Optional[str] = None
    extracted_json: Optional[dict[str, Any]] = None
    extraction_metadata: Optional[dict[str, Any]] = None
    vector_sync_status: str = "SYNCED"
    updated_at: Optional[datetime] = None


class ClientSummaryResponse(BaseModel):
    id: str
    file_id: str
    underwriter_id: str
    underwriter_name: Optional[str] = None
    underwriter_email: Optional[str] = None
    display_name: str
    slug: Optional[str] = None
    completed_steps: int = 0
    skipped_steps: int = 0
    latest_risk_tier: Optional[str] = None
    latest_irdai_product: Optional[str] = None
    latest_execution_time_ms: Optional[int] = None
    created_at: datetime
    updated_at: datetime


class ClientDetailResponse(BaseModel):
    id: str
    file_id: str
    underwriter_id: str
    underwriter_name: Optional[str] = None
    underwriter_email: Optional[str] = None
    display_name: str
    slug: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    steps: dict[str, StepStateResponse]
    latest_assessment: Optional[dict[str, Any]] = None


class JsonProfileImportResponse(BaseModel):
    client: ClientDetailResponse
    assessment: Optional[dict[str, Any]] = None


class AssessmentHistoryItem(BaseModel):
    id: str
    client_id: str
    version_number: int
    overall_risk_tier: str
    recommended_irdai_product: str
    policy_version: Optional[str] = None
    actor_user_id: Optional[str] = None
    actor_email: Optional[str] = None
    actor_name: Optional[str] = None
    model_used: Optional[str] = None
    prompt_version: Optional[str] = None
    execution_time_ms: int
    created_at: datetime
    brief_json: dict[str, Any]


class AssessmentComparisonResponse(BaseModel):
    client_id: str
    baseline: AssessmentHistoryItem
    candidate: AssessmentHistoryItem
    risk_tier_changed: bool
    product_changed: bool
    added_breaches: list[str] = Field(default_factory=list)
    resolved_breaches: list[str] = Field(default_factory=list)
    rule_diffs: list[dict[str, Any]] = Field(default_factory=list)


class WhatIfRequest(BaseModel):
    step_overrides: dict[str, dict[str, Any]] = Field(
        default_factory=dict,
        description="Partial step field overrides keyed by '1'..'4'. Executed non-destructively in memory.",
    )
    run_llm: bool = Field(
        default=False,
        description="When False, runs instant deterministic + RAG evidence simulation without mutating DB.",
    )


class BindingConditionOut(BaseModel):
    id: str
    client_id: str
    assessment_id: Optional[str] = None
    clause_id: Optional[str] = None
    condition_text: str
    status: Literal["OPEN", "EVIDENCE_SUBMITTED", "VERIFIED", "WAIVED"]
    evidence_note: Optional[str] = None
    waiver_reason: Optional[str] = None
    updated_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class BindingConditionUpdateRequest(BaseModel):
    status: Literal["OPEN", "EVIDENCE_SUBMITTED", "VERIFIED", "WAIVED"]
    evidence_note: Optional[str] = Field(default=None, max_length=2000)
    waiver_reason: Optional[str] = Field(default=None, max_length=2000)


class PolicyVersionOut(BaseModel):
    id: str
    version_tag: str
    effective_date: str
    parameters_json: dict[str, Any]
    status: str = "ACTIVE"
    vector_status: str = "INDEXED"
    previous_version_tag: Optional[str] = None
    error_detail: Optional[str] = None
    change_note: Optional[str] = None
    updated_by: Optional[str] = None
    is_active: bool
    created_at: datetime


class PolicyRollbackRequest(BaseModel):
    target_version_tag: Optional[str] = Field(
        default=None,
        description="Specific PolicyVersion tag to activate; defaults to the active version's previous_version_tag.",
    )
    reason: Optional[str] = Field(default=None, max_length=500)


class PolicyReconcileResponse(BaseModel):
    active_policy_version: str
    active_clauses_expected: int
    active_clauses_indexed: int
    reindexed_active: bool
    stale_staged_marked_failed: int
    orphaned_vectors_pruned: int
    consistent: bool
    details: list[str] = Field(default_factory=list)


class VectorReconcileResponse(BaseModel):
    checked_steps: int
    reconciled_steps: int
    failed_steps: int
    errors: list[str] = Field(default_factory=list)
