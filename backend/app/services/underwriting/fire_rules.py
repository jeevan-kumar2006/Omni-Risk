"""Deterministic fire NOC, sprinkler/hydrant, and CEA electrical audit rules (CL-3.1, CL-3.2, CL-3.3, CL-7.3)."""

from __future__ import annotations

from typing import Any

from app.schemas.risk_brief import RuleEvaluation
from app.services.underwriting.calculations import classify_nbc_group
from app.services.underwriting.rule_registry import PolicyConfigState


def evaluate_fire_rules(
    step1: dict[str, Any],
    step2: dict[str, Any],
    step3: dict[str, Any],
    step4: dict[str, Any],
    step3_status: str,
    config: PolicyConfigState,
) -> list[RuleEvaluation]:
    params = config.parameters
    p_ver = config.policy_version
    source_doc = step3.get("source_document") or "Skipped / Manual Entry"
    eff_31 = config.clause_effective_dates.get("CL-3.1", config.effective_date)
    eff_32 = config.clause_effective_dates.get("CL-3.2", config.effective_date)
    eff_33 = config.clause_effective_dates.get("CL-3.3", config.effective_date)
    eff_73 = config.clause_effective_dates.get("CL-7.3", config.effective_date)

    results: list[RuleEvaluation] = []
    noc_status = step3.get("fire_noc_status") or "MISSING"

    # CL-3.1 & CL-7.3: State Fire Department NOC Validity & Missing Escalation
    if step3_status in {"SKIPPED", "PENDING"} or noc_status == "MISSING":
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-7.3",
                clause_id="CL-7.3",
                category="Missing & Skipped Documents",
                description="Skipped / Missing State Fire Department NOC",
                status="BREACH" if step3_status == "SKIPPED" or noc_status == "MISSING" else "INSUFFICIENT_EVIDENCE",
                severity="Critical",
                threshold_source="CL-7.3 & CL-3.1",
                policy_version=p_ver,
                effective_date=eff_73,
                applicant_value=f"fire_noc_status={noc_status} (step_status={step3_status})",
                policy_limit="Valid, unexpired State Fire Department NOC required",
                source_document=source_doc,
                explanation="State Fire Department NOC is missing/skipped; automatic escalation to minimum High Risk.",
                recommended_tier_floor="High",
                mandatory_endorsements=["Unverified Fire Protection Loading (+15%) pending State Fire Department NOC verification."],
                binding_conditions=["Submit valid State Fire Department NOC prior to policy activation."],
            )
        )
    elif noc_status == "EXPIRED":
        exp_str = step3.get("fire_noc_expiry_date") or "Expired"
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.1",
                clause_id="CL-3.1",
                category="Fire & Life Safety",
                description="State Fire Department NOC Validity",
                status="BREACH",
                severity="Critical",
                threshold_source="CL-3.1",
                policy_version=p_ver,
                effective_date=eff_31,
                applicant_value=f"EXPIRED (Expiry: {exp_str}, NOC: {step3.get('fire_noc_number') or 'N/A'})",
                policy_limit="Active State Fire Department NOC (expiry_date >= assessment_date)",
                source_document=source_doc,
                explanation=f"State Fire NOC expired on {exp_str}; standard approval prohibited until renewed.",
                recommended_tier_floor="High",
                mandatory_endorsements=["Fire Protection Warranty: operational readiness of firefighting appliances."],
                binding_conditions=["Renew and submit valid State Fire Department NOC prior to policy activation."],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.1",
                clause_id="CL-3.1",
                category="Fire & Life Safety",
                description="State Fire Department NOC Validity",
                status="PASS",
                severity="Info",
                threshold_source="CL-3.1",
                policy_version=p_ver,
                effective_date=eff_31,
                applicant_value=f"VALID (Exp: {step3.get('fire_noc_expiry_date')})",
                policy_limit="Valid State Fire NOC",
                source_document=source_doc,
                explanation="State Fire Department NOC is valid and current.",
            )
        )

    # CL-3.2: Automatic Sprinkler & Pressurized Hydrant Ring
    nbc_norm = classify_nbc_group(step3.get("nbc_group"), step1.get("occupancy_type"))
    area = step2.get("floor_area_sqft")
    sprinkler = step3.get("sprinkler_installed")
    claims_count = step4.get("prior_claims_count_3yr")

    if sprinkler is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.2",
                clause_id="CL-3.2",
                category="Fire & Life Safety",
                description="Automatic Sprinkler & Hydrant Compliance",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-3.2",
                policy_version=p_ver,
                effective_date=eff_32,
                applicant_value=f"sprinkler_installed=UNKNOWN, nbc={nbc_norm}, area={area}",
                policy_limit=f"Sprinklers required for Group G-2/G-3/H/J > {int(params.sprinkler_area_threshold_sqft):,} sq. ft. or repeat claims",
                source_document=source_doc,
                explanation="Automatic sprinkler installation status is unknown/unverified.",
                recommended_tier_floor="Moderate",
            )
        )
    elif nbc_norm in {"Group G-2", "Group G-3", "Group H", "Group J"} and (area is None or float(area) > params.sprinkler_area_threshold_sqft):
        if sprinkler is False:
            has_multi_claims = claims_count is not None and int(claims_count) > params.high_risk_claims_count_threshold
            bad_noc = noc_status in {"EXPIRED", "MISSING"}
            if nbc_norm in {"Group G-3", "Group J"} or has_multi_claims or bad_noc:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-3.2",
                        clause_id="CL-3.2",
                        category="Fire & Life Safety",
                        description="Automatic Sprinkler Mandate (High-Hazard / Multi-Claim / Invalid NOC)",
                        status="BREACH",
                        severity="Critical",
                        threshold_source="CL-3.2",
                        policy_version=p_ver,
                        effective_date=eff_32,
                        applicant_value=f"No Sprinklers ({nbc_norm}, area={area} sq.ft., claims={claims_count}, NOC={noc_status})",
                        policy_limit=f"TAC/NBC Part 4 automatic sprinklers mandatory for {nbc_norm} > {int(params.sprinkler_area_threshold_sqft):,} sq.ft. with >1 claim or invalid NOC",
                        source_document=source_doc,
                        explanation="Absence of automatic sprinklers combined with industrial/hazardous floor area and prior claims/NOC breach mandates sprinkler installation.",
                        recommended_tier_floor="High",
                        mandatory_endorsements=["Non-Sprinklered Tariff Loading & TAC Fire Extinguishing Appliances Warranty."],
                        binding_conditions=[
                            "Install and commission TAC / NBC Part 4 compliant automatic sprinkler system and pressurized hydrant ring prior to policy activation."
                        ],
                    )
                )
            else:
                results.append(
                    RuleEvaluation(
                        rule_id="RULE-CL-3.2",
                        clause_id="CL-3.2",
                        category="Fire & Life Safety",
                        description="Non-Sprinklered Industrial / Storage Tariff Loading",
                        status="BREACH",
                        severity="Warning",
                        threshold_source="CL-3.2",
                        policy_version=p_ver,
                        effective_date=eff_32,
                        applicant_value=f"No Sprinklers ({nbc_norm}, area={area} sq.ft., valid NOC, claims={claims_count})",
                        policy_limit=f"NBC {nbc_norm} > {int(params.sprinkler_area_threshold_sqft):,} sq.ft. without sprinklers triggers Moderate Risk & +10% loading",
                        source_document=source_doc,
                        explanation="Floor area exceeds 10,000 sq.ft. without automatic sprinklers; acceptable at Moderate Risk with +10% non-sprinklered tariff loading.",
                        recommended_tier_floor="Moderate",
                        mandatory_endorsements=["Non-Sprinklered Tariff Loading (+10%) & Portable Extinguisher/Hydrant Compliance Warranty."],
                    )
                )
        else:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-3.2",
                    clause_id="CL-3.2",
                    category="Fire & Life Safety",
                    description="Automatic Sprinkler & Hydrant Compliance",
                    status="PASS",
                    severity="Info",
                    threshold_source="CL-3.2",
                    policy_version=p_ver,
                    effective_date=eff_32,
                    applicant_value=f"Installed ({nbc_norm})",
                    policy_limit="Automatic sprinklers installed",
                    source_document=source_doc,
                    explanation="Automatic sprinkler protection is installed.",
                )
            )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.2",
                clause_id="CL-3.2",
                category="Fire & Life Safety",
                description="Automatic Sprinkler & Hydrant Compliance",
                status="PASS" if sprinkler else "NOT_APPLICABLE",
                severity="Info",
                threshold_source="CL-3.2",
                policy_version=p_ver,
                effective_date=eff_32,
                applicant_value=f"sprinkler={sprinkler}, nbc={nbc_norm}, area={area}",
                policy_limit=f"Mandatory trigger > {int(params.sprinkler_area_threshold_sqft):,} sq.ft. for Groups G-2/G-3/H/J",
                source_document=source_doc,
                explanation="Sprinkler compliance satisfies CL-3.2 for declared occupancy and floor area.",
            )
        )

    # CL-3.3: CEA Electrical Safety & Thermography Audit
    rv = float(step1.get("reinstatement_value_inr") or step1.get("sum_insured_inr") or 0)
    perils_str = " ".join(step4.get("peril_categories") or []).lower()
    has_elec_claim = "electrical" in perils_str or "short-circuit" in perils_str or "short circuit" in perils_str
    is_industrial_storage = nbc_norm in {"Group G-1", "Group G-2", "Group G-3", "Group H", "Group J"}
    cea_required = (is_industrial_storage and rv > params.cea_audit_sum_insured_threshold_inr) or has_elec_claim

    cea_valid = step3.get("cea_electrical_audit_valid")
    if not cea_required:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.3",
                clause_id="CL-3.3",
                category="Fire & Life Safety",
                description="CEA Electrical Safety & Thermography Audit",
                status="PASS" if cea_valid is True else "NOT_APPLICABLE",
                severity="Info",
                threshold_source="CL-3.3",
                policy_version=p_ver,
                effective_date=eff_33,
                applicant_value=f"cea_valid={cea_valid}, rv_inr={int(rv)}",
                policy_limit=f"Required for Groups G/H/J > Rs {int(params.cea_audit_sum_insured_threshold_inr):,} or prior electrical claims",
                source_document=source_doc,
                explanation="CEA Electrical Audit threshold not triggered or audit is valid.",
            )
        )
    elif cea_valid is False:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.3",
                clause_id="CL-3.3",
                category="Fire & Life Safety",
                description="CEA Electrical Safety & Thermography Audit",
                status="BREACH",
                severity="Major",
                threshold_source="CL-3.3",
                policy_version=p_ver,
                effective_date=eff_33,
                applicant_value="Expired / Pending / Invalid",
                policy_limit=f"Valid annual CEA Electrical Safety Audit required (> Rs {int(params.cea_audit_sum_insured_threshold_inr):,} industrial/storage or electrical claims)",
                source_document=source_doc,
                explanation="CEA Electrical Safety & Infrared Thermography Audit is expired or missing.",
                recommended_tier_floor=(
                    "High"
                    if (nbc_norm in {"Group G-2", "Group G-3", "Group H", "Group J"} or has_elec_claim)
                    else "Moderate"
                ),
                mandatory_endorsements=["Electrical Installation Clause (ELCB/RCCB protection across all distribution boards)."],
                binding_conditions=["Submit latest CEA-compliant Electrical Safety & Infrared Thermography Audit report with hotspot rectification."],
            )
        )
    elif cea_valid is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.3",
                clause_id="CL-3.3",
                category="Fire & Life Safety",
                description="CEA Electrical Safety & Thermography Audit",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-3.3",
                policy_version=p_ver,
                effective_date=eff_33,
                applicant_value="cea_electrical_audit_valid=UNKNOWN",
                policy_limit="Valid annual CEA Electrical Safety Audit required",
                source_document=source_doc,
                explanation="CEA Electrical Safety Audit validity is unknown/unverified.",
                recommended_tier_floor="Moderate",
                binding_conditions=["Submit valid CEA Electrical Safety & Thermography Audit certificate."],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-3.3",
                clause_id="CL-3.3",
                category="Fire & Life Safety",
                description="CEA Electrical Safety & Thermography Audit",
                status="PASS",
                severity="Info",
                threshold_source="CL-3.3",
                policy_version=p_ver,
                effective_date=eff_33,
                applicant_value="Valid",
                policy_limit="Valid CEA Electrical Safety Audit",
                source_document=source_doc,
                explanation="CEA Electrical Safety Audit is valid.",
            )
        )

    return results
