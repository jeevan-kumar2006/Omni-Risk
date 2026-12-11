"""ADMIN-only guideline management & user oversight endpoints."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.security import hash_password, require_admin
from app.database import get_db
from app.models import AssessmentAudit, Client, ClientStepData, PolicyVersion, UnderwriterSubmission, User
from app.schemas.auth import UserCreate, UserResponse
from app.schemas.steps import PolicyVersionOut, VectorReconcileResponse
from app.schemas.submissions import SubmissionReviewRequest, UnderwriterSubmissionOut
from app.services.pdf_parser import extract_pdf_text
from app.services.underwriting.rule_registry import get_active_policy_config, reset_policy_config, update_policy_parameters
from app.services.vector_store import get_vector_store, parse_manual_markdown, parse_manual_pdf

router = APIRouter(prefix="/api/admin", tags=["Admin Guideline & User Management"])


class GuidelineClauseOut(BaseModel):
    id: str
    clause_id: str
    title: str
    category: str
    irdai_product_tier: str
    effective_date: str
    source_document: str
    document: str


class GuidelineClauseUpdate(BaseModel):
    title: str = Field(..., min_length=3)
    category: str = Field(..., min_length=2)
    irdai_product_tier: Literal["BSUS", "BLUS", "SFSP", "IAR", "ALL"] = "ALL"
    effective_date: str = Field(default="2025-04-01")
    document: str = Field(..., min_length=10)
    source_document: str = Field(default="indian_commercial_pc_manual.md")
    parameters: Optional[dict[str, Any]] = None

    @field_validator("effective_date")
    @classmethod
    def _validate_iso_date(cls, value: str) -> str:
        date.fromisoformat(value.strip())
        return value.strip()


class GuidelineUploadResponse(BaseModel):
    source_document: str
    clauses_ingested: int
    clause_ids: list[str]


@router.get("/guidelines", response_model=list[GuidelineClauseOut])
def list_guidelines(_admin: User = Depends(require_admin)) -> list[GuidelineClauseOut]:
    vs = get_vector_store()
    return [GuidelineClauseOut(**item) for item in vs.list_guidelines()]


@router.post("/guidelines/upload", response_model=GuidelineUploadResponse)
async def upload_guideline_manual(
    file: UploadFile = File(...),
    reset_existing: bool = Form(default=False),
    default_category: str = Form(default="IRDAI Product & Valuation"),
    default_tier: str = Form(default="ALL"),
    effective_date: str = Form(default="2025-04-01"),
    _admin: User = Depends(require_admin),
) -> GuidelineUploadResponse:
    filename = file.filename or "uploaded_manual.md"
    content_bytes = await file.read()
    if not content_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded manual file is empty.")

    try:
        if filename.lower().endswith(".md") or filename.lower().endswith(".txt"):
            text = content_bytes.decode("utf-8")
            clauses = parse_manual_markdown(text, source_document=filename)
        elif filename.lower().endswith(".pdf"):
            text = extract_pdf_text(content_bytes)
            clauses = parse_manual_pdf(
                text,
                source_document=filename,
                default_category=default_category,
                default_tier=default_tier,
                effective_date=effective_date,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only Markdown (.md/.txt) or PDF (.pdf) underwriting manuals are supported.",
            )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    try:
        count = get_vector_store().ingest_clauses(clauses, reset=reset_existing)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    return GuidelineUploadResponse(
        source_document=filename,
        clauses_ingested=count,
        clause_ids=[c["clause_id"] for c in clauses],
    )


@router.put("/guidelines/{clause_id}", response_model=GuidelineClauseOut)
def upsert_guideline_clause(
    clause_id: str,
    payload: GuidelineClauseUpdate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> GuidelineClauseOut:
    """Live-edit a single Indian P&C rule clause in ChromaDB and persist validated policy parameters."""
    if payload.parameters is not None:
        try:
            update_policy_parameters(
                clause_id=clause_id,
                parameters=payload.parameters,
                effective_date=payload.effective_date,
                persist_file=False,
                db=db,
                updated_by=_admin.email,
                change_note=f"Admin update on {clause_id.strip().upper()} ({payload.title})",
            )
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    try:
        clause = get_vector_store().upsert_single_clause(
            clause_id=clause_id,
            title=payload.title,
            category=payload.category,
            irdai_product_tier=payload.irdai_product_tier,
            effective_date=payload.effective_date,
            document=payload.document,
            source_document=payload.source_document,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return GuidelineClauseOut(**clause)


@router.delete("/guidelines/{clause_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_guideline_clause(
    clause_id: str,
    _admin: User = Depends(require_admin),
) -> None:
    deleted = get_vector_store().delete_clause(clause_id)
    if deleted == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Clause '{clause_id}' not found in global_indian_pc_rules.",
        )


@router.get("/users", response_model=list[UserResponse])
def list_users(
    response: Response,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[UserResponse]:
    total = db.query(User).count()
    response.headers["X-Total-Count"] = str(total)
    users = db.query(User).order_by(User.created_at.asc()).offset(offset).limit(limit).all()
    if not users:
        return []

    user_ids = [u.id for u in users]
    client_counts = dict(
        db.query(Client.underwriter_id, func.count(Client.id))
        .filter(Client.underwriter_id.in_(user_ids))
        .group_by(Client.underwriter_id)
        .all()
    )
    assessment_counts = dict(
        db.query(AssessmentAudit.underwriter_id, func.count(AssessmentAudit.id))
        .filter(AssessmentAudit.underwriter_id.in_(user_ids))
        .group_by(AssessmentAudit.underwriter_id)
        .all()
    )

    return [
        UserResponse(
            id=u.id,
            email=u.email,
            full_name=u.full_name,
            role=u.role,  # type: ignore[arg-type]
            created_at=u.created_at,
            client_count=int(client_counts.get(u.id, 0)),
            assessment_count=int(assessment_counts.get(u.id, 0)),
        )
        for u in users
    ]


@router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserResponse:
    email_norm = payload.email.strip().lower()
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="User with this email already exists.")
    user = User(
        email=email_norm,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        created_at=user.created_at,
        client_count=0,
        assessment_count=0,
    )


@router.get("/policy-versions", response_model=list[PolicyVersionOut])
def list_policy_versions(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[PolicyVersionOut]:
    """List immutable version history of authoritative underwriting policy parameters."""
    rows = db.query(PolicyVersion).order_by(PolicyVersion.created_at.desc()).all()
    return [
        PolicyVersionOut(
            id=r.id,
            version_tag=r.version_tag,
            effective_date=r.effective_date,
            parameters_json=r.parameters_json,
            change_note=r.change_note,
            updated_by=r.updated_by,
            is_active=r.is_active,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/policy-versions/reset", response_model=PolicyVersionOut)
def reset_policy_parameters_endpoint(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PolicyVersionOut:
    """Reset active policy parameters back to authoritative manual defaults."""
    state = reset_policy_config(persist_file=False, db=db, updated_by=_admin.email)
    row = db.query(PolicyVersion).filter(PolicyVersion.version_tag == state.policy_version).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to persist reset policy version.")
    return PolicyVersionOut(
        id=row.id,
        version_tag=row.version_tag,
        effective_date=row.effective_date,
        parameters_json=row.parameters_json,
        change_note=row.change_note,
        updated_by=row.updated_by,
        is_active=row.is_active,
        created_at=row.created_at,
    )


@router.post("/reconcile-vectors", response_model=VectorReconcileResponse)
def reconcile_client_vectors(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> VectorReconcileResponse:
    """Re-embed uploaded ClientStepData rows marked PENDING_SYNC or FAILED into ChromaDB."""
    pending = (
        db.query(ClientStepData)
        .filter(
            ClientStepData.status == "UPLOADED",
            ClientStepData.vector_sync_status.in_(["PENDING_SYNC", "FAILED"]),
        )
        .all()
    )
    vs = get_vector_store()
    reconciled = 0
    failed = 0
    errors: list[str] = []

    client_map = {
        c.id: c
        for c in db.query(Client).filter(Client.id.in_([s.client_id for s in pending])).all()
    } if pending else {}

    for step in pending:
        client = client_map.get(step.client_id)
        if not client or not step.raw_text or not step.source_document:
            continue
        try:
            vs.upsert_client_document(
                client_id=client.id,
                underwriter_id=client.underwriter_id,
                step_number=step.step_number,
                source_document=step.source_document,
                raw_text=step.raw_text,
            )
            step.vector_sync_status = "SYNCED"
            reconciled += 1
        except Exception as exc:
            step.vector_sync_status = "FAILED"
            failed += 1
            errors.append(f"client={client.id} step={step.step_number}: {exc}")

    db.commit()
    return VectorReconcileResponse(
        checked_steps=len(pending),
        reconciled_steps=reconciled,
        failed_steps=failed,
        errors=errors,
    )


def _serialize_admin_submission(
    sub: UnderwriterSubmission,
    client_name: str,
    uw: User | None,
    audit: AssessmentAudit | None,
) -> UnderwriterSubmissionOut:
    return UnderwriterSubmissionOut(
        id=sub.id,
        client_id=sub.client_id,
        client_name=client_name,
        underwriter_id=sub.underwriter_id,
        underwriter_name=uw.full_name if uw else "Underwriter",
        underwriter_email=uw.email if uw else "",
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


@router.get("/submissions", response_model=list[UnderwriterSubmissionOut])
def list_admin_submissions(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[UnderwriterSubmissionOut]:
    rows = db.query(UnderwriterSubmission).order_by(UnderwriterSubmission.submitted_at.desc()).all()
    if not rows:
        return []
    client_map = {
        c.id: c.display_name
        for c in db.query(Client).filter(Client.id.in_([r.client_id for r in rows])).all()
    }
    user_map = {
        u.id: u
        for u in db.query(User).filter(User.id.in_([r.underwriter_id for r in rows])).all()
    }
    audit_ids = [r.assessment_id for r in rows if r.assessment_id]
    audit_map = {
        a.id: a
        for a in db.query(AssessmentAudit).filter(AssessmentAudit.id.in_(audit_ids)).all()
    } if audit_ids else {}

    return [
        _serialize_admin_submission(
            r,
            client_name=client_map.get(r.client_id, "Client"),
            uw=user_map.get(r.underwriter_id),
            audit=audit_map.get(r.assessment_id) if r.assessment_id else None,
        )
        for r in rows
    ]


@router.patch("/submissions/{submission_id}", response_model=UnderwriterSubmissionOut)
def review_admin_submission(
    submission_id: str,
    payload: SubmissionReviewRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UnderwriterSubmissionOut:
    sub = db.query(UnderwriterSubmission).filter(UnderwriterSubmission.id == submission_id).first()
    if sub is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found.")
    sub.status = payload.status
    sub.admin_notes = payload.admin_notes.strip() or None
    sub.reviewed_by = admin.email
    sub.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sub)

    client = db.query(Client).filter(Client.id == sub.client_id).first()
    uw = db.query(User).filter(User.id == sub.underwriter_id).first()
    audit = (
        db.query(AssessmentAudit).filter(AssessmentAudit.id == sub.assessment_id).first()
        if sub.assessment_id
        else None
    )
    return _serialize_admin_submission(
        sub,
        client_name=client.display_name if client else "Client",
        uw=uw,
        audit=audit,
    )
