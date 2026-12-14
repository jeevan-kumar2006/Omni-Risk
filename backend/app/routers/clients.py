"""Underwriter client workspace, 4-step PDF upload/skip, and risk assessment endpoints."""

from __future__ import annotations

import inspect
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, get_owned_client, require_admin
from app.config import get_settings
from app.database import get_db
from app.models import (
    AssessmentAudit,
    BindingCondition,
    Client,
    ClientStepData,
    DocumentArtifact,
    UnderwriterSubmission,
    User,
    WalletLedger,
    _generate_file_id,
)
from app.schemas.risk_brief import IndianRiskBrief
from app.schemas.submissions import (
    MySubmissionsResponse,
    PortfolioBreachItem,
    PortfolioConditionItem,
    SubmissionCreateRequest,
    UnderwriterSubmissionOut,
    UnderwriterWalletOut,
    WalletTransactionOut,
)
from app.schemas.support import AnalyticsSummaryResponse, BreachRankItem, DailyActivityPoint
from app.schemas.steps import (
    AssessmentComparisonResponse,
    AssessmentHistoryItem,
    BindingConditionOut,
    BindingConditionUpdateRequest,
    ClientCreateRequest,
    ClientDetailResponse,
    ClientSummaryResponse,
    ClientUpdateRequest,
    ExtractionMetadata,
    JsonProfileImportRequest,
    JsonProfileImportResponse,
    StepPatchRequest,
    StepReviewRequest,
    StepSkipRequest,
    StepStateResponse,
    WhatIfRequest,
)
from app.services.pdf_parser import (
    PDFProcessingError,
    build_skipped_step_payload,
    extract_pdf_with_metadata,
    normalize_json_profile,
    parse_step_pdf_with_metadata,
    sanitize_filename,
    validate_step_patch,
)
from app.services.pdf_exporter import generate_underwriting_report_pdf
from app.services.risk_engine import run_client_risk_assessment, run_what_if_assessment
from app.services.vector_store import get_vector_store, parse_manual_markdown

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/clients", tags=["Clients & Risk Assessment"])
FLAT_SUBMISSION_COMMISSION_INR = 1000


def _validate_step_number(step_number: int) -> None:
    if step_number not in (1, 2, 3, 4):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="step_number must be between 1 and 4.",
        )


def _generate_unique_file_id(db: Session) -> str:
    """Generate a guaranteed-unique 15-digit numeric File ID across existing clients."""
    for _ in range(25):
        candidate = _generate_file_id()
        exists = db.query(Client.id).filter(Client.file_id == candidate).first()
        if not exists:
            return candidate
    raise RuntimeError("Failed to allocate unique 15-digit File ID.")


def _serialize_client_detail(db: Session, client: Client) -> ClientDetailResponse:
    rows = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id)
        .order_by(ClientStepData.step_number)
        .all()
    )
    row_by_num = {r.step_number: r for r in rows}
    steps: dict[str, StepStateResponse] = {}
    for num in (1, 2, 3, 4):
        row = row_by_num.get(num)
        if row:
            steps[str(num)] = StepStateResponse(
                step_number=num,
                status=row.status,  # type: ignore[arg-type]
                source_document=row.source_document,
                extracted_json=row.extracted_json,
                extraction_metadata=row.extraction_metadata,
                vector_sync_status=row.vector_sync_status,
                updated_at=row.updated_at,
            )
        else:
            steps[str(num)] = StepStateResponse(step_number=num, status="PENDING")

    latest_audit = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id == client.id)
        .order_by(AssessmentAudit.created_at.desc())
        .first()
    )
    owner = db.query(User).filter(User.id == client.underwriter_id).first()
    return ClientDetailResponse(
        id=client.id,
        file_id=client.file_id,
        underwriter_id=client.underwriter_id,
        underwriter_name=owner.full_name if owner else None,
        underwriter_email=owner.email if owner else None,
        display_name=client.display_name,
        slug=client.slug,
        created_at=client.created_at,
        updated_at=client.updated_at,
        steps=steps,
        latest_assessment=latest_audit.brief_json if latest_audit else None,
    )


@router.get("", response_model=list[ClientSummaryResponse])
def list_clients(
    response: Response,
    q: str | None = Query(default=None, description="Search by 15-digit File ID or client name"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ClientSummaryResponse]:
    base_query = db.query(Client)
    if current_user.role != "ADMIN":
        base_query = base_query.filter(Client.underwriter_id == current_user.id)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        base_query = base_query.filter(
            or_(
                Client.file_id.ilike(needle),
                Client.display_name.ilike(needle),
                Client.slug.ilike(needle),
            )
        )

    total = base_query.count()
    response.headers["X-Total-Count"] = str(total)
    clients = base_query.order_by(Client.created_at.asc()).offset(offset).limit(limit).all()
    if not clients:
        return []

    client_ids = [c.id for c in clients]
    uw_ids = list({c.underwriter_id for c in clients})
    uw_map = {u.id: u for u in db.query(User).filter(User.id.in_(uw_ids)).all()} if uw_ids else {}
    step_rows = db.query(ClientStepData).filter(ClientStepData.client_id.in_(client_ids)).all()
    steps_by_client: dict[str, list[ClientStepData]] = {}
    for row in step_rows:
        steps_by_client.setdefault(row.client_id, []).append(row)

    audit_rows = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id.in_(client_ids))
        .order_by(AssessmentAudit.created_at.desc())
        .all()
    )
    latest_audit_by_client: dict[str, AssessmentAudit] = {}
    for audit in audit_rows:
        if audit.client_id not in latest_audit_by_client:
            latest_audit_by_client[audit.client_id] = audit

    summaries: list[ClientSummaryResponse] = []
    for c in clients:
        c_steps = steps_by_client.get(c.id, [])
        completed = sum(1 for s in c_steps if s.status in {"UPLOADED", "MANUAL", "SKIPPED"})
        skipped = sum(1 for s in c_steps if s.status == "SKIPPED")
        latest_audit = latest_audit_by_client.get(c.id)
        owner = uw_map.get(c.underwriter_id)
        summaries.append(
            ClientSummaryResponse(
                id=c.id,
                file_id=c.file_id,
                underwriter_id=c.underwriter_id,
                underwriter_name=owner.full_name if owner else None,
                underwriter_email=owner.email if owner else None,
                display_name=c.display_name,
                slug=c.slug,
                completed_steps=completed,
                skipped_steps=skipped,
                latest_risk_tier=latest_audit.overall_risk_tier if latest_audit else None,
                latest_irdai_product=latest_audit.recommended_irdai_product if latest_audit else None,
                latest_execution_time_ms=latest_audit.execution_time_ms if latest_audit else None,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
        )
    return summaries


_CLAUSE_LABELS: dict[str, str] = {
    "CL-1.1": "IRDAI Product Tier Classification",
    "CL-1.2": "Underinsurance Margin Check",
    "CL-2.1": "State Fire NOC Compliance",
    "CL-2.2": "Sprinkler & Hydrant Mandates",
    "CL-2.3": "CEA Electrical Safety Audit",
    "CL-3.1": "NBC Part 4 Occupancy Hazard",
    "CL-3.2": "Hazardous Storage Segregation",
    "CL-4.1": "Building Structural Integrity",
    "CL-4.2": "Roof Construction & Age Limit",
    "CL-4.3": "Floor Area & Fire Compartmentation",
    "CL-5.1": "Prior Claims Frequency & Loss Ratio",
    "CL-5.2": "BIS Seismic Zone Exposure",
    "CL-6.1": "STFI Flood & Inundation Proximity",
    "CL-7.1": "Mandatory Documentation Completeness",
}


def _to_utc_date(dt: datetime | None):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).date()
    return dt.astimezone(timezone.utc).date()


@router.get("/analytics/summary", response_model=AnalyticsSummaryResponse)
def get_analytics_summary(
    range_days: int = Query(default=7, ge=1, le=90),
    client_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AnalyticsSummaryResponse:
    client_query = db.query(Client)
    if current_user.role != "ADMIN":
        client_query = client_query.filter(Client.underwriter_id == current_user.id)
    all_clients = client_query.all()

    if client_id:
        scoped_clients = [c for c in all_clients if c.id == client_id]
        if not scoped_clients:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    else:
        scoped_clients = all_clients

    all_client_ids = [c.id for c in all_clients]
    scoped_client_ids = [c.id for c in scoped_clients]

    step_rows = (
        db.query(ClientStepData).filter(ClientStepData.client_id.in_(all_client_ids)).all()
        if all_client_ids
        else []
    )
    audit_rows_all = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id.in_(all_client_ids))
        .order_by(AssessmentAudit.created_at.desc())
        .all()
        if all_client_ids
        else []
    )
    audit_rows_scoped = [a for a in audit_rows_all if a.client_id in set(scoped_client_ids)]
    condition_rows = (
        db.query(BindingCondition).filter(BindingCondition.client_id.in_(all_client_ids)).all()
        if all_client_ids
        else []
    )

    latest_by_client: dict[str, AssessmentAudit] = {}
    for a in audit_rows_all:
        if a.client_id not in latest_by_client:
            latest_by_client[a.client_id] = a

    total_clients = len(all_clients)
    assessed_clients = len(latest_by_client)
    pending_clients = max(0, total_clients - assessed_clients)

    try:
        active_rules_count = max(19, get_vector_store().global_count())
    except Exception:
        active_rules_count = 19

    # Rule Evaluation metrics over scoped assessments
    runs_audited = len(audit_rows_scoped)
    pass_count = 0
    conditional_count = 0
    breach_count = 0
    clean_runs = 0
    bindable_runs = 0
    breach_counter: dict[str, dict[str, Any]] = {}

    for audit in audit_rows_scoped:
        brief = audit.brief_json or {}
        evals = brief.get("rule_evaluations") or []
        breaches = brief.get("guideline_breaches") or []
        if len(breaches) == 0:
            clean_runs += 1
        if audit.overall_risk_tier in ("Low", "Moderate"):
            bindable_runs += 1

        if evals:
            for ev in evals:
                st = str(ev.get("status", "")).upper()
                if st == "PASS":
                    pass_count += 1
                elif st == "BREACH":
                    breach_count += 1
                elif st in ("UNKNOWN", "INSUFFICIENT_EVIDENCE"):
                    conditional_count += 1
        else:
            # Fallback if older audit has no rule_evaluations array
            b_len = len(breaches)
            breach_count += b_len
            pass_count += max(0, 19 - b_len)

        for br in breaches:
            cid = str(br.get("clause_id", "UNKNOWN")).upper()
            sev = str(br.get("severity", "Major"))
            if cid not in breach_counter:
                breach_counter[cid] = {
                    "clause_id": cid,
                    "label": _CLAUSE_LABELS.get(cid, f"Clause {cid} Breach"),
                    "count": 0,
                    "severity": sev,
                }
            breach_counter[cid]["count"] += 1

    rules_evaluated = pass_count + conditional_count + breach_count
    denom = max(1, rules_evaluated)
    outcome_pass_pct = round((pass_count / denom) * 100.0, 1) if rules_evaluated else 0.0
    outcome_conditional_pct = round((conditional_count / denom) * 100.0, 1) if rules_evaluated else 0.0
    outcome_breach_pct = round((breach_count / denom) * 100.0, 1) if rules_evaluated else 0.0
    compliance_score_pct = (
        round(((pass_count + 0.5 * conditional_count) / denom) * 100.0, 1) if rules_evaluated else 0.0
    )
    clean_pass_rate_pct = round((clean_runs / runs_audited) * 100.0, 1) if runs_audited else 0.0
    bindable_rate_pct = round((bindable_runs / runs_audited) * 100.0, 1) if runs_audited else 0.0

    total_breach_hits = sum(item["count"] for item in breach_counter.values())
    top_breaches = [
        BreachRankItem(
            clause_id=item["clause_id"],
            label=item["label"],
            count=item["count"],
            share_pct=round((item["count"] / max(1, total_breach_hits)) * 100.0, 1),
            severity=item["severity"],
        )
        for item in sorted(breach_counter.values(), key=lambda x: (-x["count"], x["clause_id"]))[:8]
    ]

    # Profile & Underwriter Activity metrics (always portfolio-wide for the user)
    today = datetime.now(timezone.utc).date()
    seven_days_ago = today - timedelta(days=6)
    assessments_this_week = sum(
        1 for a in audit_rows_all if (_to_utc_date(a.created_at) or today) >= seven_days_ago
    )
    completion_pct = round((assessed_clients / total_clients) * 100.0, 1) if total_clients else 0.0
    high_risk_or_decline = sum(
        1 for a in latest_by_client.values() if a.overall_risk_tier in ("High", "Decline")
    )
    pending_reviews_count = pending_clients + high_risk_or_decline
    onboarding_steps_completed = sum(1 for s in step_rows if s.status != "PENDING")
    onboarding_steps_total = max(total_clients * 4, len(step_rows))
    conditions_total = len(condition_rows)
    conditions_verified = sum(1 for c in condition_rows if c.status in ("VERIFIED", "WAIVED"))

    # Daily bar chart series (last `range_days` days)
    bucket_days = [today - timedelta(days=offset) for offset in range(range_days - 1, -1, -1)]
    assessments_by_day: dict[Any, int] = {d: 0 for d in bucket_days}
    updates_by_day: dict[Any, int] = {d: 0 for d in bucket_days}

    for a in audit_rows_all:
        d = _to_utc_date(a.created_at)
        if d in assessments_by_day:
            assessments_by_day[d] += 1

    for s in step_rows:
        if s.status != "PENDING":
            d = _to_utc_date(s.updated_at)
            if d in updates_by_day:
                updates_by_day[d] += 1

    for cond in condition_rows:
        if cond.status in ("EVIDENCE_SUBMITTED", "VERIFIED", "WAIVED"):
            d = _to_utc_date(cond.updated_at)
            if d in updates_by_day:
                updates_by_day[d] += 1

    daily_activity = [
        DailyActivityPoint(
            date=d.isoformat(),
            label=d.strftime("%a") if range_days <= 7 else d.strftime("%d %b"),
            assessments_run=assessments_by_day[d],
            updates_count=updates_by_day[d],
        )
        for d in bucket_days
    ]

    return AnalyticsSummaryResponse(
        total_clients=total_clients,
        pending_clients=pending_clients,
        assessed_clients=assessed_clients,
        active_rules_count=active_rules_count,
        runs_audited=runs_audited,
        rules_evaluated=rules_evaluated,
        compliance_score_pct=compliance_score_pct,
        clean_pass_rate_pct=clean_pass_rate_pct,
        bindable_rate_pct=bindable_rate_pct,
        outcome_pass_count=pass_count,
        outcome_conditional_count=conditional_count,
        outcome_breach_count=breach_count,
        outcome_pass_pct=outcome_pass_pct,
        outcome_conditional_pct=outcome_conditional_pct,
        outcome_breach_pct=outcome_breach_pct,
        top_breaches=top_breaches,
        assessments_this_week=assessments_this_week,
        completion_pct=completion_pct,
        pending_reviews_count=pending_reviews_count,
        total_assessments_count=len(audit_rows_all),
        onboarding_steps_completed=onboarding_steps_completed,
        onboarding_steps_total=onboarding_steps_total,
        conditions_total=conditions_total,
        conditions_verified=conditions_verified,
        range_days=range_days,
        daily_activity=daily_activity,
    )


def _serialize_submission(
    sub: UnderwriterSubmission,
    client_name: str,
    file_id: str | None,
    uw_name: str,
    uw_email: str,
    audit: AssessmentAudit | None,
) -> UnderwriterSubmissionOut:
    return UnderwriterSubmissionOut(
        id=sub.id,
        client_id=sub.client_id,
        file_id=file_id,
        client_name=client_name,
        underwriter_id=sub.underwriter_id,
        underwriter_name=uw_name,
        underwriter_email=uw_email,
        assessment_id=sub.assessment_id,
        overall_risk_tier=audit.overall_risk_tier if audit else None,
        recommended_irdai_product=audit.recommended_irdai_product if audit else None,
        decision=sub.decision,  # type: ignore[arg-type]
        remarks=sub.remarks,
        status=sub.status,  # type: ignore[arg-type]
        submitted_at=sub.submitted_at,
        reviewed_by=sub.reviewed_by,
        reviewed_at=sub.reviewed_at,
        admin_notes=sub.admin_notes,
    )


@router.get("/submissions/me", response_model=MySubmissionsResponse)
def get_my_submissions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MySubmissionsResponse:
    rows = (
        db.query(UnderwriterSubmission)
        .filter(UnderwriterSubmission.underwriter_id == current_user.id)
        .order_by(UnderwriterSubmission.submitted_at.desc())
        .all()
    )
    client_map = {
        c.id: c
        for c in db.query(Client).filter(Client.id.in_([r.client_id for r in rows])).all()
    } if rows else {}
    audit_ids = [r.assessment_id for r in rows if r.assessment_id]
    audit_map = {
        a.id: a
        for a in db.query(AssessmentAudit).filter(AssessmentAudit.id.in_(audit_ids)).all()
    } if audit_ids else {}

    serialized = [
        _serialize_submission(
            r,
            client_name=client_map[r.client_id].display_name if r.client_id in client_map else "Client",
            file_id=client_map[r.client_id].file_id if r.client_id in client_map else None,
            uw_name=current_user.full_name,
            uw_email=current_user.email,
            audit=audit_map.get(r.assessment_id) if r.assessment_id else None,
        )
        for r in rows
    ]
    return MySubmissionsResponse(submitted_count=len(serialized), submissions=serialized)


@router.get("/rework", response_model=list[UnderwriterSubmissionOut])
def get_my_rework_files(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UnderwriterSubmissionOut]:
    """Return all files sent back by Admin for recheck (status == ADMIN_RETURNED) for the logged-in underwriter."""
    rows = (
        db.query(UnderwriterSubmission)
        .filter(
            UnderwriterSubmission.underwriter_id == current_user.id,
            UnderwriterSubmission.status == "ADMIN_RETURNED",
        )
        .order_by(UnderwriterSubmission.reviewed_at.desc(), UnderwriterSubmission.submitted_at.desc())
        .all()
    )
    if not rows:
        return []
    client_map = {
        c.id: c
        for c in db.query(Client).filter(Client.id.in_([r.client_id for r in rows])).all()
    }
    audit_ids = [r.assessment_id for r in rows if r.assessment_id]
    audit_map = {
        a.id: a
        for a in db.query(AssessmentAudit).filter(AssessmentAudit.id.in_(audit_ids)).all()
    } if audit_ids else {}

    return [
        _serialize_submission(
            r,
            client_name=client_map[r.client_id].display_name if r.client_id in client_map else "Client",
            file_id=client_map[r.client_id].file_id if r.client_id in client_map else None,
            uw_name=current_user.full_name,
            uw_email=current_user.email,
            audit=audit_map.get(r.assessment_id) if r.assessment_id else None,
        )
        for r in rows
    ]


@router.get("/wallet/me", response_model=UnderwriterWalletOut)
def get_my_wallet(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnderwriterWalletOut:
    """Return the logged-in underwriter's commission wallet balance and ledger history."""
    all_txns = (
        db.query(WalletLedger)
        .filter(WalletLedger.user_id == current_user.id)
        .order_by(WalletLedger.created_at.desc())
        .all()
    )
    subs = (
        db.query(UnderwriterSubmission)
        .filter(UnderwriterSubmission.underwriter_id == current_user.id)
        .all()
    )
    total_credited = sum(int(t.amount_inr) for t in all_txns if t.transaction_type == "CREDIT")
    total_deducted = sum(int(t.amount_inr) for t in all_txns if t.transaction_type == "DEDUCTION")
    live_balance = max(0, total_credited - total_deducted)
    if int(getattr(current_user, "wallet_balance_inr", 0) or 0) != live_balance:
        current_user.wallet_balance_inr = live_balance
        db.commit()
    return UnderwriterWalletOut(
        user_id=current_user.id,
        full_name=current_user.full_name,
        email=current_user.email,
        designation=getattr(current_user, "designation", None) or "Junior Underwriter",
        wallet_balance_inr=live_balance,
        verified_files_count=len(subs),
        submitted_files_count=len(subs),
        returned_count=sum(1 for s in subs if s.status == "ADMIN_RETURNED"),
        total_credited_inr=total_credited,
        total_deducted_inr=total_deducted,
        is_flagged_for_termination=bool(getattr(current_user, "is_flagged_for_termination", False)),
        termination_reason=getattr(current_user, "termination_reason", None),
        is_terminated=bool(getattr(current_user, "is_terminated", False)),
        transactions=[
            WalletTransactionOut(
                id=t.id,
                user_id=t.user_id,
                transaction_type=t.transaction_type,
                amount_inr=int(t.amount_inr),
                reason=t.reason,
                created_by=t.created_by,
                created_at=t.created_at,
            )
            for t in all_txns[:50]
        ],
    )


@router.get("/guidelines")
def list_underwriter_guidelines(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """Read-only endpoint exposing active Indian P&C Underwriting Manual clauses to Underwriters."""
    from app.services.underwriting.rule_registry import get_active_policy_config

    active_pv = get_active_policy_config(db=db).policy_version
    vs = get_vector_store()
    clauses = vs.list_guidelines(policy_version=active_pv)
    if clauses:
        return clauses
    settings = get_settings()
    if settings.manual_path.exists():
        return parse_manual_markdown(
            settings.manual_path.read_text(encoding="utf-8"),
            source_document=settings.manual_path.name,
        )
    return []


@router.get("/audit/breaches", response_model=list[PortfolioBreachItem])
def list_portfolio_breaches(
    client_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PortfolioBreachItem]:
    client_q = db.query(Client)
    if current_user.role != "ADMIN":
        client_q = client_q.filter(Client.underwriter_id == current_user.id)
    if client_id:
        client_q = client_q.filter(Client.id == client_id)
    clients = client_q.all()
    if not clients:
        return []

    client_map = {c.id: c.display_name for c in clients}
    audits = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id.in_(list(client_map.keys())))
        .order_by(AssessmentAudit.created_at.desc())
        .all()
    )
    latest_by_client: dict[str, AssessmentAudit] = {}
    for a in audits:
        if a.client_id not in latest_by_client:
            latest_by_client[a.client_id] = a

    items: list[PortfolioBreachItem] = []
    for cid, audit in latest_by_client.items():
        brief = audit.brief_json or {}
        ev_map = {
            str(ev.get("clause_id", "")).upper(): str(ev.get("excerpt", ""))
            for ev in (brief.get("retrieved_evidence") or [])
        }
        for br in (brief.get("guideline_breaches") or []):
            clause_id = str(br.get("clause_id", ""))
            items.append(
                PortfolioBreachItem(
                    client_id=cid,
                    client_name=client_map.get(cid, "Client"),
                    risk_tier=audit.overall_risk_tier,
                    irdai_product=audit.recommended_irdai_product,
                    clause_id=clause_id,
                    severity=str(br.get("severity", "Major")),
                    policy_limit=str(br.get("policy_limit", "")),
                    client_actual_value=str(br.get("client_actual_value", "")),
                    source_document=str(br.get("source_document", "")),
                    evidence_excerpt=br.get("evidence_excerpt") or ev_map.get(clause_id.upper()),
                    policy_version=audit.policy_version,
                )
            )
    return items


@router.get("/audit/conditions", response_model=list[PortfolioConditionItem])
def list_portfolio_conditions(
    client_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PortfolioConditionItem]:
    client_q = db.query(Client)
    if current_user.role != "ADMIN":
        client_q = client_q.filter(Client.underwriter_id == current_user.id)
    if client_id:
        client_q = client_q.filter(Client.id == client_id)
    clients = client_q.all()
    if not clients:
        return []

    client_map = {c.id: c.display_name for c in clients}
    rows = (
        db.query(BindingCondition)
        .filter(BindingCondition.client_id.in_(list(client_map.keys())))
        .order_by(BindingCondition.created_at.desc())
        .all()
    )
    return [
        PortfolioConditionItem(
            id=r.id,
            client_id=r.client_id,
            client_name=client_map.get(r.client_id, "Client"),
            assessment_id=r.assessment_id,
            clause_id=r.clause_id,
            condition_text=r.condition_text,
            status=r.status,  # type: ignore[arg-type]
            evidence_note=r.evidence_note,
            waiver_reason=r.waiver_reason,
            updated_by=r.updated_by,
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.post("", response_model=ClientDetailResponse, status_code=status.HTTP_201_CREATED)
def create_client(
    payload: ClientCreateRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ClientDetailResponse:
    """Admin-only client creation with 15-digit unique File ID and optional underwriter assignment."""
    target_uw_id = admin.id
    if payload.underwriter_id:
        assignee = db.query(User).filter(User.id == payload.underwriter_id).first()
        if not assignee:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assigned underwriter not found.")
        if getattr(assignee, "is_terminated", False):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Cannot assign a client to a terminated underwriter.",
            )
        target_uw_id = assignee.id

    client = Client(
        file_id=_generate_unique_file_id(db),
        underwriter_id=target_uw_id,
        created_by_admin_id=admin.id,
        display_name=payload.display_name.strip(),
        slug=None,
    )
    db.add(client)
    db.flush()
    for step_num in (1, 2, 3, 4):
        db.add(ClientStepData(client_id=client.id, step_number=step_num, status="PENDING"))
    db.commit()
    db.refresh(client)
    return _serialize_client_detail(db, client)


@router.post("/import-json", response_model=JsonProfileImportResponse, status_code=status.HTTP_201_CREATED)
def import_json_profile(
    payload: JsonProfileImportRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> JsonProfileImportResponse:
    """Admin-only ingestion of a normalized Indian Commercial P&C profile (flat or 4-step nested JSON)."""
    target_uw_id = admin.id
    if payload.underwriter_id:
        assignee = db.query(User).filter(User.id == payload.underwriter_id).first()
        if not assignee:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assigned underwriter not found.")
        if getattr(assignee, "is_terminated", False):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Cannot assign a client to a terminated underwriter.",
            )
        target_uw_id = assignee.id

    try:
        display_name, normalized_steps = normalize_json_profile(payload)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    client = Client(
        file_id=_generate_unique_file_id(db),
        underwriter_id=target_uw_id,
        created_by_admin_id=admin.id,
        display_name=display_name,
        slug=None,
    )
    db.add(client)
    db.flush()

    for step_num in (1, 2, 3, 4):
        step_status, step_json, step_meta = normalized_steps[step_num]
        db.add(
            ClientStepData(
                client_id=client.id,
                step_number=step_num,
                status=step_status,
                source_document=step_json.get("source_document"),
                extracted_json=step_json,
                extraction_metadata=step_meta,
                vector_sync_status="SYNCED",
            )
        )
    db.commit()
    db.refresh(client)

    assessment_dict = None
    if payload.run_assessment:
        try:
            brief = run_client_risk_assessment(db=db, client=client)
            assessment_dict = brief.model_dump(mode="json")
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    return JsonProfileImportResponse(
        client=_serialize_client_detail(db, client),
        assessment=assessment_dict,
    )


@router.get("/{client_id}", response_model=ClientDetailResponse)
def get_client(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> ClientDetailResponse:
    return _serialize_client_detail(db, client)


@router.patch("/{client_id}", response_model=ClientDetailResponse)
def update_client(
    client_id: str,
    payload: ClientUpdateRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ClientDetailResponse:
    """Admin-only client edit & underwriter reassignment (regenerates a unique 15-digit File ID on reassignment)."""
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    if payload.display_name is not None:
        client.display_name = payload.display_name.strip()
    if payload.underwriter_id is not None and payload.underwriter_id != client.underwriter_id:
        assignee = db.query(User).filter(User.id == payload.underwriter_id).first()
        if not assignee:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assigned underwriter not found.")
        if getattr(assignee, "is_terminated", False):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Cannot assign a client to a terminated underwriter.",
            )
        client.underwriter_id = assignee.id
        client.file_id = _generate_unique_file_id(db)

    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(client)
    return _serialize_client_detail(db, client)


@router.delete("/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_client(
    client_id: str,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """Admin-only client deletion."""
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    try:
        get_vector_store().delete_client_documents(client_id=client.id)
    except Exception as exc:
        logger.warning("Could not delete ChromaDB chunks for client %s: %s", client.id, exc)
    db.delete(client)
    db.commit()


@router.post("/{client_id}/steps/{step_number}/upload", response_model=StepStateResponse)
async def upload_step_pdf(
    step_number: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> StepStateResponse:
    """Immediately validate, parse PDF, persist Step JSON + metadata to SQLite, and embed into `client_documents`."""
    _validate_step_number(step_number)
    filename = sanitize_filename(file.filename, fallback=f"step_{step_number}.pdf")
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF documents (.pdf) are accepted for onboarding steps.",
        )

    settings = get_settings()
    # Read up to limit + 1 bytes so oversized uploads fail fast without buffering huge payloads
    file_bytes = await file.read(settings.MAX_UPLOAD_SIZE_BYTES + 1)
    if len(file_bytes) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Uploaded PDF exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_BYTES} bytes.",
        )

    try:
        raw_text, file_meta = extract_pdf_with_metadata(file_bytes, max_bytes=settings.MAX_UPLOAD_SIZE_BYTES)
        step_row = (
            db.query(ClientStepData)
            .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == step_number)
            .first()
        )
        prev_sha = (step_row.extraction_metadata or {}).get("sha256") if step_row else None
        if prev_sha and prev_sha == file_meta.get("sha256"):
            file_meta["duplicate_detected"] = True
            file_meta.setdefault("warnings", []).append("Duplicate PDF checksum matches previously uploaded document for this step.")

        parsed_json, extraction_meta = parse_step_pdf_with_metadata(step_number, raw_text, filename, file_meta=file_meta)
    except PDFProcessingError as exc:
        raise HTTPException(
            status_code=exc.http_status,
            detail={"code": exc.code, "message": str(exc), **exc.details},
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    if step_row is None:
        step_row = ClientStepData(client_id=client.id, step_number=step_number)
        db.add(step_row)

    step_row.status = "UPLOADED"
    step_row.source_document = filename
    step_row.raw_text = raw_text
    step_row.extracted_json = parsed_json
    step_row.extraction_metadata = extraction_meta
    step_row.vector_sync_status = "PENDING_SYNC" if settings.has_gemini_api_key else "SYNCED"

    prev_art_ver = (
        db.query(func.max(DocumentArtifact.version_number))
        .filter(DocumentArtifact.client_id == client.id, DocumentArtifact.step_number == step_number)
        .scalar()
        or 0
    )
    db.add(
        DocumentArtifact(
            client_id=client.id,
            step_number=step_number,
            filename=filename,
            sha256=str(file_meta.get("sha256") or ""),
            file_size_bytes=int(file_meta.get("file_size_bytes") or len(file_bytes)),
            page_count=int(file_meta.get("page_count") or 1),
            ocr_required=False,
            version_number=int(prev_art_ver) + 1,
            uploaded_by=current_user.email,
        )
    )
    client.updated_at = datetime.now(timezone.utc)
    db.commit()

    if settings.has_gemini_api_key:
        try:
            get_vector_store().upsert_client_document(
                client_id=client.id,
                underwriter_id=client.underwriter_id,
                step_number=step_number,
                source_document=filename,
                raw_text=raw_text,
            )
            step_row.vector_sync_status = "SYNCED"
            db.commit()
        except Exception as exc:
            step_row.vector_sync_status = "FAILED"
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Step saved in SQLite, but ChromaDB vector sync failed: {exc}",
            ) from exc

    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
        extraction_metadata=step_row.extraction_metadata,
        vector_sync_status=step_row.vector_sync_status,
        updated_at=step_row.updated_at,
    )


@router.post("/{client_id}/steps/{step_number}/review", response_model=StepStateResponse)
def review_step_extraction(
    step_number: int,
    payload: StepReviewRequest,
    current_user: User = Depends(get_current_user),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> StepStateResponse:
    """Record human underwriter sign-off for LLM-extracted or uncertain step attributes."""
    _validate_step_number(step_number)
    step_row = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == step_number)
        .first()
    )
    if step_row is None or not step_row.extracted_json:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Step {step_number} has no extracted data to review.")

    meta = dict(step_row.extraction_metadata or ExtractionMetadata().model_dump(mode="json"))
    meta["needs_review"] = not payload.approved
    meta["reviewed_by"] = current_user.email
    meta["reviewed_at"] = datetime.now(timezone.utc).isoformat()
    if payload.notes:
        warnings = list(meta.get("warnings") or [])
        warnings.append(f"Review note ({current_user.email}): {payload.notes}")
        meta["warnings"] = warnings
    step_row.extraction_metadata = meta
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
        extraction_metadata=step_row.extraction_metadata,
        vector_sync_status=step_row.vector_sync_status,
        updated_at=step_row.updated_at,
    )


@router.post("/{client_id}/steps/{step_number}/skip", response_model=StepStateResponse)
def skip_step(
    step_number: int,
    payload: StepSkipRequest | None = None,
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> StepStateResponse:
    """Explicitly skip a step and persist canonical UNVERIFIED / SKIPPED / MISSING flags."""
    _validate_step_number(step_number)
    manual_data = payload.manual_data if payload else None
    try:
        skipped_json = build_skipped_step_payload(step_number, manual_data=manual_data)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    try:
        get_vector_store().delete_client_documents(client_id=client.id, step_number=step_number)
    except Exception as exc:
        logger.warning("Could not purge ChromaDB chunks on skip for client %s step %s: %s", client.id, step_number, exc)

    step_row = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == step_number)
        .first()
    )
    if step_row is None:
        step_row = ClientStepData(client_id=client.id, step_number=step_number)
        db.add(step_row)

    step_row.status = "SKIPPED"
    step_row.source_document = "Skipped / Manual Entry"
    step_row.raw_text = None
    step_row.extracted_json = skipped_json
    step_row.extraction_metadata = ExtractionMetadata(
        provenance="SKIPPED",
        confidence=0.0,
        needs_review=True,
    ).model_dump(mode="json")
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
        extraction_metadata=step_row.extraction_metadata,
        vector_sync_status=step_row.vector_sync_status,
        updated_at=step_row.updated_at,
    )


@router.patch("/{client_id}/steps/{step_number}", response_model=StepStateResponse)
def patch_step_json(
    step_number: int,
    payload: StepPatchRequest,
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> StepStateResponse:
    """Live JSON Inspector endpoint for real-time what-if edits (zero PDF re-parsing)."""
    _validate_step_number(step_number)
    step_row = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == step_number)
        .first()
    )
    # Prevent spoofing documentary verification status via PATCH on un-uploaded steps
    current_row_status = step_row.status if step_row else "PENDING"
    if current_row_status != "UPLOADED":
        spoof_attempt = (
            (step_number == 1 and payload.data.get("valuation_status") == "VERIFIED")
            or (step_number == 2 and payload.data.get("structural_docs") == "VERIFIED")
            or (step_number == 3 and payload.data.get("fire_noc_status") == "VALID")
            or (step_number == 4 and payload.data.get("claims_history") == "VERIFIED")
        )
        if spoof_attempt:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Cannot mark documentary verification status as VERIFIED/VALID via PATCH without uploading a verified PDF.",
            )

    merged = dict((step_row.extracted_json if step_row else None) or {})
    merged.update(payload.data)
    if step_row and step_row.source_document and "source_document" not in payload.data:
        merged["source_document"] = step_row.source_document

    try:
        validated = validate_step_patch(step_number, merged)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    if step_row is None:
        step_row = ClientStepData(client_id=client.id, step_number=step_number)
        db.add(step_row)

    if step_row.status == "PENDING":
        step_row.status = "MANUAL"
    step_row.extracted_json = validated
    meta = dict(step_row.extraction_metadata or ExtractionMetadata(provenance="MANUAL").model_dump(mode="json"))
    meta["needs_review"] = True
    step_row.extraction_metadata = meta
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
        extraction_metadata=step_row.extraction_metadata,
        vector_sync_status=step_row.vector_sync_status,
        updated_at=step_row.updated_at,
    )


@router.post("/{client_id}/assess", response_model=IndianRiskBrief)
def assess_client(
    current_user: User = Depends(get_current_user),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> IndianRiskBrief:
    """Run <10s split-pipeline RAG cross-verification from pre-extracted Step 1-4 JSONs."""
    try:
        sig = inspect.signature(run_client_risk_assessment)
        if "actor" in sig.parameters or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()):
            return run_client_risk_assessment(db=db, client=client, actor=current_user)
        return run_client_risk_assessment(db=db, client=client)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/{client_id}/assessments", response_model=list[AssessmentHistoryItem])
def list_client_assessments(
    response: Response,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> list[AssessmentHistoryItem]:
    """Return versioned assessment history for a client (newest first)."""
    base_q = db.query(AssessmentAudit).filter(AssessmentAudit.client_id == client.id)
    response.headers["X-Total-Count"] = str(base_q.count())
    rows = (
        base_q.order_by(AssessmentAudit.version_number.desc(), AssessmentAudit.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        AssessmentHistoryItem(
            id=r.id,
            client_id=r.client_id,
            version_number=r.version_number,
            overall_risk_tier=r.overall_risk_tier,
            recommended_irdai_product=r.recommended_irdai_product,
            policy_version=r.policy_version,
            actor_user_id=r.actor_user_id or r.underwriter_id,
            actor_email=r.actor_email or (r.underwriter.email if r.underwriter else None),
            actor_name=r.actor_name or (r.underwriter.full_name if r.underwriter else None),
            model_used=r.model_used,
            prompt_version=r.prompt_version,
            execution_time_ms=r.execution_time_ms,
            created_at=r.created_at,
            brief_json=r.brief_json,
        )
        for r in rows
    ]


@router.get("/{client_id}/assessments/compare", response_model=AssessmentComparisonResponse)
def compare_client_assessments(
    baseline_id: str = Query(..., min_length=1),
    candidate_id: str = Query(..., min_length=1),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> AssessmentComparisonResponse:
    """Compare two persisted assessments for the same client side-by-side."""
    base_row = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.id == baseline_id, AssessmentAudit.client_id == client.id)
        .first()
    )
    cand_row = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.id == candidate_id, AssessmentAudit.client_id == client.id)
        .first()
    )
    if base_row is None or cand_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or both assessment IDs were not found for this client.",
        )

    def _to_item(r: AssessmentAudit) -> AssessmentHistoryItem:
        return AssessmentHistoryItem(
            id=r.id,
            client_id=r.client_id,
            version_number=r.version_number,
            overall_risk_tier=r.overall_risk_tier,
            recommended_irdai_product=r.recommended_irdai_product,
            policy_version=r.policy_version,
            actor_user_id=r.actor_user_id or r.underwriter_id,
            actor_email=r.actor_email or (r.underwriter.email if r.underwriter else None),
            actor_name=r.actor_name or (r.underwriter.full_name if r.underwriter else None),
            model_used=r.model_used,
            prompt_version=r.prompt_version,
            execution_time_ms=r.execution_time_ms,
            created_at=r.created_at,
            brief_json=r.brief_json,
        )

    base_breaches = {
        b.get("clause_id")
        for b in (base_row.brief_json or {}).get("guideline_breaches", [])
        if b.get("clause_id")
    }
    cand_breaches = {
        b.get("clause_id")
        for b in (cand_row.brief_json or {}).get("guideline_breaches", [])
        if b.get("clause_id")
    }

    base_rules = {
        r.get("rule_id"): r
        for r in (base_row.brief_json or {}).get("rule_evaluations", [])
        if r.get("rule_id")
    }
    cand_rules = {
        r.get("rule_id"): r
        for r in (cand_row.brief_json or {}).get("rule_evaluations", [])
        if r.get("rule_id")
    }
    rule_diffs: list[dict[str, Any]] = []
    for rid in sorted(set(base_rules) | set(cand_rules)):
        b_status = (base_rules.get(rid) or {}).get("status")
        c_status = (cand_rules.get(rid) or {}).get("status")
        if b_status != c_status:
            rule_diffs.append(
                {
                    "rule_id": rid,
                    "clause_id": (cand_rules.get(rid) or base_rules.get(rid) or {}).get("clause_id"),
                    "baseline_status": b_status,
                    "candidate_status": c_status,
                }
            )

    return AssessmentComparisonResponse(
        client_id=client.id,
        baseline=_to_item(base_row),
        candidate=_to_item(cand_row),
        risk_tier_changed=base_row.overall_risk_tier != cand_row.overall_risk_tier,
        product_changed=base_row.recommended_irdai_product != cand_row.recommended_irdai_product,
        added_breaches=sorted(cand_breaches - base_breaches),
        resolved_breaches=sorted(base_breaches - cand_breaches),
        rule_diffs=rule_diffs,
    )


@router.post("/{client_id}/what-if", response_model=IndianRiskBrief)
def simulate_what_if(
    payload: WhatIfRequest,
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> IndianRiskBrief:
    """Run a non-destructive in-memory what-if simulation without altering saved steps or audits."""
    try:
        return run_what_if_assessment(
            db=db,
            client=client,
            step_overrides=payload.step_overrides,
            run_llm=payload.run_llm,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/{client_id}/conditions", response_model=list[BindingConditionOut])
def list_binding_conditions(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> list[BindingConditionOut]:
    """List persistent conditional binding requirements for a client."""
    rows = (
        db.query(BindingCondition)
        .filter(BindingCondition.client_id == client.id)
        .order_by(BindingCondition.created_at.asc())
        .all()
    )
    return [
        BindingConditionOut(
            id=r.id,
            client_id=r.client_id,
            assessment_id=r.assessment_id,
            clause_id=r.clause_id,
            condition_text=r.condition_text,
            status=r.status,  # type: ignore[arg-type]
            evidence_note=r.evidence_note,
            waiver_reason=r.waiver_reason,
            updated_by=r.updated_by,
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.patch("/{client_id}/conditions/{condition_id}", response_model=BindingConditionOut)
def update_binding_condition(
    condition_id: str,
    payload: BindingConditionUpdateRequest,
    current_user: User = Depends(get_current_user),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> BindingConditionOut:
    """Advance or waive a conditional binding requirement with enforced evidence/audit trail."""
    row = (
        db.query(BindingCondition)
        .filter(BindingCondition.id == condition_id, BindingCondition.client_id == client.id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Binding condition not found.")

    evidence_note = (payload.evidence_note or "").strip() or (row.evidence_note or "").strip()
    waiver_reason = (payload.waiver_reason or "").strip() or (row.waiver_reason or "").strip()

    if payload.status == "VERIFIED" and row.status == "OPEN":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Cannot verify condition directly from OPEN state; submit evidence first (OPEN -> EVIDENCE_SUBMITTED -> VERIFIED).",
        )
    if payload.status in {"EVIDENCE_SUBMITTED", "VERIFIED"} and len(evidence_note) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A descriptive evidence_note (at least 3 characters) is required when submitting or verifying evidence.",
        )
    if payload.status == "WAIVED" and len(waiver_reason) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A documented waiver_reason (at least 5 characters) is required to waive a binding condition.",
        )

    row.status = payload.status
    if payload.evidence_note is not None:
        row.evidence_note = payload.evidence_note.strip() or None
    if payload.waiver_reason is not None:
        row.waiver_reason = payload.waiver_reason.strip() or None
    row.updated_by = current_user.email
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)

    return BindingConditionOut(
        id=row.id,
        client_id=row.client_id,
        assessment_id=row.assessment_id,
        clause_id=row.clause_id,
        condition_text=row.condition_text,
        status=row.status,  # type: ignore[arg-type]
        evidence_note=row.evidence_note,
        waiver_reason=row.waiver_reason,
        updated_by=row.updated_by,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.post("/{client_id}/submit", response_model=UnderwriterSubmissionOut, status_code=status.HTTP_201_CREATED)
def submit_client_decision(
    payload: SubmissionCreateRequest,
    current_user: User = Depends(get_current_user),
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> UnderwriterSubmissionOut:
    """Submit a reviewed client file (4 steps completed/skipped + assessed) to Admin queue."""
    step_rows = db.query(ClientStepData).filter(ClientStepData.client_id == client.id).all()
    completed_steps = {r.step_number for r in step_rows if r.status != "PENDING"}
    if len(completed_steps) < 4:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="All 4 onboarding steps must be uploaded, saved, or explicitly skipped before submitting to Admin.",
        )

    latest_audit = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id == client.id)
        .order_by(AssessmentAudit.created_at.desc())
        .first()
    )
    if latest_audit is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Run at least one Risk Assessment before submitting this client to Admin.",
        )

    sub = UnderwriterSubmission(
        client_id=client.id,
        underwriter_id=current_user.id,
        assessment_id=latest_audit.id,
        decision=payload.decision,
        remarks=payload.remarks.strip(),
        status="SUBMITTED",
    )
    db.add(sub)

    # Flat ₹1,000 commission credit per unique client file (guarded against duplicate double-submit credits)
    credit_marker = f"File #{client.file_id}"
    already_credited = (
        db.query(WalletLedger.id)
        .filter(
            WalletLedger.user_id == current_user.id,
            WalletLedger.transaction_type == "CREDIT",
            WalletLedger.reason.ilike(f"%{credit_marker}%"),
        )
        .first()
    )
    if already_credited is None:
        credit_entry = WalletLedger(
            user_id=current_user.id,
            transaction_type="CREDIT",
            amount_inr=FLAT_SUBMISSION_COMMISSION_INR,
            reason=f"Flat commission credit for {credit_marker} ({client.display_name})",
            created_by="system",
        )
        db.add(credit_entry)
        current_user.wallet_balance_inr = (
            int(getattr(current_user, "wallet_balance_inr", 0) or 0) + FLAT_SUBMISSION_COMMISSION_INR
        )
        db.add(current_user)

    db.commit()
    db.refresh(sub)

    return _serialize_submission(
        sub,
        client_name=client.display_name,
        file_id=client.file_id,
        uw_name=current_user.full_name,
        uw_email=current_user.email,
        audit=latest_audit,
    )


@router.get("/{client_id}/export-pdf")
def export_client_pdf_report(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> Response:
    """Generate a computer-generated reference underwriting PDF report with disclaimer."""
    latest_audit = (
        db.query(AssessmentAudit)
        .filter(AssessmentAudit.client_id == client.id)
        .order_by(AssessmentAudit.created_at.desc())
        .first()
    )
    if latest_audit is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Run a Risk Assessment before exporting a PDF underwriting report.",
        )

    step1_row = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == 1)
        .first()
    )
    cond_rows = (
        db.query(BindingCondition)
        .filter(BindingCondition.client_id == client.id)
        .order_by(BindingCondition.created_at.asc())
        .all()
    )
    pdf_bytes = generate_underwriting_report_pdf(
        client_name=client.display_name,
        client_id=client.id,
        step1=step1_row.extracted_json if step1_row else None,
        brief=latest_audit.brief_json or {},
        conditions=[
            {
                "clause_id": c.clause_id,
                "condition_text": c.condition_text,
                "status": c.status,
            }
            for c in cond_rows
        ],
    )
    safe_slug = sanitize_filename(client.slug or client.display_name or client.id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_slug}_underwriting_report.pdf"'},
    )
