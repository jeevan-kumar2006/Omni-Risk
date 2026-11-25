"""LangChain single-agent cross-verification engine & deterministic Indian P&C guardrails."""

from __future__ import annotations

import json
import time
from typing import Any, Literal

from langsmith import traceable
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AssessmentAudit, Client, ClientStepData
from app.schemas.risk_brief import (
    ClientDocumentSnippet,
    GuidelineBreach,
    IndianRiskBrief,
    RetrievedClauseEvidence,
)
from app.services.pdf_parser import build_skipped_step_payload
from app.services.query_builder import build_targeted_queries
from app.services.vector_store import DualNamespaceVectorStore, get_vector_store


class _LLMGuidelineBreach(BaseModel):
    clause_id: str
    policy_limit: str
    client_actual_value: str
    source_document: str
    severity: Literal["Warning", "Major", "Critical"]


class _LLMIndianRiskDraft(BaseModel):
    recommended_irdai_product: Literal["BSUS", "BLUS", "SFSP", "IAR"]
    overall_risk_tier: Literal["Low", "Moderate", "High", "Decline"]
    skipped_documents: list[str] = Field(default_factory=list)
    key_risk_indicators: list[str] = Field(default_factory=list)
    guideline_breaches: list[_LLMGuidelineBreach] = Field(default_factory=list)
    mandatory_endorsements: list[str] = Field(default_factory=list)
    conditional_binding_requirements: list[str] = Field(default_factory=list)
    applicable_deductible_inr: int = Field(..., ge=5000)
    executive_summary: str


TIER_ORDER = {"Low": 0, "Moderate": 1, "High": 2, "Decline": 3}

STEP_LABELS = {
    1: "Step 1: GST & CE Reinstatement Valuation Certificate",
    2: "Step 2: Structural & Building Hazard Report (OC)",
    3: "Step 3: State Fire Department NOC & Safety Audit",
    4: "Step 4: 3-Year Prior Claims Ledger (Loss Run)",
}


def determine_irdai_product(reinstatement_value_inr: float) -> Literal["BSUS", "BLUS", "SFSP", "IAR"]:
    if reinstatement_value_inr <= 50_000_000:
        return "BSUS"
    if reinstatement_value_inr <= 500_000_000:
        return "BLUS"
    if reinstatement_value_inr < 1_000_000_000:
        return "SFSP"
    return "IAR"


def _append_unique(target: list[str], item: str) -> None:
    norm = item.strip().lower()
    if not any(existing.strip().lower() == norm for existing in target):
        target.append(item)


def _raise_min_tier(current: Literal["Low", "Moderate", "High", "Decline"], minimum: Literal["Low", "Moderate", "High", "Decline"]) -> Literal["Low", "Moderate", "High", "Decline"]:
    return minimum if TIER_ORDER[current] < TIER_ORDER[minimum] else current


def apply_deterministic_guards(
    brief: IndianRiskBrief,
    step_payloads: dict[int, dict[str, Any]],
    retrieved_clauses: list[dict[str, Any]],
) -> IndianRiskBrief:
    """Enforce deterministic regulatory, citation, and skip-governance invariants."""
    s1 = step_payloads.get(1) or {}
    s2 = step_payloads.get(2) or {}
    s3 = step_payloads.get(3) or {}
    s4 = step_payloads.get(4) or {}

    # 1. IRDAI Product Tier Guard based on Total Value at Risk
    rv = float(s1.get("reinstatement_value_inr") or s1.get("sum_insured_inr") or 0)
    if rv > 0:
        brief.recommended_irdai_product = determine_irdai_product(rv)

    # 2. Product-level statutory minimum deductible in INR
    product_deductible_floor = {
        "BSUS": 5_000,
        "BLUS": 10_000,
        "SFSP": 50_000,
        "IAR": 100_000,
    }[brief.recommended_irdai_product]
    brief.applicable_deductible_inr = max(brief.applicable_deductible_inr, product_deductible_floor)

    # 3. Citation Grounding Guard — only allow clause_ids actually retrieved from ChromaDB
    valid_clause_ids = {c["clause_id"] for c in retrieved_clauses if c.get("clause_id")}
    brief.guideline_breaches = [b for b in brief.guideline_breaches if b.clause_id in valid_clause_ids]

    # 4. Skipped-Document & Statutory Governance Guards
    if s1.get("valuation_status") == "UNVERIFIED":
        _append_unique(brief.skipped_documents, STEP_LABELS[1])
        brief.overall_risk_tier = _raise_min_tier(brief.overall_risk_tier, "Moderate")
        _append_unique(
            brief.conditional_binding_requirements,
            "Commission Chartered Engineer (CE) Reinstatement Value Survey within 30 days / prior to binding.",
        )

    if s2.get("structural_docs") == "SKIPPED" or not s2:
        _append_unique(brief.skipped_documents, STEP_LABELS[2])
        brief.overall_risk_tier = _raise_min_tier(brief.overall_risk_tier, "Moderate")
        _append_unique(
            brief.conditional_binding_requirements,
            "Submit Municipal Occupancy Certificate (OC) and Independent Structural Stability & Roof Audit Certificate.",
        )

    if s3.get("fire_noc_status") == "MISSING" or not s3:
        _append_unique(brief.skipped_documents, STEP_LABELS[3])
        brief.overall_risk_tier = _raise_min_tier(brief.overall_risk_tier, "High")
        _append_unique(
            brief.conditional_binding_requirements,
            "Submit valid State Fire Department NOC prior to policy activation.",
        )
        _append_unique(
            brief.mandatory_endorsements,
            "Unverified Fire Protection Loading (+15%) pending State Fire Department NOC verification.",
        )

    if s3.get("fire_noc_status") == "EXPIRED":
        brief.overall_risk_tier = _raise_min_tier(brief.overall_risk_tier, "High")
        _append_unique(
            brief.conditional_binding_requirements,
            "Renew and submit valid State Fire Department NOC prior to policy activation.",
        )

    if s4.get("claims_history") == "UNVERIFIED" or not s4:
        _append_unique(brief.skipped_documents, STEP_LABELS[4])
        brief.overall_risk_tier = _raise_min_tier(brief.overall_risk_tier, "Moderate")
        brief.applicable_deductible_inr = max(brief.applicable_deductible_inr, 10_000)
        _append_unique(
            brief.mandatory_endorsements,
            "Conservative Unverified Loss-History Loading (+15%) and 5% excess / minimum ₹10,000 deductible pending certified 3-year Loss Run.",
        )
        _append_unique(
            brief.conditional_binding_requirements,
            "Submit certified 3-Year Loss Run or No-Claim Declaration from prior insurer within 15 days.",
        )

    return brief


def _build_llm_prompt(
    client_name: str,
    step_payloads: dict[int, dict[str, Any]],
    retrieved_clauses: list[dict[str, Any]],
    client_snippets: list[dict[str, Any]],
) -> str:
    s1 = step_payloads.get(1) or {}
    rv = float(s1.get("reinstatement_value_inr") or 0)
    si = float(s1.get("sum_insured_inr") or 0)
    underins_pct = round(max(0.0, (rv - si) / rv * 100.0), 2) if rv > 0 else 0.0

    profile_summary = {
        "client_name": client_name,
        "computed_underinsurance_pct": underins_pct,
        "step_1_business_valuation": step_payloads.get(1),
        "step_2_building_hazard": step_payloads.get(2),
        "step_3_fire_safety": step_payloads.get(3),
        "step_4_claims_ledger": step_payloads.get(4),
    }

    clauses_block = "\n\n".join(
        f"--- CLAUSE {c['clause_id']} ({c['category']} | Tier: {c['irdai_product_tier']} | Source: {c['source_document']}) ---\n"
        f"{c['excerpt']}"
        for c in retrieved_clauses
    )

    snippets_block = (
        "\n\n".join(
            f"--- CLIENT DOC Step {s['step_number']} ({s['source_document']}) ---\n{s['excerpt']}"
            for s in client_snippets
        )
        if client_snippets
        else "No uploaded PDF snippets indexed (manual/skipped steps only)."
    )

    return (
        "You are an expert Indian Commercial Property & Casualty (P&C) Underwriting Copilot (Omni Risk).\n"
        "Evaluate the applicant's normalized 4-step Indian risk profile STRICTLY against the retrieved corporate "
        "underwriting clauses and client document evidence below.\n\n"
        "STRICT RULES:\n"
        "1. Use ONLY Indian P&C frameworks (IRDAI BSUS/BLUS/SFSP/IAR, INR Lakhs/Crores, 15% underinsurance, "
        "NBC Part 4, State Fire NOC, CEA Electrical Audit, BIS IS 1893 Seismic Zones, STFI, RSMD).\n"
        "2. Do NOT invent external clauses. Every `guideline_breaches[].clause_id` MUST exactly match one of the "
        "retrieved clause IDs listed below (e.g., 'CL-4.2').\n"
        "3. Compare exact numbers (e.g., roof age vs 25-year limit, underinsurance % vs 15%, prior claims vs 3-year threshold, "
        "Fire NOC expiry status, sprinkler presence in NBC Group J / G-2, STFI flood proximity).\n"
        "4. Respect skipped/unverified status flags (`valuation_status: UNVERIFIED`, `structural_docs: SKIPPED`, "
        "`fire_noc_status: MISSING`, `claims_history: UNVERIFIED`) and include appropriate binding conditions and deductibles.\n"
        "5. Risk Tier semantics:\n"
        "   - 'Low': Clean risk, valid Fire NOC, compliant roof/sprinklers, 0 major breaches, no skipped steps.\n"
        "   - 'Moderate': Manageable baseline risk (e.g., minor single claim, non-sprinklered G-2 with valid NOC) needing standard endorsements.\n"
        "   - 'High': Conditional approval required — expired/missing Fire NOC, roof age > 25 yrs, >15% underinsurance, or >1 fire/water claim without sprinklers.\n"
        "   - 'Decline': Unacceptable hazard (e.g., NBC Group J hazardous chemical godown lacking sprinklers in High STFI floodplain, or roof >35 yrs + severe unresolved claims).\n\n"
        f"APPLICANT PROFILE JSON:\n{json.dumps(profile_summary, indent=2)}\n\n"
        f"RETRIEVED INDIAN UNDERWRITING CLAUSES (`global_indian_pc_rules`):\n{clauses_block}\n\n"
        f"RETRIEVED CLIENT DOCUMENT SNIPPETS (`client_documents`):\n{snippets_block}\n"
    )


@traceable(run_type="chain", name="omni_risk_rag_pipeline")
def _execute_rag_pipeline(
    client_id: str,
    client_name: str,
    step_payloads: dict[int, dict[str, Any]],
    vs: DualNamespaceVectorStore,
    llm_override: Any | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], _LLMIndianRiskDraft]:
    queries = build_targeted_queries(step_payloads)
    retrieved_clauses = vs.query_global_rules(queries["global_rules"], top_k=3, max_total=12)
    if not retrieved_clauses:
        raise RuntimeError(
            "No underwriting clauses retrieved from 'global_indian_pc_rules'. "
            "Ensure the Indian P&C Underwriting Manual has been ingested into ChromaDB."
        )
    client_snippets = vs.query_client_documents(
        client_id=client_id,
        queries=queries["client_docs"],
        top_k=2,
        max_total=8,
    )

    from app.services.llm_client import invoke_structured_with_fallback

    prompt = _build_llm_prompt(client_name, step_payloads, retrieved_clauses, client_snippets)
    draft: _LLMIndianRiskDraft = invoke_structured_with_fallback(
        _LLMIndianRiskDraft,
        prompt,
        llm_override=llm_override,
    )
    return retrieved_clauses, client_snippets, draft


def run_client_risk_assessment(
    db: Session,
    client: Client,
    vector_store: DualNamespaceVectorStore | None = None,
    llm_override: Any | None = None,
) -> IndianRiskBrief:
    """Execute the fast (<10s) split-pipeline assessment from pre-extracted SQLite JSONs."""
    start_ts = time.perf_counter()
    vs = vector_store or get_vector_store()

    # Read pre-extracted Step 1-4 payloads from SQLite (zero PDF I/O)
    rows = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id)
        .order_by(ClientStepData.step_number)
        .all()
    )
    step_map: dict[int, ClientStepData] = {row.step_number: row for row in rows}
    if 1 not in step_map or not step_map[1].extracted_json:
        raise ValueError("Step 1 (Business & Valuation) must be uploaded or manually entered before running risk assessment.")

    step_payloads: dict[int, dict[str, Any]] = {}
    for step_num in (1, 2, 3, 4):
        row = step_map.get(step_num)
        if row and row.extracted_json:
            step_payloads[step_num] = dict(row.extracted_json)
        else:
            # Normalize pending Steps 2-4 cleanly using skipped defaults
            step_payloads[step_num] = build_skipped_step_payload(step_num)

    # Layer 4 & 5: Traced Dual-Namespace Retrieval + Single-Agent Synthesis
    retrieved_clauses, client_snippets, draft = _execute_rag_pipeline(
        client_id=client.id,
        client_name=client.display_name,
        step_payloads=step_payloads,
        vs=vs,
        llm_override=llm_override,
    )

    elapsed_ms = max(1, int((time.perf_counter() - start_ts) * 1000))

    brief = IndianRiskBrief(
        recommended_irdai_product=draft.recommended_irdai_product,
        overall_risk_tier=draft.overall_risk_tier,
        skipped_documents=list(draft.skipped_documents),
        key_risk_indicators=list(draft.key_risk_indicators),
        guideline_breaches=[
            GuidelineBreach(
                clause_id=b.clause_id,
                policy_limit=b.policy_limit,
                client_actual_value=b.client_actual_value,
                source_document=b.source_document,
                severity=b.severity,
            )
            for b in draft.guideline_breaches
        ],
        mandatory_endorsements=list(draft.mandatory_endorsements),
        conditional_binding_requirements=list(draft.conditional_binding_requirements),
        applicable_deductible_inr=draft.applicable_deductible_inr,
        executive_summary=draft.executive_summary,
        retrieved_evidence=[
            RetrievedClauseEvidence(
                clause_id=c["clause_id"],
                category=c["category"],
                irdai_product_tier=c["irdai_product_tier"],
                effective_date=c.get("effective_date", ""),
                excerpt=c["excerpt"],
                source_document=c["source_document"],
            )
            for c in retrieved_clauses
        ],
        client_evidence_snippets=[
            ClientDocumentSnippet(
                step_number=s["step_number"],
                source_document=s["source_document"],
                excerpt=s["excerpt"],
            )
            for s in client_snippets
        ],
        execution_time_ms=elapsed_ms,
    )

    brief = apply_deterministic_guards(brief, step_payloads, retrieved_clauses)

    # Persist AssessmentAudit row
    audit = AssessmentAudit(
        client_id=client.id,
        underwriter_id=client.underwriter_id,
        overall_risk_tier=brief.overall_risk_tier,
        recommended_irdai_product=brief.recommended_irdai_product,
        brief_json=brief.model_dump(mode="json"),
        execution_time_ms=brief.execution_time_ms or elapsed_ms,
    )
    db.add(audit)
    db.commit()

    return brief
