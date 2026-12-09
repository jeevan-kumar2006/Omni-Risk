"""Deterministic 3-year prior claims frequency, severity, RSMD, and skip rules (CL-6.1, CL-6.2, CL-7.4)."""

from __future__ import annotations

from typing import Any

from app.schemas.risk_brief import RuleEvaluation
from app.services.underwriting.rule_registry import PolicyConfigState


def evaluate_claims_rules(
    step3: dict[str, Any],
    step4: dict[str, Any],
    step4_status: str,
    config: PolicyConfigState,
) -> list[RuleEvaluation]:
    params = config.parameters
    p_ver = config.policy_version
    source_doc = step4.get("source_document") or "Skipped / Manual Entry"
    eff_61 = config.clause_effective_dates.get("CL-6.1", config.effective_date)
    eff_62 = config.clause_effective_dates.get("CL-6.2", config.effective_date)
    eff_74 = config.clause_effective_dates.get("CL-7.4", config.effective_date)

    results: list[RuleEvaluation] = []
    claims_history = step4.get("claims_history") or "UNVERIFIED"
    claims_count = step4.get("prior_claims_count_3yr")
    total_loss = step4.get("total_loss_inr")
    perils = step4.get("peril_categories") or []
    sprinkler = step3.get("sprinkler_installed")

    # CL-7.4: Skipped / Unverified Step 4 Claims Ledger
    if step4_status in {"SKIPPED", "PENDING"} or claims_history == "UNVERIFIED" or claims_count is None:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-7.4",
                clause_id="CL-7.4",
                category="Missing & Skipped Documents",
                description="3-Year Prior Claims Ledger Verification",
                status="BREACH" if step4_status == "SKIPPED" or claims_history == "UNVERIFIED" else "INSUFFICIENT_EVIDENCE",
                severity="Major",
                threshold_source="CL-7.4",
                policy_version=p_ver,
                effective_date=eff_74,
                applicant_value=f"claims_history={claims_history}, count={claims_count}",
                policy_limit=f"Verified 3-year Loss Run required; otherwise 5% excess / min Rs {params.unverified_claims_min_deductible_inr:,} & +15% loading",
                source_document=source_doc,
                explanation="Prior 3-year claims ledger is unverified/skipped; conservative loss-loading and minimum Rs 10,000 deductible enforced.",
                recommended_tier_floor="Moderate",
                deductible_floor_inr=params.unverified_claims_min_deductible_inr,
                mandatory_endorsements=[
                    f"Conservative Unverified Loss-History Loading (+15%) and 5% excess / minimum ₹{params.unverified_claims_min_deductible_inr:,} deductible pending certified 3-year Loss Run."
                ],
                binding_conditions=["Submit certified 3-Year Loss Run or notarized No-Claim Declaration from prior insurer within 15 days."],
            )
        )
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-6.1",
                clause_id="CL-6.1",
                category="Claims & Loss History",
                description="Three-Year Prior Claims Loss Threshold",
                status="INSUFFICIENT_EVIDENCE",
                severity="Warning",
                threshold_source="CL-6.1",
                policy_version=p_ver,
                effective_date=eff_61,
                applicant_value="UNVERIFIED",
                policy_limit=f"High Risk if > {params.high_risk_claims_count_threshold} claims or > Rs {int(params.high_risk_loss_threshold_inr):,} without sprinklers",
                source_document=source_doc,
                explanation="Claims frequency/severity cannot be evaluated cleanly until Step 4 Loss Run is submitted.",
                recommended_tier_floor="Moderate",
            )
        )
    else:
        c_int = int(claims_count)
        loss_val = float(total_loss or 0.0)
        noc_bad = (step3.get("fire_noc_status") in {"EXPIRED", "MISSING"}) or (sprinkler is False)
        if c_int >= params.decline_claims_count_threshold or (loss_val > params.decline_loss_threshold_inr and noc_bad):
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-6.1",
                    clause_id="CL-6.1",
                    category="Claims & Loss History",
                    description="Severe 3-Year Claims Frequency / Loss Decline Trigger",
                    status="BREACH",
                    severity="Critical",
                    threshold_source="CL-6.1",
                    policy_version=p_ver,
                    effective_date=eff_61,
                    applicant_value=f"{c_int} claims totaling Rs {int(loss_val):,}",
                    policy_limit=f"Decline if >= {params.decline_claims_count_threshold} claims or > Rs {int(params.decline_loss_threshold_inr):,} with unresolved hazards",
                    source_document=source_doc,
                    explanation=f"{c_int} claims totaling Rs {int(loss_val):,} trigger CL-6.1 severe loss decline.",
                    recommended_tier_floor="Decline",
                    deductible_floor_inr=params.claims_elevated_deductible_inr,
                )
            )
        elif (c_int > params.high_risk_claims_count_threshold or loss_val > params.high_risk_loss_threshold_inr) and sprinkler is not True:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-6.1",
                    clause_id="CL-6.1",
                    category="Claims & Loss History",
                    description="Multi-Claim / High-Loss Unsprinklered Escalation",
                    status="BREACH",
                    severity="Critical",
                    threshold_source="CL-6.1",
                    policy_version=p_ver,
                    effective_date=eff_61,
                    applicant_value=f"{c_int} claims totaling Rs {int(loss_val):,} (sprinkler_installed={sprinkler})",
                    policy_limit=f"> {params.high_risk_claims_count_threshold} claim or > Rs {int(params.high_risk_loss_threshold_inr):,} without automatic sprinklers triggers High Risk",
                    source_document=source_doc,
                    explanation="Multiple prior claims / elevated cumulative loss without automatic sprinklers trigger mandatory High Risk and sprinkler installation.",
                    recommended_tier_floor="High",
                    deductible_floor_inr=params.claims_elevated_deductible_inr,
                    mandatory_endorsements=[
                        f"Adverse Loss-Ratio Loading (+20%) & 10% excess / minimum ₹{params.claims_elevated_deductible_inr:,} claims-experience deductible."
                    ],
                    binding_conditions=["Install and commission automatic sprinklers prior to policy activation."],
                )
            )
        elif c_int > 0 and loss_val <= params.minor_claim_max_loss_inr and c_int <= params.high_risk_claims_count_threshold:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-6.1",
                    clause_id="CL-6.1",
                    category="Claims & Loss History",
                    description="Single Minor Prior Claim Assessment",
                    status="PASS",
                    severity="Warning",
                    threshold_source="CL-6.1",
                    policy_version=p_ver,
                    effective_date=eff_61,
                    applicant_value=f"{c_int} claim totaling Rs {int(loss_val):,}",
                    policy_limit=f"<= {params.high_risk_claims_count_threshold} claim and <= Rs {int(params.minor_claim_max_loss_inr):,} acceptable at Moderate Risk",
                    source_document=source_doc,
                    explanation="Single minor prior claim within Moderate acceptance band.",
                    recommended_tier_floor="Moderate",
                )
            )
        elif c_int == 0:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-6.1",
                    clause_id="CL-6.1",
                    category="Claims & Loss History",
                    description="Clean 3-Year Loss History",
                    status="PASS",
                    severity="Info",
                    threshold_source="CL-6.1",
                    policy_version=p_ver,
                    effective_date=eff_61,
                    applicant_value="0 claims (Rs 0)",
                    policy_limit="0 claims eligible for Low Risk",
                    source_document=source_doc,
                    explanation="Zero claims reported over preceding 36 months.",
                )
            )
        else:
            results.append(
                RuleEvaluation(
                    rule_id="RULE-CL-6.1",
                    clause_id="CL-6.1",
                    category="Claims & Loss History",
                    description="Three-Year Prior Claims Loss Threshold",
                    status="PASS",
                    severity="Warning",
                    threshold_source="CL-6.1",
                    policy_version=p_ver,
                    effective_date=eff_61,
                    applicant_value=f"{c_int} claims totaling Rs {int(loss_val):,} (sprinklers installed)",
                    policy_limit=f"< {params.decline_claims_count_threshold} claims with sprinklers",
                    source_document=source_doc,
                    explanation="Prior claims mitigated by active automatic sprinkler system.",
                    recommended_tier_floor="Moderate",
                )
            )

    # CL-6.2: RSMD & Electrical Short-Circuit Peril Controls
    perils_joined = " ".join(perils).lower()
    has_rsmd = any(k in perils_joined for k in ("rsmd", "riot", "strike", "malicious"))
    has_elec = any(k in perils_joined for k in ("electrical", "short-circuit", "short circuit"))

    if not has_rsmd and not has_elec:
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-6.2",
                clause_id="CL-6.2",
                category="Claims & Loss History",
                description="RSMD & Electrical Short-Circuit Peril Controls",
                status="NOT_APPLICABLE",
                severity="Info",
                threshold_source="CL-6.2",
                policy_version=p_ver,
                effective_date=eff_62,
                applicant_value=", ".join(perils) or "None",
                policy_limit="Triggered by RSMD or Electrical Short-Circuit prior claims",
                source_document=source_doc,
                explanation="No RSMD or electrical short-circuit claims recorded.",
            )
        )
    else:
        endorsements: list[str] = []
        conditions: list[str] = []
        deductible_floor: int | None = None
        breach_status = "PASS"
        sev: str = "Warning"
        if has_rsmd:
            deductible_floor = params.rsmd_deductible_inr
            endorsements.append("24x7 Perimeter CCTV & Security Guard Warranty (prior RSMD claim).")
            conditions.append("Confirm 24x7 perimeter CCTV & security guard deployment.")
            breach_status = "BREACH"
            sev = "Major"
        if has_elec:
            endorsements.append("CEA Electrical Audit & Thermographic Hotspot Rectification Warranty.")
            if step3.get("cea_electrical_audit_valid") is False:
                breach_status = "BREACH"
                sev = "Major"
                conditions.append("Submit valid CEA Electrical Safety & Thermography Audit before binding.")
        results.append(
            RuleEvaluation(
                rule_id="RULE-CL-6.2",
                clause_id="CL-6.2",
                category="Claims & Loss History",
                description="RSMD & Electrical Short-Circuit Peril Controls",
                status=breach_status,  # type: ignore[arg-type]
                severity=sev,  # type: ignore[arg-type]
                threshold_source="CL-6.2",
                policy_version=p_ver,
                effective_date=eff_62,
                applicant_value=", ".join(perils),
                policy_limit="Mandates 24x7 CCTV/Security for RSMD and valid CEA Audit for Electrical Short-Circuit claims",
                source_document=source_doc,
                explanation="Prior RSMD / electrical short-circuit perils trigger mandatory engineering warranties.",
                recommended_tier_floor="Moderate",
                deductible_floor_inr=deductible_floor,
                mandatory_endorsements=endorsements,
                binding_conditions=conditions,
            )
        )

    return results
