"""Deterministic building construction, roof age, and structural documentation rules (CL-4.1, CL-4.2, CL-7.2)."""

from __future__ import annotations

from typing import Any

from app.schemas.risk_brief import RuleEvaluation
from app.services.underwriting.calculations import classify_stfi_proximity
from app.services.underwriting.rule_registry import PolicyConfigState


def evaluate_building_rules(
    step2: dict[str, Any],
    step2_status: str,
    config: PolicyConfigState,
    nbc_group: str | None = None,
) -> list[RuleEvaluation]:
    params = config.parameters
    p_ver = config.policy_version
    source_doc = step2.get("source_document") or "Skipped / Manual Entry"
    eff_41 = config.clause_effective_dates.get("CL-4.1", config.effective_date)
    eff_42 = config.clause_effective_dates.get("CL-4.2", config.effective_date)
    eff_72 = config.clause_effective_dates.get("CL-7.2", config.effective_date)

    results: list[RuleEvaluation] = []

    structural_docs = step2.get("structural_docs")
    if step2_status in {"SKIPPED", "PENDING"} or structural_docs == "SKIPPED":
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-7.2",
                clause_id="CL-7.2",
                category="Missing & Skipped Documents",
                description="Structural & Occupancy Certificate Document Verification",
                status="BREACH" if step2_status == "SKIPPED" or structural_docs == "SKIPPED" else "INSUFFICIENT_EVIDENCE",
                severity="Major",
                threshold_source="CL-7.2 (Mandatory Municipal OC & Structural Audit when skipped)",
                policy_version=p_ver,
                effective_date=eff_72,
                applicant_value=f"step_status={step2_status}, structural_docs={structural_docs}",
                policy_limit="Verified Occupancy Certificate & Structural Inspection required",
                source_document=source_doc,
                explanation="Structural & OC documents were not uploaded; roof stability and flood exposure cannot be confirmed.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["STFI & Unverified Construction Warranty pending physical structural inspection."],
                binding_conditions=[
                    "Submit Municipal Occupancy Certificate (OC) and Independent Structural Stability & Roof Audit Certificate."
                ],
            )
        )

    roof = step2.get("roof_construction")
    age = step2.get("building_age_years")
    stfi_level = classify_stfi_proximity(step2.get("stfi_flood_proximity"))

    # CL-4.1 Roof Material Grading & Loading
    if roof is None or age is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-4.1",
                clause_id="CL-4.1",
                category="Building & Structural Hazard",
                description="Roof Construction Material Grading",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-4.1",
                policy_version=p_ver,
                effective_date=eff_41,
                applicant_value=f"roof={roof}, age={age}",
                policy_limit="RCC vs Asbestos/Metal Sheet classification required",
                source_document=source_doc,
                explanation="Roof construction or building age is missing/unverified.",
                recommended_tier_floor="Moderate",
            )
        )
    elif roof in {"Asbestos", "Metal Sheet"} and params.non_rcc_loading_min_age_years <= int(age) <= params.non_rcc_max_age_years and stfi_level in {"MODERATE", "HIGH"}:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-4.1",
                clause_id="CL-4.1",
                category="Building & Structural Hazard",
                description="Non-RCC Roof STFI Windstorm Loading",
                status="PASS",
                severity="Warning",
                threshold_source="CL-4.1 (+10% STFI loading for non-RCC roofs aged 15-25 yrs in Moderate/High STFI zones)",
                policy_version=p_ver,
                effective_date=eff_41,
                applicant_value=f"{roof}, {age} years, STFI={stfi_level}",
                policy_limit=f"Non-RCC <= {params.non_rcc_max_age_years} yrs (loading >= {params.non_rcc_loading_min_age_years} yrs)",
                source_document=source_doc,
                explanation="Non-RCC roof within acceptable age limit but attracts +10% STFI non-RCC roof loading.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["STFI Non-RCC Roof Loading (+10%) for Metal Sheet / Asbestos roofing aged 15-25 years."],
            )
        )
    elif (
        roof in {"Asbestos", "Metal Sheet"}
        and params.non_rcc_loading_min_age_years <= int(age) <= params.non_rcc_max_age_years
        and nbc_group in {"Group G-1", "Group G-2", "Group G-3", "Group H", "Group J"}
    ):
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-4.1",
                clause_id="CL-4.1",
                category="Building & Structural Hazard",
                description="Industrial Non-RCC Roof Ageing Monitoring (Moderate Floor)",
                status="PASS",
                severity="Warning",
                threshold_source="CL-4.1 (industrial non-RCC roofs aged 15-25 yrs carry a Moderate tier floor with roof-age monitoring)",
                policy_version=p_ver,
                effective_date=eff_41,
                applicant_value=f"{roof}, {age} years, {nbc_group}",
                policy_limit=f"Non-RCC <= {params.non_rcc_max_age_years} yrs (monitoring >= {params.non_rcc_loading_min_age_years} yrs)",
                source_document=source_doc,
                explanation="Industrial non-RCC roof is within the age limit but in the ageing band requiring monitoring; minimum Moderate tier.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["Roof-Age Monitoring Warranty (annual roof & fastener inspection) for industrial non-RCC roofing aged 15-25 years."],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-4.1",
                clause_id="CL-4.1",
                category="Building & Structural Hazard",
                description="Roof Construction Material Grading",
                status="PASS",
                severity="Info",
                threshold_source="CL-4.1",
                policy_version=p_ver,
                effective_date=eff_41,
                applicant_value=f"{roof}, {age} years",
                policy_limit="Class A RCC or compliant Non-RCC construction",
                source_document=source_doc,
                explanation="Roof construction meets material grading criteria.",
            )
        )

    # CL-4.2 Roof Age Limit
    if roof is None or age is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-4.2",
                clause_id="CL-4.2",
                category="Building & Structural Hazard",
                description="Roof Age Limit for Industrial & Commercial Occupancies",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-4.2",
                policy_version=p_ver,
                effective_date=eff_42,
                applicant_value=f"roof={roof}, age={age}",
                policy_limit=f"Non-RCC <= {params.non_rcc_max_age_years} yrs (Decline > {params.non_rcc_decline_age_years} yrs); RCC <= {params.rcc_max_age_years} yrs",
                source_document=source_doc,
                explanation="Roof age or material unavailable; cannot verify CL-4.2 age ceiling.",
                recommended_tier_floor="Moderate",
            )
        )
    else:
        age_int = int(age)
        if roof in {"Asbestos", "Metal Sheet"}:
            if age_int > params.non_rcc_decline_age_years:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-4.2",
                        clause_id="CL-4.2",
                        category="Building & Structural Hazard",
                        description="Non-RCC Roof Maximum Age Decline Limit",
                        status="BREACH",
                        severity="Critical",
                        threshold_source="CL-4.2",
                        policy_version=p_ver,
                        effective_date=eff_42,
                        applicant_value=f"{age_int} years ({roof})",
                        policy_limit=f"Decline if {roof} roof > {params.non_rcc_decline_age_years} years without replacement",
                        source_document=source_doc,
                        explanation=f"{roof} roof age of {age_int} years exceeds the {params.non_rcc_decline_age_years}-year automatic decline threshold.",
                        recommended_tier_floor="Decline",
                        binding_conditions=["Complete roof replacement & Chartered Engineer Structural Certification required before any reconsideration."],
                    )
                )
            elif age_int > params.non_rcc_max_age_years:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-4.2",
                        clause_id="CL-4.2",
                        category="Building & Structural Hazard",
                        description="Non-RCC Roof Age Conditional Limit",
                        status="BREACH",
                        severity="Major",
                        threshold_source="CL-4.2",
                        policy_version=p_ver,
                        effective_date=eff_42,
                        applicant_value=f"{age_int} years ({roof})",
                        policy_limit=f"Max {roof} roof age {params.non_rcc_max_age_years} years (Decline > {params.non_rcc_decline_age_years} years)",
                        source_document=source_doc,
                        explanation=f"{roof} roof age of {age_int} years exceeds the {params.non_rcc_max_age_years}-year standard limit; structural audit mandatory.",
                        recommended_tier_floor="High",
                        mandatory_endorsements=["Waterproofing & Roof-Fastener Monsoon Reinforcement Warranty."],
                        binding_conditions=[
                            "Submit independent Structural Stability & Roof Audit Certificate from a licensed Chartered Engineer prior to policy activation."
                        ],
                    )
                )
            else:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-4.2",
                        clause_id="CL-4.2",
                        category="Building & Structural Hazard",
                        description="Non-RCC Roof Age Limit",
                        status="PASS",
                        severity="Info",
                        threshold_source="CL-4.2",
                        policy_version=p_ver,
                        effective_date=eff_42,
                        applicant_value=f"{age_int} years ({roof})",
                        policy_limit=f"<= {params.non_rcc_max_age_years} years",
                        source_document=source_doc,
                        explanation=f"{roof} roof age ({age_int} years) is within the {params.non_rcc_max_age_years}-year limit.",
                    )
                )
        else:  # RCC
            if age_int > params.rcc_max_age_years:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-4.2",
                        clause_id="CL-4.2",
                        category="Building & Structural Hazard",
                        description="RCC Roof Age Limit",
                        status="BREACH",
                        severity="Major",
                        threshold_source="CL-4.2",
                        policy_version=p_ver,
                        effective_date=eff_42,
                        applicant_value=f"{age_int} years (RCC)",
                        policy_limit=f"Max RCC roof age {params.rcc_max_age_years} years",
                        source_document=source_doc,
                        explanation=f"RCC building age of {age_int} years exceeds {params.rcc_max_age_years}-year standard threshold.",
                        recommended_tier_floor="High",
                        binding_conditions=["Submit independent Structural Stability & Roof Audit Certificate prior to policy activation."],
                    )
                )
            else:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-4.2",
                        clause_id="CL-4.2",
                        category="Building & Structural Hazard",
                        description="RCC Roof Age Limit",
                        status="PASS",
                        severity="Info",
                        threshold_source="CL-4.2",
                        policy_version=p_ver,
                        effective_date=eff_42,
                        applicant_value=f"{age_int} years (RCC)",
                        policy_limit=f"<= {params.rcc_max_age_years} years",
                        source_document=source_doc,
                        explanation=f"RCC roof age ({age_int} years) complies with <= {params.rcc_max_age_years} years.",
                    )
                )

    return results
