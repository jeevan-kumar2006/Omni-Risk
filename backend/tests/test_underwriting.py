"""Phase 3 tests: Deterministic underwriting engine, boundary values, 5-state rules & dynamic policy updates."""

from __future__ import annotations

import os
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.services.underwriting import (
    evaluate_underwriting_profile,
    reset_policy_config,
    update_policy_parameters,
)
from app.services.underwriting.calculations import determine_irdai_product


@pytest.fixture(autouse=True)
def _reset_policy():
    reset_policy_config(persist_file=False)
    yield
    reset_policy_config(persist_file=False)


def _clean_profile(**overrides) -> tuple[dict[int, dict], dict[int, str]]:
    future = (date.today() + timedelta(days=365)).isoformat()
    s1 = {
        "gstin": "29AABCD1234E1Z5",
        "legal_entity_name": "Clean Tech Office Pvt Ltd",
        "pincode": "560066",
        "occupancy_type": "IT Park Office",
        "reinstatement_value_inr": 45_000_000,
        "sum_insured_inr": 42_000_000,
        "valuation_status": "VERIFIED",
        "source_document": "01.pdf",
    }
    s2 = {
        "building_age_years": 6,
        "roof_construction": "RCC",
        "floor_area_sqft": 22_000,
        "bis_seismic_zone": "Zone II",
        "stfi_flood_proximity": "Low (>5km)",
        "structural_docs": "VERIFIED",
        "source_document": "02.pdf",
    }
    s3 = {
        "fire_noc_number": "KSFES/2025/001",
        "fire_noc_expiry_date": future,
        "nbc_group": "Group E",
        "sprinkler_installed": True,
        "hydrant_status": "Operational Pressurized Ring",
        "cea_electrical_audit_valid": True,
        "fire_noc_status": "VALID",
        "source_document": "03.pdf",
    }
    s4 = {
        "prior_claims_count_3yr": 0,
        "total_loss_inr": 0,
        "peril_categories": [],
        "claims_history": "VERIFIED",
        "source_document": "04.pdf",
    }
    s1.update(overrides.get("s1", {}))
    s2.update(overrides.get("s2", {}))
    s3.update(overrides.get("s3", {}))
    s4.update(overrides.get("s4", {}))
    statuses = overrides.get("statuses", {1: "UPLOADED", 2: "UPLOADED", 3: "UPLOADED", 4: "UPLOADED"})
    return {1: s1, 2: s2, 3: s3, 4: s4}, statuses


def test_five_canonical_demo_scenarios_deterministic():
    past_60 = (date.today() - timedelta(days=60)).isoformat()

    # 1. Bengaluru IT Park -> BSUS / Low
    p1, st1 = _clean_profile()
    r1 = evaluate_underwriting_profile(p1, st1)
    assert r1.recommended_irdai_product == "BSUS"
    assert r1.overall_risk_tier == "Low"
    assert r1.applicable_deductible_inr == 5_000
    assert r1.guideline_breaches == []

    # 2. Mysuru Rice Mill -> BLUS / Moderate
    p2, st2 = _clean_profile(
        s1={"occupancy_type": "Rice Mill & Agro Processing", "reinstatement_value_inr": 160_000_000, "sum_insured_inr": 140_000_000},
        s2={"building_age_years": 18, "roof_construction": "Metal Sheet", "floor_area_sqft": 18_500, "stfi_flood_proximity": "Moderate (Near stormwater channel)"},
        s3={"nbc_group": "Group G-2", "sprinkler_installed": False},
        s4={"prior_claims_count_3yr": 1, "total_loss_inr": 850_000, "peril_categories": ["Fire - Electrical Short-Circuit"]},
    )
    r2 = evaluate_underwriting_profile(p2, st2)
    assert r2.recommended_irdai_product == "BLUS"
    assert r2.overall_risk_tier == "Moderate"
    assert r2.applicable_deductible_inr >= 25_000

    # 3. Peenya Garment Unit -> BLUS / High
    p3, st3 = _clean_profile(
        s1={"occupancy_type": "Garment Manufacturing Unit", "reinstatement_value_inr": 150_000_000, "sum_insured_inr": 120_000_000},
        s2={"building_age_years": 28, "roof_construction": "Asbestos", "floor_area_sqft": 15_000, "stfi_flood_proximity": "Moderate (Adjacent to stormwater drain)"},
        s3={"nbc_group": "Group G-2", "fire_noc_expiry_date": past_60, "fire_noc_status": "EXPIRED", "sprinkler_installed": False, "cea_electrical_audit_valid": False},
        s4={"prior_claims_count_3yr": 2, "total_loss_inr": 4_500_000, "peril_categories": ["Fire - Electrical Short-Circuit", "STFI - Stormwater Drain Inundation"]},
    )
    r3 = evaluate_underwriting_profile(p3, st3)
    assert r3.recommended_irdai_product == "BLUS"
    assert r3.overall_risk_tier == "High"
    breach_ids_3 = {b.clause_id for b in r3.guideline_breaches}
    assert {"CL-1.2", "CL-3.1", "CL-3.2", "CL-3.3", "CL-4.2", "CL-6.1"} <= breach_ids_3

    # 4. Ankleshwar Chemical Godown -> SFSP / Decline
    p4, st4 = _clean_profile(
        s1={"gstin": "24AABCN3456M1Z1", "occupancy_type": "Hazardous Chemical Godown", "reinstatement_value_inr": 720_000_000, "sum_insured_inr": 650_000_000},
        s2={"building_age_years": 38, "roof_construction": "Asbestos", "floor_area_sqft": 40_000, "bis_seismic_zone": "Zone III", "stfi_flood_proximity": "High (Narmada floodplain <300m)"},
        s3={"nbc_group": "Group J", "fire_noc_expiry_date": past_60, "fire_noc_status": "EXPIRED", "sprinkler_installed": False, "cea_electrical_audit_valid": False},
        s4={"prior_claims_count_3yr": 3, "total_loss_inr": 18_000_000, "peril_categories": ["Fire - Solvent Vapor", "STFI - Flood", "RSMD - Strike"]},
    )
    r4 = evaluate_underwriting_profile(p4, st4)
    assert r4.recommended_irdai_product == "SFSP"
    assert r4.overall_risk_tier == "Decline"
    breach_ids_4 = {b.clause_id for b in r4.guideline_breaches}
    assert {"CL-2.2", "CL-4.2", "CL-5.1", "CL-6.1"} <= breach_ids_4

    # 5. Malnad Spice Cold Storage (Skipped Steps 3 & 4) -> BLUS / High
    p5, st5 = _clean_profile(
        s1={"occupancy_type": "Cold Storage & Spice Godown", "reinstatement_value_inr": 90_000_000, "sum_insured_inr": 85_000_000},
        s2={"building_age_years": 12, "roof_construction": "RCC", "floor_area_sqft": 14_000, "bis_seismic_zone": "Zone III", "stfi_flood_proximity": "Moderate (Near Tunga canal)"},
        s3={"fire_noc_number": None, "fire_noc_expiry_date": None, "fire_noc_status": "MISSING", "sprinkler_installed": None, "cea_electrical_audit_valid": None},
        s4={"prior_claims_count_3yr": None, "total_loss_inr": None, "claims_history": "UNVERIFIED"},
        statuses={1: "UPLOADED", 2: "UPLOADED", 3: "SKIPPED", 4: "SKIPPED"},
    )
    r5 = evaluate_underwriting_profile(p5, st5)
    assert r5.recommended_irdai_product == "BLUS"
    assert r5.overall_risk_tier == "High"
    assert r5.applicable_deductible_inr >= 10_000
    assert len(r5.skipped_documents) == 2


def test_boundary_values_and_five_states():
    # Product boundaries
    assert determine_irdai_product(50_000_000) == "BSUS"
    assert determine_irdai_product(50_000_001) == "BLUS"
    assert determine_irdai_product(500_000_000) == "BLUS"
    assert determine_irdai_product(500_000_001) == "SFSP"
    assert determine_irdai_product(1_000_000_000) == "IAR"

    # Underinsurance boundary: 15.0% PASS vs 15.01% BREACH
    p_ok, st = _clean_profile(s1={"reinstatement_value_inr": 100_000_000, "sum_insured_inr": 85_000_000})
    r_ok = evaluate_underwriting_profile(p_ok, st)
    assert not any(b.clause_id == "CL-1.2" for b in r_ok.guideline_breaches)

    p_bad, _ = _clean_profile(s1={"reinstatement_value_inr": 100_000_000, "sum_insured_inr": 84_990_000})
    r_bad = evaluate_underwriting_profile(p_bad, st)
    assert any(b.clause_id == "CL-1.2" for b in r_bad.guideline_breaches)

    # Roof age boundary: 25 PASS vs 26 High vs 35 High vs 36 Decline
    for age, expected_tier in ((25, "Low"), (26, "High"), (35, "High"), (36, "Decline")):
        p_age, _ = _clean_profile(s2={"roof_construction": "Asbestos", "building_age_years": age})
        r_age = evaluate_underwriting_profile(p_age, st)
        assert r_age.overall_risk_tier == expected_tier

    # Unknown sprinkler never silently marked PASS
    p_unk, _ = _clean_profile(s3={"sprinkler_installed": None})
    r_unk = evaluate_underwriting_profile(p_unk, st)
    cl32 = next(ev for ev in r_unk.rule_evaluations if ev.clause_id == "CL-3.2")
    assert cl32.status == "UNKNOWN"
    assert r_unk.overall_risk_tier == "Moderate"


def test_zero_code_dynamic_policy_update_sensitivity():
    p_mys, st = _clean_profile(
        s1={"occupancy_type": "Rice Mill & Agro Processing", "reinstatement_value_inr": 160_000_000, "sum_insured_inr": 140_000_000},
        s2={"building_age_years": 18, "roof_construction": "Metal Sheet", "floor_area_sqft": 18_500, "stfi_flood_proximity": "Moderate"},
        s3={"nbc_group": "Group G-2", "sprinkler_installed": False},
        s4={"prior_claims_count_3yr": 1, "total_loss_inr": 850_000, "peril_categories": ["Fire - Electrical Short-Circuit"]},
    )

    before = evaluate_underwriting_profile(p_mys, st)
    assert not any(b.clause_id == "CL-4.2" for b in before.guideline_breaches)
    assert before.overall_risk_tier == "Moderate"

    # Admin tightens CL-4.2 non_rcc_max_age_years from 25 -> 15 without any Python code edit
    updated_cfg = update_policy_parameters("CL-4.2", {"non_rcc_max_age_years": 15}, effective_date="2026-01-01", persist_file=False)
    after = evaluate_underwriting_profile(p_mys, st, config=updated_cfg)
    assert after.policy_version != before.policy_version
    assert any(b.clause_id == "CL-4.2" for b in after.guideline_breaches)
    assert after.overall_risk_tier == "High"

    # Reject invalid parameter key or out-of-range threshold
    with pytest.raises(ValueError):
        update_policy_parameters("CL-4.2", {"unknown_param": 10}, persist_file=False)
    with pytest.raises(ValueError):
        update_policy_parameters("CL-4.2", {"non_rcc_max_age_years": 99}, persist_file=False)
