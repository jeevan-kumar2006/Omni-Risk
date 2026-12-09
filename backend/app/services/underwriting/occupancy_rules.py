"""Deterministic NBC Part 4 occupancy & hazardous godown decline rules (CL-2.1, CL-2.2, CL-2.3)."""

from __future__ import annotations

from typing import Any

from app.schemas.risk_brief import RuleEvaluation
from app.services.underwriting.calculations import classify_nbc_group, classify_stfi_proximity
from app.services.underwriting.rule_registry import PolicyConfigState


def evaluate_occupancy_rules(
    step1: dict[str, Any],
    step2: dict[str, Any],
    step3: dict[str, Any],
    config: PolicyConfigState,
) -> list[RuleEvaluation]:
    p_ver = config.policy_version
    source_doc = step3.get("source_document") or step1.get("source_document") or "Skipped / Manual Entry"
    eff_21 = config.clause_effective_dates.get("CL-2.1", config.effective_date)
    eff_22 = config.clause_effective_dates.get("CL-2.2", config.effective_date)
    eff_23 = config.clause_effective_dates.get("CL-2.3", config.effective_date)

    occupancy = step1.get("occupancy_type") or ""
    nbc_norm = classify_nbc_group(step3.get("nbc_group"), occupancy)
    sprinkler = step3.get("sprinkler_installed")
    noc_status = step3.get("fire_noc_status") or "MISSING"
    stfi_level = classify_stfi_proximity(step2.get("stfi_flood_proximity"))

    results: list[RuleEvaluation] = []

    # CL-2.1: NBC Part 4 Occupancy Baseline
    if nbc_norm is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.1",
                clause_id="CL-2.1",
                category="Hazardous & Declined Occupancies",
                description="NBC 2016 Part 4 Occupancy Classification",
                status="UNKNOWN",
                severity="Warning",
                threshold_source="CL-2.1",
                policy_version=p_ver,
                effective_date=eff_21,
                applicant_value=f"nbc_group={step3.get('nbc_group')}, occupancy={occupancy}",
                policy_limit="Valid NBC Part 4 Group (E, F, G-1/G-2/G-3, H, J)",
                source_document=source_doc,
                explanation="NBC Part 4 occupancy group is not explicitly identified.",
                recommended_tier_floor="Moderate",
            )
        )
    else:
        tier_floor = None
        if nbc_norm in {"Group G-2", "Group H"}:
            tier_floor = "Moderate"
        elif nbc_norm in {"Group G-3", "Group J"}:
            tier_floor = "High"
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.1",
                clause_id="CL-2.1",
                category="Hazardous & Declined Occupancies",
                description="NBC 2016 Part 4 Occupancy Classification",
                status="PASS",
                severity="Info",
                threshold_source="CL-2.1",
                policy_version=p_ver,
                effective_date=eff_21,
                applicant_value=f"{nbc_norm} ({occupancy})",
                policy_limit="Baseline hazard per NBC 2016 Part 4",
                source_document=source_doc,
                explanation=f"Occupancy mapped to {nbc_norm}.",
                recommended_tier_floor=tier_floor,  # type: ignore[arg-type]
                mandatory_endorsements=["Occupancy Warranty Endorsement restricting unapproved process/storage changes."],
            )
        )

    # CL-2.2: Hazardous Chemical Godown / NBC Group J Automatic Decline
    is_group_j = nbc_norm == "Group J" or "hazardous chemical" in occupancy.lower() or "solvent" in occupancy.lower()
    if not is_group_j:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.2",
                clause_id="CL-2.2",
                category="Hazardous & Declined Occupancies",
                description="NBC Group J Hazardous Chemical Godown Restriction",
                status="NOT_APPLICABLE",
                severity="Info",
                threshold_source="CL-2.2",
                policy_version=p_ver,
                effective_date=eff_22,
                applicant_value=f"{nbc_norm or occupancy}",
                policy_limit="Applies to NBC Group J / Hazardous Chemical Godowns",
                source_document=source_doc,
                explanation="Not classified as NBC Group J hazardous chemical occupancy.",
            )
        )
    else:
        decline_reasons: list[str] = []
        if sprinkler is False:
            decline_reasons.append("missing automatic sprinkler system")
        if noc_status in {"EXPIRED", "MISSING"}:
            decline_reasons.append(f"State Fire NOC is {noc_status}")
        if stfi_level == "HIGH":
            decline_reasons.append("located in High STFI floodplain (<500m)")

        if decline_reasons:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-2.2",
                    clause_id="CL-2.2",
                    category="Hazardous & Declined Occupancies",
                    description="NBC Group J Hazardous Chemical Godown Automatic Decline",
                    status="BREACH",
                    severity="Critical",
                    threshold_source="CL-2.2",
                    policy_version=p_ver,
                    effective_date=eff_22,
                    applicant_value=f"{nbc_norm}: " + ", ".join(decline_reasons),
                    policy_limit="Group J without sprinklers OR invalid/missing Fire NOC OR High STFI floodplain MUST be Declined",
                    source_document=source_doc,
                    explanation="Mandatory Decline triggered under CL-2.2: " + "; ".join(decline_reasons) + ".",
                    recommended_tier_floor="Decline",
                )
            )
        elif sprinkler is None or stfi_level == "UNKNOWN":
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-2.2",
                    clause_id="CL-2.2",
                    category="Hazardous & Declined Occupancies",
                    description="NBC Group J Hazardous Chemical Godown Verification",
                    status="INSUFFICIENT_EVIDENCE",
                    severity="Critical",
                    threshold_source="CL-2.2",
                    policy_version=p_ver,
                    effective_date=eff_22,
                    applicant_value=f"sprinkler={sprinkler}, STFI={stfi_level}",
                    policy_limit="Verified automatic sprinklers, valid Fire NOC, and Low STFI required for Group J",
                    source_document=source_doc,
                    explanation="Group J occupancy cannot be approved without verified sprinkler and STFI evidence.",
                    recommended_tier_floor="High",
                )
            )
        else:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-2.2",
                    clause_id="CL-2.2",
                    category="Hazardous & Declined Occupancies",
                    description="NBC Group J Hazardous Chemical Godown Referral",
                    status="PASS",
                    severity="Warning",
                    threshold_source="CL-2.2",
                    policy_version=p_ver,
                    effective_date=eff_22,
                    applicant_value=f"{nbc_norm} with sprinklers, valid NOC, STFI={stfi_level}",
                    policy_limit="TAC foam/deluge & PESO/PCB clearances required",
                    source_document=source_doc,
                    explanation="Group J baseline protections verified; subject to specialist chemical referral & statutory clearances.",
                    recommended_tier_floor="High",
                    binding_conditions=["Submit PESO / State Pollution Control Board clearances & TAC foam/deluge inspection report."],
                )
            )

    # CL-2.3: Rice Mills & Cold Storages
    low_occ = occupancy.lower()
    if "rice mill" in low_occ or "paddy" in low_occ or "agro" in low_occ:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.3",
                clause_id="CL-2.3",
                category="Hazardous & Declined Occupancies",
                description="Agro-Processing / Rice Mill Spontaneous Combustion Control",
                status="PASS",
                severity="Warning",
                threshold_source="CL-2.3",
                policy_version=p_ver,
                effective_date=eff_23,
                applicant_value=occupancy,
                policy_limit="Mandatory Spontaneous Combustion Endorsement & Dust Extraction Warranty",
                source_document=source_doc,
                explanation="Agro/rice mill occupancy requires spontaneous combustion and dust extraction controls.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=[
                    "Spontaneous Combustion & Electrical Clause for rice mills/agro godowns.",
                    "Dust Extraction Maintenance Warranty.",
                ],
            )
        )
    elif "cold storage" in low_occ or "spice" in low_occ:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.3",
                clause_id="CL-2.3",
                category="Hazardous & Declined Occupancies",
                description="Cold Storage PUF/PIR Panel & Refrigerant Control",
                status="PASS",
                severity="Warning",
                threshold_source="CL-2.3",
                policy_version=p_ver,
                effective_date=eff_23,
                applicant_value=occupancy,
                policy_limit="PUF/PIR Class B-s1 certification, refrigerant leak detection & valid Fire NOC",
                source_document=source_doc,
                explanation="Cold storage occupancy requires insulated-panel fire-retardant certification and DOS exclusion.",
                recommended_tier_floor="Moderate",
                mandatory_endorsements=["Deterioration of Stock / Machinery Breakdown Exclusion unless separately endorsed."],
                binding_conditions=["Submit PUF/PIR Class B-s1 fire-retardant panel certificate and ammonia/refrigerant leak detection log."],
            )
        )
    else:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-2.3",
                clause_id="CL-2.3",
                category="Hazardous & Declined Occupancies",
                description="Rice Mill / Cold Storage Controls",
                status="NOT_APPLICABLE",
                severity="Info",
                threshold_source="CL-2.3",
                policy_version=p_ver,
                effective_date=eff_23,
                applicant_value=occupancy,
                policy_limit="Applies to rice mills, agro-processing, and cold storages",
                source_document=source_doc,
                explanation="Not an agro-processing rice mill or refrigerated cold storage risk.",
            )
        )

    return results
