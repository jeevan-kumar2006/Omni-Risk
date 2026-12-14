"""Validated structured policy parameter registry linked to manual clause IDs."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from threading import RLock
from typing import Any

from pydantic import BaseModel, Field, model_validator

from app.config import PROJECT_ROOT

logger = logging.getLogger(__name__)

POLICY_STATE_FILE = PROJECT_ROOT / "data" / "policy_config.json"


class PolicyParameters(BaseModel):
    """Authoritative numeric thresholds extracted from indian_commercial_pc_manual.md."""

    # CL-1.1: IRDAI Product Sum Insured Tiers & Statutory Base Deductibles (INR)
    bsus_max_inr: float = Field(default=50_000_000.0, gt=0)
    blus_max_inr: float = Field(default=500_000_000.0, gt=0)
    iar_min_inr: float = Field(default=1_000_000_000.0, gt=0)
    bsus_deductible_inr: int = Field(default=5_000, ge=1000)
    blus_deductible_inr: int = Field(default=10_000, ge=1000)
    sfsp_deductible_inr: int = Field(default=50_000, ge=5000)
    iar_deductible_inr: int = Field(default=100_000, ge=5000)

    # CL-1.2: IRDAI Underinsurance Tolerance (%)
    bsus_blus_underinsurance_tolerance_pct: float = Field(default=15.0, gt=0, le=50.0)
    sfsp_iar_underinsurance_tolerance_pct: float = Field(default=10.0, gt=0, le=50.0)

    # CL-3.2: Sprinkler Area Mandate (sq. ft.)
    sprinkler_area_threshold_sqft: float = Field(default=10_000.0, gt=0)

    # CL-3.3: CEA Electrical Audit Sum Insured Threshold (INR)
    cea_audit_sum_insured_threshold_inr: float = Field(default=50_000_000.0, gt=0)

    # CL-4.1 & CL-4.2: Building & Roof Age Limits (Years)
    rcc_max_age_years: int = Field(default=35, ge=5, le=100)
    non_rcc_loading_min_age_years: int = Field(default=15, ge=1, le=50)
    non_rcc_max_age_years: int = Field(default=25, ge=5, le=80)
    non_rcc_decline_age_years: int = Field(default=35, ge=10, le=100)

    # CL-5.1 & CL-5.2: STFI & BIS Seismic Deductibles (INR)
    moderate_stfi_deductible_inr: int = Field(default=25_000, ge=5000)
    high_stfi_deductible_inr: int = Field(default=50_000, ge=5000)
    seismic_high_deductible_inr: int = Field(default=50_000, ge=5000)
    seismic_structural_check_age_years: int = Field(default=20, ge=5, le=80)

    # CL-6.1 & CL-6.2: 3-Year Claims Frequency & Severity Thresholds (INR)
    minor_claim_max_loss_inr: float = Field(default=1_500_000.0, ge=0)
    high_risk_claims_count_threshold: int = Field(default=1, ge=0, le=20)
    high_risk_loss_threshold_inr: float = Field(default=2_500_000.0, ge=0)
    decline_claims_count_threshold: int = Field(default=3, ge=1, le=50)
    decline_loss_threshold_inr: float = Field(default=10_000_000.0, ge=0)
    claims_elevated_deductible_inr: int = Field(default=25_000, ge=5000)
    rsmd_deductible_inr: int = Field(default=25_000, ge=5000)

    # CL-7.4: Unverified Claims Ledger Minimum Deductible (INR)
    unverified_claims_min_deductible_inr: int = Field(default=10_000, ge=5000)

    @model_validator(mode="after")
    def _validate_cross_thresholds(self) -> "PolicyParameters":
        if not (self.bsus_max_inr < self.blus_max_inr <= self.iar_min_inr):
            raise ValueError("Must satisfy bsus_max_inr < blus_max_inr <= iar_min_inr.")
        if self.non_rcc_max_age_years > self.non_rcc_decline_age_years:
            raise ValueError("non_rcc_max_age_years cannot exceed non_rcc_decline_age_years.")
        if self.non_rcc_loading_min_age_years > self.non_rcc_max_age_years:
            raise ValueError("non_rcc_loading_min_age_years cannot exceed non_rcc_max_age_years.")
        if self.high_risk_claims_count_threshold >= self.decline_claims_count_threshold:
            raise ValueError("high_risk_claims_count_threshold must be less than decline_claims_count_threshold.")
        return self


CLAUSE_PARAM_MAP: dict[str, tuple[str, ...]] = {
    "CL-1.1": (
        "bsus_max_inr",
        "blus_max_inr",
        "iar_min_inr",
        "bsus_deductible_inr",
        "blus_deductible_inr",
        "sfsp_deductible_inr",
        "iar_deductible_inr",
    ),
    "CL-1.2": ("bsus_blus_underinsurance_tolerance_pct", "sfsp_iar_underinsurance_tolerance_pct"),
    "CL-3.2": ("sprinkler_area_threshold_sqft",),
    "CL-3.3": ("cea_audit_sum_insured_threshold_inr",),
    "CL-4.1": ("rcc_max_age_years", "non_rcc_loading_min_age_years"),
    "CL-4.2": ("rcc_max_age_years", "non_rcc_max_age_years", "non_rcc_decline_age_years"),
    "CL-5.1": ("moderate_stfi_deductible_inr", "high_stfi_deductible_inr"),
    "CL-5.2": ("seismic_high_deductible_inr", "seismic_structural_check_age_years"),
    "CL-6.1": (
        "minor_claim_max_loss_inr",
        "high_risk_claims_count_threshold",
        "high_risk_loss_threshold_inr",
        "decline_claims_count_threshold",
        "decline_loss_threshold_inr",
        "claims_elevated_deductible_inr",
    ),
    "CL-6.2": ("rsmd_deductible_inr",),
    "CL-7.4": ("unverified_claims_min_deductible_inr",),
}


class PolicyConfigState(BaseModel):
    policy_version: str = "v1.0.0"
    effective_date: str = "2025-04-01"
    parameters: PolicyParameters = Field(default_factory=PolicyParameters)
    clause_effective_dates: dict[str, str] = Field(default_factory=dict)


_LOCK = RLock()
_ACTIVE_CONFIG: PolicyConfigState | None = None


def _bump_patch_version(version_tag: str) -> str:
    m = re.match(r"^v(\d+)\.(\d+)\.(\d+)$", version_tag.strip())
    if not m:
        return "v1.0.1"
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"v{major}.{minor}.{patch + 1}"


def _load_persisted_config() -> PolicyConfigState:
    if POLICY_STATE_FILE.exists():
        try:
            raw = json.loads(POLICY_STATE_FILE.read_text(encoding="utf-8"))
            return PolicyConfigState.model_validate(raw)
        except Exception as exc:
            logger.warning("Failed to load %s (%s); using authoritative defaults.", POLICY_STATE_FILE, exc)
    return PolicyConfigState()


def _persist_config(state: PolicyConfigState) -> None:
    try:
        POLICY_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        POLICY_STATE_FILE.write_text(state.model_dump_json(indent=2), encoding="utf-8")
    except Exception as exc:
        logger.warning("Could not persist policy config file %s: %s", POLICY_STATE_FILE, exc)


def set_active_policy_cache(state: PolicyConfigState) -> None:
    """Update process-local active policy cache after SQLite activation or rollback."""
    global _ACTIVE_CONFIG
    with _LOCK:
        _ACTIVE_CONFIG = state.model_copy(deep=True)


def get_active_policy_config(db: Any | None = None) -> PolicyConfigState:
    """Return active PolicyConfigState (from DB PolicyVersion if present, else memory/file)."""
    global _ACTIVE_CONFIG
    if db is not None:
        try:
            from app.models import PolicyVersion  # available once Phase 6 adds table

            row = (
                db.query(PolicyVersion)
                .filter(PolicyVersion.is_active.is_(True), PolicyVersion.status == "ACTIVE")
                .order_by(PolicyVersion.created_at.desc())
                .first()
            )
            if row is not None:
                params = PolicyParameters.model_validate(row.parameters_json)
                return PolicyConfigState(
                    policy_version=row.version_tag,
                    effective_date=row.effective_date,
                    parameters=params,
                )
        except Exception as exc:
            logger.warning("Could not load active PolicyVersion from DB (%s); falling back to cached state.", exc)

    with _LOCK:
        if _ACTIVE_CONFIG is None:
            _ACTIVE_CONFIG = _load_persisted_config()
        return _ACTIVE_CONFIG.model_copy(deep=True)


def update_policy_parameters(
    clause_id: str,
    parameters: dict[str, Any] | None = None,
    effective_date: str | None = None,
    persist_file: bool = True,
    db: Any | None = None,
    updated_by: str | None = None,
    change_note: str | None = None,
) -> PolicyConfigState:
    """Validate and apply structured parameter updates for a given clause_id."""
    global _ACTIVE_CONFIG
    cid = clause_id.strip().upper()

    with _LOCK:
        current = get_active_policy_config(db=db)
        params_dict = current.parameters.model_dump()

        if parameters:
            allowed_keys = set(CLAUSE_PARAM_MAP.get(cid, ()))
            if not allowed_keys:
                raise ValueError(f"Clause '{cid}' has no configurable numeric parameters.")
            for key, val in parameters.items():
                if key not in allowed_keys:
                    raise ValueError(
                        f"Parameter '{key}' is not linked to clause '{cid}'. Allowed keys: {sorted(allowed_keys)}"
                    )
                params_dict[key] = val

        validated_params = PolicyParameters.model_validate(params_dict)
        clause_dates = dict(current.clause_effective_dates)
        if effective_date:
            clause_dates[cid] = effective_date

        new_version = _bump_patch_version(current.policy_version)
        eff_date = effective_date or current.effective_date
        updated = PolicyConfigState(
            policy_version=new_version,
            effective_date=eff_date,
            parameters=validated_params,
            clause_effective_dates=clause_dates,
        )
        _ACTIVE_CONFIG = updated
        if persist_file:
            _persist_config(updated)

        if db is not None:
            from app.models import PolicyVersion

            while db.query(PolicyVersion).filter(PolicyVersion.version_tag == new_version).first() is not None:
                new_version = _bump_patch_version(new_version)
            updated.policy_version = new_version
            _ACTIVE_CONFIG = updated

            db.query(PolicyVersion).filter(PolicyVersion.is_active.is_(True)).update({"is_active": False})
            db.add(
                PolicyVersion(
                    version_tag=new_version,
                    effective_date=eff_date,
                    parameters_json=validated_params.model_dump(mode="json"),
                    change_note=change_note or f"Updated {cid} parameters",
                    updated_by=updated_by,
                    is_active=True,
                )
            )
            db.commit()

        return updated.model_copy(deep=True)


def reset_policy_config(
    persist_file: bool = False,
    db: Any | None = None,
    updated_by: str | None = None,
) -> PolicyConfigState:
    """Reset active policy configuration to authoritative manual defaults."""
    global _ACTIVE_CONFIG
    with _LOCK:
        default_state = PolicyConfigState()
        if db is not None:
            from app.models import PolicyVersion

            current = get_active_policy_config(db=db)
            new_version = _bump_patch_version(current.policy_version)
            while db.query(PolicyVersion).filter(PolicyVersion.version_tag == new_version).first() is not None:
                new_version = _bump_patch_version(new_version)
            default_state.policy_version = new_version
            db.query(PolicyVersion).filter(PolicyVersion.is_active.is_(True)).update({"is_active": False})
            db.add(
                PolicyVersion(
                    version_tag=new_version,
                    effective_date=default_state.effective_date,
                    parameters_json=default_state.parameters.model_dump(mode="json"),
                    change_note="Reset to authoritative manual defaults",
                    updated_by=updated_by,
                    is_active=True,
                )
            )
            db.commit()
        _ACTIVE_CONFIG = default_state
        if persist_file and POLICY_STATE_FILE.exists():
            POLICY_STATE_FILE.unlink()
        return _ACTIVE_CONFIG.model_copy(deep=True)
