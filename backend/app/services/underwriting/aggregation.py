"""Deterministic risk aggregation over policy-backed rule evaluations."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from app.schemas.risk_brief import GuidelineBreach, RuleEvaluation
from app.services.underwriting.building_rules import evaluate_building_rules
from app.services.underwriting.calculations import classify_nbc_group
from app.services.underwriting.claims_rules import evaluate_claims_rules
from app.services.underwriting.exposure_rules import evaluate_exposure_rules
from app.services.underwriting.fire_rules import evaluate_fire_rules
from app.services.underwriting.occupancy_rules import evaluate_occupancy_rules
from app.services.underwriting.rule_registry import PolicyConfigState, get_active_policy_config

TIER_ORDER = {"Low": 0, "Moderate": 1, "High": 2, "Decline": 3}

STEP_LABELS = {
    1: "Step 1: GST & CE Reinstatement Valuation Certificate",
    2: "Step 2: Structural & Building Hazard Report (OC)",
    3: "Step 3: State Fire Department NOC & Safety Audit",
    4: "Step 4: 3-Year Prior Claims Ledger (Loss Run)",
}


def _append_unique(target: list[str], item: str) -> None:
    norm = item.strip().lower()
    if item.strip() and not any(existing.strip().lower() == norm for existing in target):
        target.append(item)


@dataclass
class DeterministicAssessmentResult:
    recommended_irdai_product: Literal["BSUS", "BLUS", "SFSP", "IAR"]
    overall_risk_tier: Literal["Low", "Moderate", "High", "Decline"]
    applicable_deductible_inr: int
    policy_version: str
    insufficient_evidence: bool
    skipped_documents: list[str] = field(default_factory=list)
    key_risk_indicators: list[str] = field(default_factory=list)
    guideline_breaches: list[GuidelineBreach] = field(default_factory=list)
    rule_evaluations: list[RuleEvaluation] = field(default_factory=list)
    mandatory_endorsements: list[str] = field(default_factory=list)
    conditional_binding_requirements: list[str] = field(default_factory=list)


def evaluate_underwriting_profile(
    step_payloads: dict[int, dict[str, Any]],
    step_statuses: dict[int, str] | None = None,
    config: PolicyConfigState | None = None,
) -> DeterministicAssessmentResult:
    """Evaluate all deterministic rules and aggregate Risk Tier, Deductible & Breaches."""
    cfg = config or get_active_policy_config()
    statuses = step_statuses or {1: "UPLOADED", 2: "UPLOADED", 3: "UPLOADED", 4: "UPLOADED"}

    s1 = step_payloads.get(1) or {}
    s2 = step_payloads.get(2) or {}
    s3 = step_payloads.get(3) or {}
    s4 = step_payloads.get(4) or {}

    product, exposure_evals = evaluate_exposure_rules(s1, s2, s3, statuses.get(1, "UPLOADED"), cfg)
    building_evals = evaluate_building_rules(
        s2,
        statuses.get(2, "UPLOADED"),
        cfg,
        nbc_group=classify_nbc_group(s3.get("nbc_group"), s1.get("occupancy_type")),
    )
    fire_evals = evaluate_fire_rules(s1, s2, s3, s4, statuses.get(3, "UPLOADED"), cfg)
    occupancy_evals = evaluate_occupancy_rules(s1, s2, s3, cfg)
    claims_evals = evaluate_claims_rules(s3, s4, statuses.get(4, "UPLOADED"), cfg)

    all_evals: list[RuleEvaluation] = [
        *exposure_evals,
        *building_evals,
        *fire_evals,
        *occupancy_evals,
        *claims_evals,
    ]

    overall_tier: Literal["Low", "Moderate", "High", "Decline"] = "Low"
    deductible = cfg.parameters.bsus_deductible_inr
    breaches: list[GuidelineBreach] = []
    endorsements: list[str] = []
    conditions: list[str] = []
    kris: list[str] = []
    skipped_docs: list[str] = []

    if s1.get("valuation_status") == "UNVERIFIED":
        _append_unique(skipped_docs, STEP_LABELS[1])
    if statuses.get(2) in {"SKIPPED", "PENDING"} or s2.get("structural_docs") == "SKIPPED":
        _append_unique(skipped_docs, STEP_LABELS[2])
    if statuses.get(3) in {"SKIPPED", "PENDING"} or s3.get("fire_noc_status") == "MISSING":
        _append_unique(skipped_docs, STEP_LABELS[3])
    if statuses.get(4) in {"SKIPPED", "PENDING"} or s4.get("claims_history") == "UNVERIFIED":
        _append_unique(skipped_docs, STEP_LABELS[4])

    unknown_or_insufficient = 0
    for ev in all_evals:
        if ev.recommended_tier_floor and TIER_ORDER[ev.recommended_tier_floor] > TIER_ORDER[overall_tier]:
            overall_tier = ev.recommended_tier_floor
        if ev.deductible_floor_inr:
            deductible = max(deductible, ev.deductible_floor_inr)
        for end in ev.mandatory_endorsements:
            _append_unique(endorsements, end)
        for cond in ev.binding_conditions:
            _append_unique(conditions, cond)

        if ev.status == "BREACH":
            sev: Literal["Warning", "Major", "Critical"] = (
                ev.severity if ev.severity in {"Warning", "Major", "Critical"} else "Warning"  # type: ignore[assignment]
            )
            breaches.append(
                GuidelineBreach(
                    clause_id=ev.clause_id,
                    policy_limit=ev.policy_limit,
                    client_actual_value=ev.applicant_value,
                    source_document=ev.source_document,
                    severity=sev,
                    policy_version=ev.policy_version,
                    evaluation_status="BREACH",
                )
            )
            _append_unique(kris, f"{ev.clause_id} ({sev}): {ev.description} — {ev.applicant_value}")
        elif ev.status in {"UNKNOWN", "INSUFFICIENT_EVIDENCE"}:
            unknown_or_insufficient += 1
            _append_unique(kris, f"{ev.clause_id} ({ev.status}): {ev.description} — {ev.applicant_value}")
            # Never silently treat UNKNOWN as clean Low Risk
            if TIER_ORDER[overall_tier] < TIER_ORDER["Moderate"]:
                overall_tier = "Moderate"

    # Special CL-3.3 elevation rule: if industrial CEA audit invalid raises risk by one level when currently Moderate
    # (already covered for High/Decline, and sets Moderate floor when Low)
    insufficient_flag = unknown_or_insufficient > 0 and (len(skipped_docs) >= 2 or not s1)

    return DeterministicAssessmentResult(
        recommended_irdai_product=product,
        overall_risk_tier=overall_tier,
        applicable_deductible_inr=deductible,
        policy_version=cfg.policy_version,
        insufficient_evidence=insufficient_flag,
        skipped_documents=skipped_docs,
        key_risk_indicators=kris,
        guideline_breaches=breaches,
        rule_evaluations=all_evals,
        mandatory_endorsements=endorsements,
        conditional_binding_requirements=conditions,
    )
