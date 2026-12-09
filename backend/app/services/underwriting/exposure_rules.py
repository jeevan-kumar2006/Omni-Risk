"""Deterministic IRDAI product, underinsurance, GSTIN/PIN, STFI, seismic & Step 1 skip rules (CL-1.1..1.3, 5.1..5.2, 7.1)."""

from __future__ import annotations

import re
from typing import Any

from app.schemas.risk_brief import RuleEvaluation
from app.schemas.steps import GSTIN_PATTERN, PINCODE_PATTERN, VALID_INDIAN_GST_STATE_CODES
from app.services.underwriting.calculations import (
    classify_nbc_group,
    classify_stfi_proximity,
    compute_underinsurance_pct,
    determine_irdai_product,
    parse_seismic_zone,
)
from app.services.underwriting.rule_registry import PolicyConfigState


def evaluate_exposure_rules(
    step1: dict[str, Any],
    step2: dict[str, Any],
    step3: dict[str, Any],
    step1_status: str,
    config: PolicyConfigState,
) -> tuple[str, list[RuleEvaluation]]:
    params = config.parameters
    p_ver = config.policy_version
    s1_doc = step1.get("source_document") or "Skipped / Manual Entry"
    s2_doc = step2.get("source_document") or "Skipped / Manual Entry"

    eff_11 = config.clause_effective_dates.get("CL-1.1", config.effective_date)
    eff_12 = config.clause_effective_dates.get("CL-1.2", config.effective_date)
    eff_13 = config.clause_effective_dates.get("CL-1.3", config.effective_date)
    eff_51 = config.clause_effective_dates.get("CL-5.1", config.effective_date)
    eff_52 = config.clause_effective_dates.get("CL-5.2", config.effective_date)
    eff_71 = config.clause_effective_dates.get("CL-7.1", config.effective_date)

    results: list[RuleEvaluation] = []

    rv = float(step1.get("reinstatement_value_inr") or step1.get("sum_insured_inr") or 0.0)
    si = float(step1.get("sum_insured_inr") or 0.0)

    # CL-1.1: IRDAI Product Mapping & Base Deductible
    product = determine_irdai_product(rv if rv > 0 else 1.0, params)
    base_deductible = {
        "BSUS": params.bsus_deductible_inr,
        "BLUS": params.blus_deductible_inr,
        "SFSP": params.sfsp_deductible_inr,
        "IAR": params.iar_deductible_inr,
    }[product]

    if rv <= 0 or si <= 0:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.1",
                clause_id="CL-1.1",
                category="IRDAI Product & Valuation",
                description="IRDAI Product Eligibility & Base Deductible",
                status="INSUFFICIENT_EVIDENCE",
                severity="Critical",
                threshold_source="CL-1.1",
                policy_version=p_ver,
                effective_date=eff_11,
                applicant_value=f"RV={rv}, SI={si}",
                policy_limit="Positive Reinstatement Value and Sum Insured required",
                source_document=s1_doc,
                explanation="Missing valid reinstatement value or sum insured.",
                recommended_tier_floor="High",
                deductible_floor_inr=base_deductible,
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.1",
                clause_id="CL-1.1",
                category="IRDAI Product & Valuation",
                description="IRDAI Product Eligibility & Base Deductible",
                status="PASS",
                severity="Info",
                threshold_source="CL-1.1",
                policy_version=p_ver,
                effective_date=eff_11,
                applicant_value=f"RV=Rs {int(rv):,} -> {product}",
                policy_limit=f"BSUS <= Rs {int(params.bsus_max_inr):,}; BLUS <= Rs {int(params.blus_max_inr):,}; SFSP < Rs {int(params.iar_min_inr):,}; IAR >= Rs {int(params.iar_min_inr):,}",
                source_document=s1_doc,
                explanation=f"Mapped to IRDAI product {product} with base deductible Rs {base_deductible:,}.",
                deductible_floor_inr=base_deductible,
            )
        )

    # CL-7.1: Skipped Step 1 CE Valuation
    if step1.get("valuation_status") == "UNVERIFIED":
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-7.1",
                clause_id="CL-7.1",
                category="Missing & Skipped Documents",
                description="Chartered Engineer (CE) Valuation Certificate Verification",
                status="BREACH" if step1_status == "SKIPPED" else "UNKNOWN",
                severity="Major",
                threshold_source="CL-7.1",
                policy_version=p_ver,
                effective_date=eff_71,
                applicant_value="valuation_status=UNVERIFIED (Manual/JSON Entry)",
                policy_limit="Verified Chartered Engineer Reinstatement Valuation Certificate required",
                source_document=s1_doc,
                explanation="Reinstatement valuation has not been verified by a Chartered Engineer PDF.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["Subject to Pro-Rata Condition of Average until verified CE Valuation is recorded."],
                binding_conditions=["Commission Chartered Engineer (CE) Reinstatement Value Survey within 30 days / prior to binding."],
            )
        )

    # CL-1.2: Underinsurance Tolerance (15% BSUS/BLUS, 10% SFSP/IAR)
    underins_pct = compute_underinsurance_pct(rv, si)
    tolerance = (
        params.bsus_blus_underinsurance_tolerance_pct
        if product in {"BSUS", "BLUS"}
        else params.sfsp_iar_underinsurance_tolerance_pct
    )
    if underins_pct is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.2",
                clause_id="CL-1.2",
                category="IRDAI Product & Valuation",
                description="IRDAI Underinsurance Tolerance Check",
                status="INSUFFICIENT_EVIDENCE",
                severity="Major",
                threshold_source="CL-1.2",
                policy_version=p_ver,
                effective_date=eff_12,
                applicant_value="Unavailable",
                policy_limit=f"Max underinsurance {tolerance:.1f}% for {product}",
                source_document=s1_doc,
                explanation="Cannot compute underinsurance ratio without Reinstatement Value and Sum Insured.",
                recommended_tier_floor="Moderate",
            )
        )
    elif underins_pct > tolerance:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.2",
                clause_id="CL-1.2",
                category="IRDAI Product & Valuation",
                description="IRDAI Underinsurance Tolerance Check",
                status="BREACH",
                severity="Major",
                threshold_source="CL-1.2",
                policy_version=p_ver,
                effective_date=eff_12,
                applicant_value=f"{underins_pct:.2f}% underinsured (SI Rs {int(si):,} vs RV Rs {int(rv):,})",
                policy_limit=f"Max {tolerance:.1f}% underinsurance tolerance under {product}",
                source_document=s1_doc,
                explanation=f"Declared Sum Insured is {underins_pct:.2f}% below Reinstatement Value, exceeding the {tolerance:.1f}% limit.",
                recommended_tier_floor="High",
                mandatory_endorsements=["Agreed Value / Reinstatement Value Clause strictly after Sum Insured revision."],
                binding_conditions=[
                    "Commission Chartered Engineer (CE) Reinstatement Value Survey and revise Sum Insured to >= 90%-100% of reinstatement cost."
                ],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.2",
                clause_id="CL-1.2",
                category="IRDAI Product & Valuation",
                description="IRDAI Underinsurance Tolerance Check",
                status="PASS",
                severity="Info",
                threshold_source="CL-1.2",
                policy_version=p_ver,
                effective_date=eff_12,
                applicant_value=f"{underins_pct:.2f}% underinsured",
                policy_limit=f"<= {tolerance:.1f}% for {product}",
                source_document=s1_doc,
                explanation=f"Underinsurance ({underins_pct:.2f}%) is within the {tolerance:.1f}% tolerance.",
            )
        )

    # CL-1.3: GSTIN & PIN Code Statutory Verification
    gstin = str(step1.get("gstin") or "").strip().upper()
    pincode = str(step1.get("pincode") or "").strip()
    gstin_ok = bool(re.match(GSTIN_PATTERN, gstin)) and gstin[:2] in VALID_INDIAN_GST_STATE_CODES
    pin_ok = bool(re.match(PINCODE_PATTERN, pincode))
    if gstin_ok and pin_ok:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.3",
                clause_id="CL-1.3",
                category="IRDAI Product & Valuation",
                description="Statutory GSTIN & Indian PIN Code Verification",
                status="PASS",
                severity="Info",
                threshold_source="CL-1.3",
                policy_version=p_ver,
                effective_date=eff_13,
                applicant_value=f"GSTIN={gstin}, PIN={pincode}",
                policy_limit="Valid 15-char Indian GSTIN & 6-digit PIN Code",
                source_document=s1_doc,
                explanation="GSTIN format, state code, and Indian PIN Code are valid.",
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-1.3",
                clause_id="CL-1.3",
                category="IRDAI Product & Valuation",
                description="Statutory GSTIN & Indian PIN Code Verification",
                status="BREACH",
                severity="Major",
                threshold_source="CL-1.3",
                policy_version=p_ver,
                effective_date=eff_13,
                applicant_value=f"GSTIN={gstin or 'MISSING'}, PIN={pincode or 'MISSING'}",
                policy_limit="Valid 15-char Indian GSTIN & 6-digit PIN Code",
                source_document=s1_doc,
                explanation="Missing or invalid GSTIN / Indian PIN Code blocks standard policy binding.",
                recommended_tier_floor="Moderate",
                binding_conditions=["Submit Form GST REG-06 and municipal trade/factory license matching insured risk PIN Code."],
            )
        )

    # CL-5.1: STFI Proximity & Floodplain Rules
    stfi_raw = step2.get("stfi_flood_proximity")
    stfi_level = classify_stfi_proximity(stfi_raw)
    nbc_norm = classify_nbc_group(step3.get("nbc_group"), step1.get("occupancy_type"))
    sprinkler = step3.get("sprinkler_installed")
    # CL-5.1 "active protection" = automatic sprinklers OR an operational pressurized hydrant system.
    hydrant_low = str(step3.get("hydrant_status") or "").lower()
    hydrant_operational = ("operational" in hydrant_low or "functional" in hydrant_low) and not any(
        w in hydrant_low for w in ("non", "partial", "not ")
    )
    no_active_protection = sprinkler is False and not hydrant_operational

    if stfi_level == "UNKNOWN":        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.1",
                clause_id="CL-5.1",
                category="STFI & Seismic Perils",
                description="STFI Flood Proximity Assessment",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-5.1",
                policy_version=p_ver,
                effective_date=eff_51,
                applicant_value=str(stfi_raw or "UNVERIFIED"),
                policy_limit="Low / Moderate / High STFI flood proximity classification required",
                source_document=s2_doc,
                explanation="STFI flood proximity is unverified.",
                recommended_tier_floor="Moderate",
            )
        )
    elif stfi_level == "HIGH":
        if nbc_norm in {"Group G-3", "Group J"} or no_active_protection:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-5.1",
                    clause_id="CL-5.1",
                    category="STFI & Seismic Perils",
                    description="High STFI Floodplain Decline / Escalation",
                    status="BREACH",
                    severity="Critical",
                    threshold_source="CL-5.1",
                    policy_version=p_ver,
                    effective_date=eff_51,
                    applicant_value=f"{stfi_raw} ({nbc_norm}, sprinkler={sprinkler})",
                    policy_limit="High STFI floodplain (<500m) + Hazardous Group G-3/J or missing active protection -> Decline",
                    source_document=s2_doc,
                    explanation="Property is in a High STFI floodplain paired with hazardous occupancy or missing fixed protection.",
                    recommended_tier_floor="Decline",
                    deductible_floor_inr=params.high_stfi_deductible_inr,
                    mandatory_endorsements=[f"STFI +25% Loading & 10% / min ₹{params.high_stfi_deductible_inr:,} AOG/STFI Excess."],
                )
            )
        else:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-5.1",
                    clause_id="CL-5.1",
                    category="STFI & Seismic Perils",
                    description="High STFI Floodplain Loading & Excess",
                    status="BREACH",
                    severity="Major",
                    threshold_source="CL-5.1",
                    policy_version=p_ver,
                    effective_date=eff_51,
                    applicant_value=str(stfi_raw),
                    policy_limit="High STFI floodplain requires +25% loading & elevated AOG excess",
                    source_document=s2_doc,
                    explanation="High STFI floodplain exposure triggers High Risk conditional review.",
                    recommended_tier_floor="High",
                    deductible_floor_inr=params.high_stfi_deductible_inr,
                    mandatory_endorsements=[
                        "STFI Add-On Loading (+25%) & Stock Stillage / Elevated Plinth Warranty (>= 1.5 ft).",
                        f"Elevated AOG/STFI Excess: 10% / minimum ₹{params.high_stfi_deductible_inr:,}.",
                    ],
                )
            )
    elif stfi_level == "MODERATE":
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.1",
                clause_id="CL-5.1",
                category="STFI & Seismic Perils",
                description="Moderate STFI Proximity Loading & Stillage Warranty",
                status="PASS",
                severity="Warning",
                threshold_source="CL-5.1",
                policy_version=p_ver,
                effective_date=eff_51,
                applicant_value=str(stfi_raw),
                policy_limit=f"Moderate STFI requires +15% STFI loading, Stillage Warranty & min Rs {params.moderate_stfi_deductible_inr:,} STFI excess",
                source_document=s2_doc,
                explanation="Moderate STFI proximity (near stormwater drain/canal) triggers mandatory STFI loading and stillage warranty.",
                recommended_tier_floor="Moderate",
                deductible_floor_inr=params.moderate_stfi_deductible_inr,
                mandatory_endorsements=[
                    "STFI Add-On Loading (+15%) & Stock Stillage / Elevated Plinth Warranty (>= 1.5 ft above ground).",
                    f"Elevated STFI Excess: 5% / minimum ₹{params.moderate_stfi_deductible_inr:,}.",
                ],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.1",
                clause_id="CL-5.1",
                category="STFI & Seismic Perils",
                description="STFI Flood Proximity Assessment",
                status="PASS",
                severity="Info",
                threshold_source="CL-5.1",
                policy_version=p_ver,
                effective_date=eff_51,
                applicant_value=str(stfi_raw),
                policy_limit="Low STFI proximity eligible for base tariff",
                source_document=s2_doc,
                explanation="Low STFI flood proximity.",
            )
        )

    # CL-5.2: BIS IS 1893 Seismic Zone Compliance
    zone_raw = step2.get("bis_seismic_zone")
    zone_num = parse_seismic_zone(zone_raw)
    age = step2.get("building_age_years")
    if zone_num is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.2",
                clause_id="CL-5.2",
                category="STFI & Seismic Perils",
                description="BIS IS 1893 Seismic Zone Compliance",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-5.2",
                policy_version=p_ver,
                effective_date=eff_52,
                applicant_value=str(zone_raw or "UNVERIFIED"),
                policy_limit="BIS IS 1893 Seismic Zone (II-V) declaration required",
                source_document=s2_doc,
                explanation="BIS seismic zone is unverified.",
            )
        )
    elif zone_num >= 4:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.2",
                clause_id="CL-5.2",
                category="STFI & Seismic Perils",
                description="BIS IS 1893 High Seismic Zone (IV / V) Compliance",
                status="BREACH",
                severity="Major",
                threshold_source="CL-5.2",
                policy_version=p_ver,
                effective_date=eff_52,
                applicant_value=str(zone_raw),
                policy_limit=f"Zone IV/V requires EQ Loading, IS 1893 ductile detailing & min Rs {params.seismic_high_deductible_inr:,} EQ deductible",
                source_document=s2_doc,
                explanation=f"High seismic risk ({zone_raw}) mandates Earthquake loading and IS 1893 ductile detailing verification.",
                recommended_tier_floor="High" if zone_num >= 5 else "Moderate",
                deductible_floor_inr=params.seismic_high_deductible_inr,
                mandatory_endorsements=["Earthquake (Fire & Shock) Add-On Loading aligned to BIS IS 1893."],
                binding_conditions=["Submit Chartered Engineer confirmation of BIS IS 1893 ductile detailing compliance."],
            )
        )
    elif zone_num == 3 and age is not None and int(age) > params.seismic_structural_check_age_years:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.2",
                clause_id="CL-5.2",
                category="STFI & Seismic Perils",
                description="BIS IS 1893 Zone III Aging Building Verification",
                status="PASS",
                severity="Warning",
                threshold_source="CL-5.2",
                policy_version=p_ver,
                effective_date=eff_52,
                applicant_value=f"{zone_raw}, age={age} yrs",
                policy_limit=f"Zone III buildings > {params.seismic_structural_check_age_years} yrs require structural stability verification",
                source_document=s2_doc,
                explanation="Moderate seismic Zone III with building age > 20 years.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["Earthquake (Fire & Shock) Tariff Endorsement (BIS Zone III)."],
                binding_conditions=["Verify structural seismic stability for Zone III building > 20 years."],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-5.2",
                clause_id="CL-5.2",
                category="STFI & Seismic Perils",
                description="BIS IS 1893 Seismic Zone Compliance",
                status="PASS",
                severity="Info",
                threshold_source="CL-5.2",
                policy_version=p_ver,
                effective_date=eff_52,
                applicant_value=str(zone_raw),
                policy_limit="Zone II/III standard Earthquake tariff",
                source_document=s2_doc,
                explanation=f"Declared seismic {zone_raw} complies with standard Earthquake tariff.",
                mandatory_endorsements=[f"Earthquake (Fire & Shock) Tariff Endorsement ({zone_raw})."],
            )
        )

    return product, results
