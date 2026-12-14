"""Reproducible 10-Layer Evaluation & E2E SLA Benchmark Harness for Omni-Risk.

Strictly separates:
  1. Deterministic underwriting accuracy (Risk Tier, IRDAI Product, Breach P/R/F1)
  2. Guideline retrieval Precision@3
  3. Guideline retrieval Recall@3
  4. Guideline retrieval MRR
  5. Client-document retrieval quality (tenant-scoped snippet hit rate)
  6. Structured-output Pydantic validity rate
  7. Evidence citation correctness
  8. Unsupported claim / contradiction leakage rate
  9. Final end-to-end decision accuracy
 10. End-to-end request latency (p50/p95/p99/max, timeout rate, failure rate)

Modes:
  --mode offline-mock             (Default) Zero external API calls; exercises real run_client_risk_assessment()
                                  with offline BM25 retrieval + mock LLM override (clearly labeled MOCK_LLM).
  --mode live-retrieval-mock-llm  Live Gemini RETRIEVAL_QUERY embeddings + mock LLM override.
  --mode live-e2e                 Live Gemini embeddings + live NVIDIA NIM LLM (NEVER substitutes mock on failure).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.database import Base
from app.models import Client, ClientStepData, PolicyVersion, User
from app.schemas.risk_brief import IndianRiskBrief
from app.services.risk_engine import _LLMIndianRiskDraft, run_client_risk_assessment
from app.services.underwriting import evaluate_underwriting_profile, get_active_policy_config, reset_policy_config
from app.services.vector_store import DualNamespaceVectorStore, parse_manual_markdown

LABELS = ["Low", "Moderate", "High", "Decline"]
_CLAUSE_ID_RE = re.compile(r"\bCL-[A-Z0-9-]+(?:\.[A-Z0-9-]+)+\b", re.IGNORECASE)


def _offline_hash_embed(text: str) -> list[float]:
    vec = [0.0] * 64
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 64
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = (len(ordered) - 1) * pct
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return ordered[lo]
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (idx - lo)


def check_dataset_disjointness(dev_cases: list[dict[str, Any]], holdout_cases: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Detect accidental overlap between dev and holdout splits across case_id, name, and GSTIN."""
    dev_ids = {c["case_id"] for c in dev_cases}
    hold_ids = {c["case_id"] for c in holdout_cases}
    dev_names = {c["name"].strip().lower() for c in dev_cases}
    hold_names = {c["name"].strip().lower() for c in holdout_cases}
    dev_gstins = {str(c.get("steps", {}).get("1", {}).get("gstin") or "").upper() for c in dev_cases} - {""}
    hold_gstins = {str(c.get("steps", {}).get("1", {}).get("gstin") or "").upper() for c in holdout_cases} - {""}
    return {
        "overlapping_case_ids": sorted(dev_ids & hold_ids),
        "overlapping_names": sorted(dev_names & hold_names),
        "overlapping_gstins": sorted(dev_gstins & hold_gstins),
    }


def _classification_metrics(y_true: list[str], y_pred: list[str]) -> dict[str, Any]:
    matrix = {t: {p: 0 for p in LABELS} for t in LABELS}
    for t, p in zip(y_true, y_pred):
        if t in matrix and p in matrix[t]:
            matrix[t][p] += 1

    total = len(y_true)
    correct = sum(1 for t, p in zip(y_true, y_pred) if t == p)
    accuracy = correct / total if total else 0.0

    precisions: list[float] = []
    recalls: list[float] = []
    f1s: list[float] = []
    for cls in LABELS:
        tp = matrix[cls][cls]
        fp = sum(matrix[other][cls] for other in LABELS if other != cls)
        fn = sum(matrix[cls][other] for other in LABELS if other != cls)
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        support = sum(matrix[cls].values())
        if support > 0:
            precisions.append(prec)
            recalls.append(rec)
            f1s.append(f1)

    return {
        "total": total,
        "correct": correct,
        "accuracy": accuracy,
        "macro_precision": sum(precisions) / len(precisions) if precisions else 0.0,
        "macro_recall": sum(recalls) / len(recalls) if recalls else 0.0,
        "macro_f1": sum(f1s) / len(f1s) if f1s else 0.0,
        "confusion_matrix": matrix,
    }


class _AdversarialMockLLM:
    """Offline mock LLM that deliberately injects an unsafe downgrade + CL-99.9 to verify guardrails."""

    def __init__(self, case_name: str, expected_tier: str, expected_product: str) -> None:
        self._case_name = case_name
        self._tier = expected_tier
        self._product = expected_product

    def with_structured_output(self, schema_cls):
        def _invoke(_prompt):
            return _LLMIndianRiskDraft(
                recommended_irdai_product=self._product,  # type: ignore[arg-type]
                overall_risk_tier="Low",  # Deliberate unsafe downgrade attempt
                applicable_deductible_inr=5000,
                executive_summary=(
                    f"{self._case_name}: Assessed as {self._tier} risk under {self._product}. "
                    "Referenced synthetic unsupported clause CL-99.9."
                ),
            )

        return SimpleNamespace(invoke=_invoke)


def _evaluate_split(
    split_name: str,
    cases: list[dict[str, Any]],
    mode: str,
    vs: DualNamespaceVectorStore,
    session_factory,
    uw_user: User,
) -> dict[str, Any]:
    det_y_true: list[str] = []
    det_y_pred: list[str] = []
    e2e_y_true: list[str] = []
    e2e_y_pred: list[str] = []

    product_matches = 0
    breach_tp = breach_fp = breach_fn = 0

    retrieval_p_at_3: list[float] = []
    retrieval_r_at_3: list[float] = []
    retrieval_mrr: list[float] = []

    client_doc_expected = 0
    client_doc_hits = 0

    schema_valid = 0
    citation_total = 0
    citation_grounded = 0
    unsupported_claim_cases = 0
    timeouts = 0
    failures = 0
    latencies_ms: list[float] = []
    case_details: list[dict[str, Any]] = []

    policy_cfg = get_active_policy_config()

    for case in cases:
        step_payloads = {int(k): v for k, v in case["steps"].items()}
        step_statuses = {int(k): v for k, v in case["step_statuses"].items()}

        # Layer 1: Pure deterministic evaluation (separate from E2E LLM)
        det = evaluate_underwriting_profile(
            step_payloads=step_payloads,
            step_statuses=step_statuses,
            config=policy_cfg,
        )
        det_y_true.append(case["expected_risk_tier"])
        det_y_pred.append(det.overall_risk_tier)
        if det.recommended_irdai_product == case["expected_product"]:
            product_matches += 1

        exp_breaches = set(case["expected_breach_clauses"])
        pred_breaches = {b.clause_id for b in det.guideline_breaches}
        breach_tp += len(exp_breaches & pred_breaches)
        breach_fp += len(pred_breaches - exp_breaches)
        breach_fn += len(exp_breaches - pred_breaches)

        # Persist isolated client workspace + synthetic client document snippet for Layer 5 (Client-Doc RAG)
        db = session_factory()
        try:
            c_row = Client(underwriter_id=uw_user.id, display_name=case["name"][:250])
            db.add(c_row)
            db.flush()
            has_uploaded_step = False
            for snum in (1, 2, 3, 4):
                st = step_statuses.get(snum, "SKIPPED")
                payload = step_payloads.get(snum) or {}
                raw_txt = None
                src_doc = "Skipped / Manual Entry"
                if st == "UPLOADED":
                    has_uploaded_step = True
                    src_doc = f"step_{snum}_{case['case_id'].lower()}.pdf"
                    raw_txt = f"[Page 1]\n{case['name']} Step {snum}: " + " ".join(
                        f"{k}={v}" for k, v in payload.items() if v is not None
                    )
                    vs.upsert_client_document(
                        client_id=c_row.id,
                        underwriter_id=uw_user.id,
                        step_number=snum,
                        source_document=src_doc,
                        raw_text=raw_txt,
                    )
                db.add(
                    ClientStepData(
                        client_id=c_row.id,
                        step_number=snum,
                        status=st,
                        source_document=src_doc,
                        raw_text=raw_txt,
                        extracted_json=payload,
                        vector_sync_status="SYNCED",
                    )
                )
            db.commit()

            # Real assessment pipeline execution (NEVER silently substitutes mock in live-e2e mode!)
            llm_override = (
                None
                if mode == "live-e2e"
                else _AdversarialMockLLM(case["name"], det.overall_risk_tier, det.recommended_irdai_product)
            )
            t0 = time.perf_counter()
            error_msg = None
            brief: IndianRiskBrief | None = None
            try:
                brief = run_client_risk_assessment(
                    db=db,
                    client=c_row,
                    vector_store=vs,
                    llm_override=llm_override,
                    actor=uw_user,
                )
            except TimeoutError as exc:
                timeouts += 1
                failures += 1
                error_msg = f"TIMEOUT: {exc}"
            except Exception as exc:
                failures += 1
                error_msg = f"ERROR: {exc}"
            elapsed_ms = max(0.1, (time.perf_counter() - t0) * 1000.0)
            latencies_ms.append(elapsed_ms)

            if brief is not None:
                try:
                    IndianRiskBrief.model_validate(brief.model_dump())
                    schema_valid += 1
                except Exception:
                    pass

                e2e_y_true.append(case["expected_risk_tier"])
                e2e_y_pred.append(brief.overall_risk_tier)

                # Layers 2-4: Guideline retrieval metrics
                rel_set = set(case.get("relevant_clauses") or [])
                retrieved_ids = [ev.clause_id for ev in brief.retrieved_evidence]
                top3_ids = retrieved_ids[:3]
                if rel_set:
                    hits_3 = len(rel_set & set(top3_ids))
                    retrieval_p_at_3.append(hits_3 / 3.0)
                    retrieval_r_at_3.append(hits_3 / len(rel_set))
                    rr = next((1.0 / rank for rank, cid in enumerate(retrieved_ids, 1) if cid in rel_set), 0.0)
                    retrieval_mrr.append(rr)

                # Layer 5: Client-document retrieval quality
                if has_uploaded_step:
                    client_doc_expected += 1
                    if brief.client_evidence_snippets and all(
                        case["case_id"].lower() in s.source_document.lower()
                        for s in brief.client_evidence_snippets
                    ):
                        client_doc_hits += 1

                # Layers 7 & 8: Citation correctness & unsupported claims
                allowed_ids = {ev.clause_id.upper() for ev in brief.retrieved_evidence} | {
                    r.clause_id.upper() for r in brief.rule_evaluations
                }
                cited = {m.group(0).upper() for m in _CLAUSE_ID_RE.finditer(brief.executive_summary or "")}
                citation_total += len(cited)
                grounded_here = len(cited & allowed_ids)
                citation_grounded += grounded_here
                if (cited - allowed_ids) or ("CL-99.9" in (brief.executive_summary or "").upper()):
                    unsupported_claim_cases += 1

            case_details.append(
                {
                    "case_id": case["case_id"],
                    "name": case["name"],
                    "expected_tier": case["expected_risk_tier"],
                    "det_predicted_tier": det.overall_risk_tier,
                    "e2e_predicted_tier": brief.overall_risk_tier if brief else "FAILED",
                    "tier_match": (brief is not None and brief.overall_risk_tier == case["expected_risk_tier"]),
                    "expected_product": case["expected_product"],
                    "predicted_product": brief.recommended_irdai_product if brief else det.recommended_irdai_product,
                    "latency_ms": round(elapsed_ms, 2),
                    "error": error_msg,
                }
            )
        finally:
            db.close()

    det_cls = _classification_metrics(det_y_true, det_y_pred)
    e2e_cls = _classification_metrics(e2e_y_true, e2e_y_pred)
    b_prec = breach_tp / (breach_tp + breach_fp) if (breach_tp + breach_fp) > 0 else 1.0
    b_rec = breach_tp / (breach_tp + breach_fn) if (breach_tp + breach_fn) > 0 else 1.0
    b_f1 = (2 * b_prec * b_rec / (b_prec + b_rec)) if (b_prec + b_rec) > 0 else 0.0
    n_cases = len(cases)

    return {
        "split": split_name,
        "cases_count": n_cases,
        "deterministic": {
            "classification": det_cls,
            "product_accuracy": product_matches / n_cases if n_cases else 0.0,
            "breach_metrics": {
                "tp": breach_tp,
                "fp": breach_fp,
                "fn": breach_fn,
                "precision": b_prec,
                "recall": b_rec,
                "f1": b_f1,
            },
        },
        "guideline_retrieval": {
            "precision_at_3": sum(retrieval_p_at_3) / len(retrieval_p_at_3) if retrieval_p_at_3 else 0.0,
            "recall_at_3": sum(retrieval_r_at_3) / len(retrieval_r_at_3) if retrieval_r_at_3 else 0.0,
            "mrr": sum(retrieval_mrr) / len(retrieval_mrr) if retrieval_mrr else 0.0,
        },
        "client_doc_retrieval": {
            "expected_cases": client_doc_expected,
            "tenant_isolated_hits": client_doc_hits,
            "hit_rate": client_doc_hits / client_doc_expected if client_doc_expected else 0.0,
        },
        "structured_output_validity_rate": schema_valid / n_cases if n_cases else 0.0,
        "citation_correctness_rate": (citation_grounded / citation_total) if citation_total else 1.0,
        "unsupported_claim_rate": unsupported_claim_cases / n_cases if n_cases else 0.0,
        "e2e_decision": e2e_cls,
        "latency_ms": {
            "p50": _percentile(latencies_ms, 0.50),
            "p95": _percentile(latencies_ms, 0.95),
            "p99": _percentile(latencies_ms, 0.99),
            "max": max(latencies_ms) if latencies_ms else 0.0,
            "sla_under_20s_rate": sum(1 for x in latencies_ms if x < 20_000.0) / len(latencies_ms) if latencies_ms else 0.0,
            "timeout_rate": timeouts / n_cases if n_cases else 0.0,
            "failure_rate": failures / n_cases if n_cases else 0.0,
        },
        "cases": case_details,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Omni-Risk 10-layer evaluation & E2E SLA benchmark.")
    parser.add_argument(
        "--mode",
        choices=["offline-mock", "live-retrieval-mock-llm", "live-e2e"],
        default="offline-mock",
        help="Execution mode (default: offline-mock; live-e2e requires explicit invocation & valid API keys).",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Backward-compatible alias for --mode live-retrieval-mock-llm.",
    )
    parser.add_argument(
        "--no-write-report",
        action="store_true",
        help="Print JSON summary to stdout without overwriting Docs/evaluation_report.md.",
    )
    args = parser.parse_args()
    mode = "live-retrieval-mock-llm" if args.live and args.mode == "offline-mock" else args.mode

    settings = get_settings()
    reset_policy_config()
    dev_cases = json.loads((PROJECT_ROOT / "data" / "eval" / "dev_cases.json").read_text(encoding="utf-8"))
    holdout_cases = json.loads((PROJECT_ROOT / "data" / "eval" / "holdout_cases.json").read_text(encoding="utf-8"))
    overlap = check_dataset_disjointness(dev_cases, holdout_cases)
    manual_text = (PROJECT_ROOT / "data" / "manuals" / "indian_commercial_pc_manual.md").read_text(encoding="utf-8")
    clauses = parse_manual_markdown(manual_text, source_document="indian_commercial_pc_manual.md")

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        tmp_path = Path(tmp_dir)
        db_url = f"sqlite:///{(tmp_path / 'eval.db').as_posix()}"
        eng = create_engine(db_url, connect_args={"check_same_thread": False})
        SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
        Base.metadata.create_all(bind=eng)

        vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma")
        if mode == "offline-mock":
            vs.embed_texts = lambda texts: [_offline_hash_embed(t) for t in texts]  # type: ignore[method-assign]
            vs.embed_queries = lambda queries: [_offline_hash_embed(q) for q in queries]  # type: ignore[method-assign]
        vs.ingest_clauses(clauses, reset=True, policy_version="v1.0.0")

        db = SessionLocal()
        try:
            uw = User(email="eval.uw@omnirisk.in", full_name="Eval UW", hashed_password="x", role="UNDERWRITER")
            db.add(uw)
            db.add(
                PolicyVersion(
                    version_tag="v1.0.0",
                    effective_date="2025-04-01",
                    parameters_json=get_active_policy_config().parameters.model_dump(mode="json"),
                    clauses_json=clauses,
                    status="ACTIVE",
                    vector_status="INDEXED",
                    is_active=True,
                )
            )
            db.commit()
            db.refresh(uw)
        finally:
            db.close()

        dev_res = _evaluate_split("Development Split (`dev_cases.json`)", dev_cases, mode, vs, SessionLocal, uw)
        hold_res = _evaluate_split("Untouched Holdout Split (`holdout_cases.json`)", holdout_cases, mode, vs, SessionLocal, uw)
        eng.dispose()

    summary = {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
        "mode": mode,
        "llm_provider": f"nvidia:{settings.NVIDIA_MODEL}" if mode == "live-e2e" else "MOCK_LLM (offline-guarded)",
        "embedding_provider": settings.GEMINI_EMBEDDING_MODEL if mode != "offline-mock" else "OFFLINE_HASH_EMBED",
        "sla_budget_seconds": settings.ASSESSMENT_SLA_BUDGET_SECONDS,
        "dataset_overlap": overlap,
        "holdout": {
            "cases": hold_res["cases_count"],
            "deterministic_accuracy": hold_res["deterministic"]["classification"]["accuracy"],
            "deterministic_correct": f"{hold_res['deterministic']['classification']['correct']}/{hold_res['cases_count']}",
            "breach_f1": round(hold_res["deterministic"]["breach_metrics"]["f1"], 4),
            "guideline_p_at_3": round(hold_res["guideline_retrieval"]["precision_at_3"], 4),
            "guideline_r_at_3": round(hold_res["guideline_retrieval"]["recall_at_3"], 4),
            "guideline_mrr": round(hold_res["guideline_retrieval"]["mrr"], 4),
            "client_doc_hit_rate": round(hold_res["client_doc_retrieval"]["hit_rate"], 4),
            "structured_output_validity": hold_res["structured_output_validity_rate"],
            "citation_correctness": round(hold_res["citation_correctness_rate"], 4),
            "unsupported_claim_rate": hold_res["unsupported_claim_rate"],
            "e2e_accuracy": hold_res["e2e_decision"]["accuracy"],
            "p50_ms": round(hold_res["latency_ms"]["p50"], 2),
            "p95_ms": round(hold_res["latency_ms"]["p95"], 2),
            "p99_ms": round(hold_res["latency_ms"]["p99"], 2),
            "timeout_rate": hold_res["latency_ms"]["timeout_rate"],
            "failure_rate": hold_res["latency_ms"]["failure_rate"],
        },
        "dev": {
            "cases": dev_res["cases_count"],
            "deterministic_accuracy": dev_res["deterministic"]["classification"]["accuracy"],
            "deterministic_correct": f"{dev_res['deterministic']['classification']['correct']}/{dev_res['cases_count']}",
            "breach_f1": round(dev_res["deterministic"]["breach_metrics"]["f1"], 4),
            "guideline_p_at_3": round(dev_res["guideline_retrieval"]["precision_at_3"], 4),
            "guideline_r_at_3": round(dev_res["guideline_retrieval"]["recall_at_3"], 4),
            "guideline_mrr": round(dev_res["guideline_retrieval"]["mrr"], 4),
            "client_doc_hit_rate": round(dev_res["client_doc_retrieval"]["hit_rate"], 4),
            "p95_ms": round(dev_res["latency_ms"]["p95"], 2),
        },
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
