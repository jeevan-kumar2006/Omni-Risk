"""Strict Pydantic v2 schemas for 4-step Indian Commercial Property onboarding."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

GSTIN_PATTERN = r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$"
PINCODE_PATTERN = r"^[1-9][0-9]{5}$"


class Step1BusinessValuation(BaseModel):
    gstin: str = Field(..., pattern=GSTIN_PATTERN)
    legal_entity_name: str = Field(..., min_length=2)
    pincode: str = Field(..., pattern=PINCODE_PATTERN)
    occupancy_type: str = Field(..., min_length=2)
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
    def _sync_expiry_status(self) -> "Step3FireSafety":
        if self.fire_noc_status == "MISSING":
            return self
        if self.fire_noc_expiry_date is not None:
            if self.fire_noc_expiry_date < date.today():
                self.fire_noc_status = "EXPIRED"
            else:
                self.fire_noc_status = "VALID"
        return self


class Step4ClaimsLedger(BaseModel):
    prior_claims_count_3yr: Optional[int] = Field(None, ge=0)
    total_loss_inr: Optional[float] = Field(None, ge=0)
    peril_categories: list[str] = Field(default_factory=list)
    claims_history: Literal["VERIFIED", "UNVERIFIED"] = "VERIFIED"
    source_document: Optional[str] = None


class StepSkipRequest(BaseModel):
    """Payload for explicitly skipping a step (with optional manual Step 1 fallback)."""

    manual_data: Optional[dict[str, Any]] = None
    reason: Optional[str] = None


class StepPatchRequest(BaseModel):
    """Payload for updating extracted step attributes via Live JSON Inspector."""

    data: dict[str, Any]


class ClientCreateRequest(BaseModel):
    display_name: str = Field(..., min_length=2, max_length=255)


class StepStateResponse(BaseModel):
    step_number: int
    status: Literal["PENDING", "UPLOADED", "MANUAL", "SKIPPED"]
    source_document: Optional[str] = None
    extracted_json: Optional[dict[str, Any]] = None
    updated_at: Optional[datetime] = None


class ClientSummaryResponse(BaseModel):
    id: str
    underwriter_id: str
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
    underwriter_id: str
    display_name: str
    slug: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    steps: dict[str, StepStateResponse]
    latest_assessment: Optional[dict[str, Any]] = None
