"""ADMIN-only guideline management & user oversight endpoints."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from io import BytesIO
import re
from typing import Any, Literal, Optional
import xml.etree.ElementTree as ET
import zipfile

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.security import hash_password, require_admin
from app.config import get_settings
from app.database import get_db
from app.models import (
    AssessmentAudit,
    Client,
    ClientStepData,
    PolicyVersion,
    SupportTicket,
    SupportTicketMessage,
    UnderwriterSubmission,
    User,
    WalletLedger,
)
from app.schemas.auth import UserCreate, UserResponse, UserUpdateRequest
from app.schemas.steps import PolicyVersionOut, VectorReconcileResponse
from app.schemas.submissions import (
    AdminDailyActivityPoint,
    AdminProfileStatsOut,
    ReturnedItemOut,
    SubmissionReviewRequest,
    UnderwriterActivityOut,
    UnderwriterSubmissionOut,
    UnderwriterWalletOut,
    WalletDeductionRequest,
    WalletTransactionOut,
)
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


class GuidelineClauseCreate(BaseModel):
    clause_id: str = Field(..., min_length=3, max_length=32)
    title: str = Field(..., min_length=3)
    category: str = Field(..., min_length=2)
    irdai_product_tier: Literal["BSUS", "BLUS", "SFSP", "IAR", "ALL"] = "ALL"
    effective_date: str = Field(default="2025-04-01")
    document: str = Field(..., min_length=10)
    source_document: str = Field(default="indian_commercial_pc_manual.docx")
    parameters: Optional[dict[str, Any]] = None

    @field_validator("effective_date")
    @classmethod
    def _validate_iso_date(cls, value: str) -> str:
        date.fromisoformat(value.strip())
        return value.strip()


def _extract_docx_text(content_bytes: bytes) -> str:
    """Extract readable paragraphs and table rows from a .docx OOXML archive using stdlib zipfile."""
    try:
        with zipfile.ZipFile(BytesIO(content_bytes)) as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Invalid .docx file: missing word/document.xml.")
            xml_bytes = zf.read("word/document.xml")
    except zipfile.BadZipFile as exc:
        raise ValueError("Uploaded .docx file is corrupted or not a valid OOXML document.") from exc

    root = ET.fromstring(xml_bytes)
    ns_w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    lines: list[str] = []
    for para in root.iter(f"{ns_w}p"):
        texts = [t.text for t in para.iter(f"{ns_w}t") if t.text]
        joined = "".join(texts).strip()
        if joined:
            lines.append(joined)
    extracted = "\n\n".join(lines).strip()
    if not extracted:
        raise ValueError("Uploaded .docx document contains no readable text.")
    return extracted


@router.get("/guidelines", response_model=list[GuidelineClauseOut])
def list_guidelines(_admin: User = Depends(require_admin)) -> list[GuidelineClauseOut]:
    vs = get_vector_store()
    return [GuidelineClauseOut(**item) for item in vs.list_guidelines()]


@router.post("/guidelines", response_model=GuidelineClauseOut, status_code=status.HTTP_201_CREATED)
def create_guideline_clause(
    payload: GuidelineClauseCreate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> GuidelineClauseOut:
    """Create a brand-new underwriting clause in ChromaDB `global_indian_pc_rules`."""
    cid = payload.clause_id.strip().upper()
    existing = get_vector_store().list_guidelines()
    if any(c.get("clause_id", "").upper() == cid for c in existing):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Clause '{cid}' already exists. Use edit to update it.",
        )
    if payload.parameters is not None:
        try:
            update_policy_parameters(
                clause_id=cid,
                parameters=payload.parameters,
                effective_date=payload.effective_date,
                persist_file=False,
                db=db,
                updated_by=_admin.email,
                change_note=f"Admin created clause {cid} ({payload.title})",
            )
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    try:
        clause = get_vector_store().upsert_single_clause(
            clause_id=cid,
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


@router.post("/guidelines/upload", response_model=GuidelineUploadResponse)
async def upload_guideline_manual(
    file: UploadFile = File(...),
    reset_existing: bool = Form(default=False),
    default_category: str = Form(default="IRDAI Product & Valuation"),
    default_tier: str = Form(default="ALL"),
    effective_date: str = Form(default="2025-04-01"),
    _admin: User = Depends(require_admin),
) -> GuidelineUploadResponse:
    filename = file.filename or "uploaded_manual.pdf"
    low_name = filename.lower()
    if not (low_name.endswith(".pdf") or low_name.endswith(".docx")):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only .docx and .pdf underwriting manuals are supported.",
        )

    max_bytes = get_settings().MAX_UPLOAD_SIZE_BYTES
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Uploaded manual exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    content_bytes = b"".join(chunks)
    if not content_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded manual file is empty.")

    try:
        if low_name.endswith(".docx"):
            text = _extract_docx_text(content_bytes)
            if re.search(r"##\s*\[?CL-\d+\.\d+\]?", text):
                clauses = parse_manual_markdown(text, source_document=filename)
            else:
                clauses = parse_manual_pdf(
                    text,
                    source_document=filename,
                    default_category=default_category,
                    default_tier=default_tier,
                    effective_date=effective_date,
                )
        else:
            text = extract_pdf_text(content_bytes)
            clauses = parse_manual_pdf(
                text,
                source_document=filename,
                default_category=default_category,
                default_tier=default_tier,
                effective_date=effective_date,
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
            designation=getattr(u, "designation", None) or ("Admin" if u.role == "ADMIN" else "Junior Underwriter"),
            wallet_balance_inr=int(getattr(u, "wallet_balance_inr", 0) or 0),
            is_flagged_for_termination=bool(getattr(u, "is_flagged_for_termination", False)),
            termination_reason=getattr(u, "termination_reason", None),
            is_terminated=bool(getattr(u, "is_terminated", False)),
            avatar_url=u.avatar_url,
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
    designation = (payload.designation or "").strip() or (
        "Admin" if payload.role == "ADMIN" else "Junior Underwriter"
    )
    user = User(
        email=email_norm,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role=payload.role,
        designation=designation,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        designation=user.designation,
        wallet_balance_inr=user.wallet_balance_inr,
        is_flagged_for_termination=user.is_flagged_for_termination,
        termination_reason=user.termination_reason,
        is_terminated=user.is_terminated,
        avatar_url=user.avatar_url,
        created_at=user.created_at,
        client_count=0,
        assessment_count=0,
    )


@router.patch("/users/{user_id}", response_model=UserResponse)
def update_user(
    user_id: str,
    payload: UserUpdateRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Admin-only user management: edit name, email, password, designation, or termination flags."""
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if payload.email is not None and payload.email != user.email:
        conflict = db.query(User).filter(User.email == payload.email, User.id != user.id).first()
        if conflict:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Another user already uses that email.")
        user.email = payload.email
    if payload.full_name is not None and payload.full_name.strip():
        user.full_name = payload.full_name.strip()
    if payload.password is not None:
        user.hashed_password = hash_password(payload.password)
    if payload.designation is not None and payload.designation.strip():
        user.designation = payload.designation.strip()
    if payload.is_flagged_for_termination is not None:
        user.is_flagged_for_termination = payload.is_flagged_for_termination
    if payload.termination_reason is not None:
        user.termination_reason = payload.termination_reason.strip() or None
    if payload.is_terminated is not None:
        if user.id == _admin.id and payload.is_terminated:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot terminate your own Admin account.")
        user.is_terminated = payload.is_terminated

    db.commit()
    db.refresh(user)
    c_count = db.query(Client).filter(Client.underwriter_id == user.id).count()
    a_count = db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == user.id).count()
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        designation=user.designation,
        wallet_balance_inr=user.wallet_balance_inr,
        is_flagged_for_termination=user.is_flagged_for_termination,
        termination_reason=user.termination_reason,
        is_terminated=user.is_terminated,
        avatar_url=user.avatar_url,
        created_at=user.created_at,
        client_count=c_count,
        assessment_count=a_count,
    )


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: str,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """Safely delete an underwriter account, reassigning clients & preserving audit history."""
    if user_id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete your own Admin account.")
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    # Safely reassign owned clients, assessments, and submissions to Admin so FKs never break
    db.query(Client).filter(Client.underwriter_id == user.id).update(
        {"underwriter_id": admin.id},
        synchronize_session=False,
    )
    db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == user.id).update(
        {"underwriter_id": admin.id},
        synchronize_session=False,
    )
    db.query(UnderwriterSubmission).filter(UnderwriterSubmission.underwriter_id == user.id).update(
        {"underwriter_id": admin.id},
        synchronize_session=False,
    )
    db.query(SupportTicketMessage).filter(SupportTicketMessage.sender_id == user.id).delete(synchronize_session=False)
    db.query(SupportTicket).filter(SupportTicket.created_by_user_id == user.id).delete(synchronize_session=False)
    db.query(WalletLedger).filter(WalletLedger.user_id == user.id).delete(synchronize_session=False)
    db.delete(user)
    db.commit()


@router.get("/users/{user_id}/activity", response_model=UnderwriterActivityOut)
def get_underwriter_activity(
    user_id: str,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UnderwriterActivityOut:
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    clients = db.query(Client).filter(Client.underwriter_id == user.id).all()
    client_map = {c.id: c for c in clients}
    audits = db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == user.id).all()
    subs = (
        db.query(UnderwriterSubmission)
        .filter(UnderwriterSubmission.underwriter_id == user.id)
        .order_by(UnderwriterSubmission.submitted_at.desc())
        .all()
    )
    extra_cids = [s.client_id for s in subs if s.client_id not in client_map]
    if extra_cids:
        for c in db.query(Client).filter(Client.id.in_(extra_cids)).all():
            client_map[c.id] = c

    pass_cnt = 0
    total_rules = 0
    for a in audits:
        evals = (a.brief_json or {}).get("rule_evaluations") or []
        for ev in evals:
            st = str(ev.get("status", "")).upper()
            if st == "PASS":
                pass_cnt += 1
                total_rules += 1
            elif st in ("BREACH", "UNKNOWN", "INSUFFICIENT_EVIDENCE"):
                total_rules += 1
    compliance_score_pct = round((pass_cnt / total_rules) * 100.0, 1) if total_rules else 0.0

    approved_count = sum(1 for s in subs if s.status == "ADMIN_APPROVED")
    returned_subs = [s for s in subs if s.status == "ADMIN_RETURNED"]
    returned_items = [
        ReturnedItemOut(
            submission_id=s.id,
            client_id=s.client_id,
            file_id=client_map[s.client_id].file_id if s.client_id in client_map else None,
            client_name=client_map[s.client_id].display_name if s.client_id in client_map else "Client",
            decision=s.decision,
            admin_notes=s.admin_notes,
            returned_at=s.reviewed_at or s.submitted_at,
            reviewed_by=s.reviewed_by,
        )
        for s in returned_subs
    ]

    ledger = db.query(WalletLedger).filter(WalletLedger.user_id == user.id).all()
    total_deducted = sum(t.amount_inr for t in ledger if t.transaction_type == "DEDUCTION")

    today = datetime.now(timezone.utc).date()
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    day_counts = {d: 0 for d in days}
    for a in audits:
        dt = a.created_at
        d = (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)).date()
        if d in day_counts:
            day_counts[d] += 1

    return UnderwriterActivityOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        designation=getattr(user, "designation", "Junior Underwriter"),
        is_flagged_for_termination=bool(getattr(user, "is_flagged_for_termination", False)),
        termination_reason=getattr(user, "termination_reason", None),
        is_terminated=bool(getattr(user, "is_terminated", False)),
        assigned_clients=len(clients),
        completed_assessments=len(audits),
        submitted_files=len(subs),
        approved_count=approved_count,
        returned_count=len(returned_subs),
        compliance_score_pct=compliance_score_pct,
        wallet_balance_inr=int(getattr(user, "wallet_balance_inr", 0) or 0),
        total_deducted_inr=total_deducted,
        returned_items=returned_items,
        weekly_activity=[
            {"date": d.isoformat(), "label": d.strftime("%a"), "count": day_counts[d]}
            for d in days
        ],
    )


@router.get("/wallets", response_model=list[UnderwriterWalletOut])
def list_underwriter_wallets(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[UnderwriterWalletOut]:
    underwriters = db.query(User).filter(User.role == "UNDERWRITER").order_by(User.created_at.asc()).all()
    if not underwriters:
        return []
    u_ids = [u.id for u in underwriters]
    subs = db.query(UnderwriterSubmission).filter(UnderwriterSubmission.underwriter_id.in_(u_ids)).all()
    ledgers = (
        db.query(WalletLedger)
        .filter(WalletLedger.user_id.in_(u_ids))
        .order_by(WalletLedger.created_at.desc())
        .all()
    )

    subs_by_user: dict[str, list[UnderwriterSubmission]] = {}
    for s in subs:
        subs_by_user.setdefault(s.underwriter_id, []).append(s)

    ledger_by_user: dict[str, list[WalletLedger]] = {}
    for t in ledgers:
        ledger_by_user.setdefault(t.user_id, []).append(t)

    out: list[UnderwriterWalletOut] = []
    for u in underwriters:
        u_subs = subs_by_user.get(u.id, [])
        u_ledger = ledger_by_user.get(u.id, [])
        total_credited = sum(int(t.amount_inr) for t in u_ledger if t.transaction_type == "CREDIT")
        total_deducted = sum(int(t.amount_inr) for t in u_ledger if t.transaction_type == "DEDUCTION")
        live_balance = total_credited - total_deducted
        out.append(
            UnderwriterWalletOut(
                user_id=u.id,
                full_name=u.full_name,
                email=u.email,
                designation=getattr(u, "designation", "Junior Underwriter"),
                wallet_balance_inr=live_balance,
                verified_files_count=len(u_subs),
                submitted_files_count=len(u_subs),
                returned_count=sum(1 for s in u_subs if s.status == "ADMIN_RETURNED"),
                total_credited_inr=total_credited,
                total_deducted_inr=total_deducted,
                is_flagged_for_termination=bool(getattr(u, "is_flagged_for_termination", False)),
                termination_reason=getattr(u, "termination_reason", None),
                is_terminated=bool(getattr(u, "is_terminated", False)),
                transactions=[
                    WalletTransactionOut(
                        id=t.id,
                        user_id=t.user_id,
                        transaction_type=t.transaction_type,
                        amount_inr=t.amount_inr,
                        reason=t.reason,
                        created_by=t.created_by,
                        created_at=t.created_at,
                    )
                    for t in u_ledger[:15]
                ],
            )
        )
    return out


@router.post("/wallets/{user_id}/deduct", response_model=UnderwriterWalletOut)
def deduct_underwriter_wallet(
    user_id: str,
    payload: WalletDeductionRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UnderwriterWalletOut:
    user = db.query(User).filter(User.id == user_id, User.role == "UNDERWRITER").first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Underwriter not found.")

    entry = WalletLedger(
        user_id=user.id,
        transaction_type="DEDUCTION",
        amount_inr=payload.amount_inr,
        reason=payload.reason.strip(),
        created_by=admin.email,
    )
    user.wallet_balance_inr = int(getattr(user, "wallet_balance_inr", 0) or 0) - int(payload.amount_inr)
    db.add(entry)
    db.commit()
    db.refresh(user)

    u_subs = db.query(UnderwriterSubmission).filter(UnderwriterSubmission.underwriter_id == user.id).all()
    u_ledger = (
        db.query(WalletLedger)
        .filter(WalletLedger.user_id == user.id)
        .order_by(WalletLedger.created_at.desc())
        .all()
    )
    total_credited = sum(int(t.amount_inr) for t in u_ledger if t.transaction_type == "CREDIT")
    total_deducted = sum(int(t.amount_inr) for t in u_ledger if t.transaction_type == "DEDUCTION")
    live_balance = total_credited - total_deducted
    if user.wallet_balance_inr != live_balance:
        user.wallet_balance_inr = live_balance
        db.commit()
    return UnderwriterWalletOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        designation=getattr(user, "designation", "Junior Underwriter"),
        wallet_balance_inr=live_balance,
        verified_files_count=len(u_subs),
        submitted_files_count=len(u_subs),
        returned_count=sum(1 for s in u_subs if s.status == "ADMIN_RETURNED"),
        total_credited_inr=total_credited,
        total_deducted_inr=total_deducted,
        is_flagged_for_termination=bool(getattr(user, "is_flagged_for_termination", False)),
        termination_reason=getattr(user, "termination_reason", None),
        is_terminated=bool(getattr(user, "is_terminated", False)),
        transactions=[
            WalletTransactionOut(
                id=t.id,
                user_id=t.user_id,
                transaction_type=t.transaction_type,
                amount_inr=t.amount_inr,
                reason=t.reason,
                created_by=t.created_by,
                created_at=t.created_at,
            )
            for t in u_ledger[:15]
        ],
    )


@router.get("/profile/stats", response_model=AdminProfileStatsOut)
def get_admin_profile_stats(
    range_days: int = Query(default=7, ge=1, le=90),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminProfileStatsOut:
    all_subs = db.query(UnderwriterSubmission).all()
    all_clients = db.query(Client).all()
    underwriter_ids = {
        u.id
        for u in db.query(User).filter(User.role == "UNDERWRITER").all()
    }

    files_approved = sum(1 for s in all_subs if s.status == "ADMIN_APPROVED")
    files_returned = sum(1 for s in all_subs if s.status == "ADMIN_RETURNED")
    total_reviewed = files_approved + files_returned
    approval_rate_pct = round((files_approved / total_reviewed) * 100.0, 1) if total_reviewed > 0 else 0.0

    clients_created_assigned = len(all_clients)
    assigned_clients_count = sum(1 for c in all_clients if c.underwriter_id in underwriter_ids)
    active_underwriters = (
        db.query(User)
        .filter(User.role == "UNDERWRITER", User.is_terminated == False)  # noqa: E712
        .count()
    )
    flagged_underwriters = (
        db.query(User)
        .filter(User.role == "UNDERWRITER", User.is_flagged_for_termination == True)  # noqa: E712
        .count()
    )
    open_support_tickets = db.query(SupportTicket).filter(SupportTicket.status != "CLOSED").count()
    total_deductions_count = db.query(WalletLedger).filter(WalletLedger.transaction_type == "DEDUCTION").count()

    today = datetime.now(timezone.utc).date()
    bucket_days = [today - timedelta(days=offset) for offset in range(range_days - 1, -1, -1)]
    approved_by_day = {d: 0 for d in bucket_days}
    returned_by_day = {d: 0 for d in bucket_days}
    created_by_day = {d: 0 for d in bucket_days}

    def _to_date(dt: datetime | None):
        if dt is None:
            return None
        return (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)).date()

    for s in all_subs:
        d = _to_date(s.reviewed_at or s.submitted_at)
        if s.status == "ADMIN_APPROVED" and d in approved_by_day:
            approved_by_day[d] += 1
        elif s.status == "ADMIN_RETURNED" and d in returned_by_day:
            returned_by_day[d] += 1

    for c in all_clients:
        d = _to_date(c.created_at)
        if d in created_by_day:
            created_by_day[d] += 1

    daily_activity = [
        AdminDailyActivityPoint(
            date=d.isoformat(),
            label=d.strftime("%a") if range_days <= 7 else d.strftime("%d %b"),
            approved_count=approved_by_day[d],
            returned_count=returned_by_day[d],
            clients_created_count=created_by_day[d],
        )
        for d in bucket_days
    ]

    return AdminProfileStatsOut(
        files_approved=files_approved,
        files_returned=files_returned,
        clients_created_assigned=clients_created_assigned,
        active_underwriters=active_underwriters,
        flagged_underwriters=flagged_underwriters,
        open_support_tickets=open_support_tickets,
        total_deductions_count=total_deductions_count,
        approval_rate_pct=approval_rate_pct,
        total_submissions_reviewed=total_reviewed,
        assigned_clients_count=assigned_clients_count,
        range_days=range_days,
        daily_activity=daily_activity,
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
    client: Client | None,
    uw: User | None,
    audit: AssessmentAudit | None,
    returned_count_for_uw: int = 0,
) -> UnderwriterSubmissionOut:
    return UnderwriterSubmissionOut(
        id=sub.id,
        client_id=sub.client_id,
        file_id=client.file_id if client else None,
        client_name=client.display_name if client else "Client",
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
        returned_count_for_underwriter=returned_count_for_uw,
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
        c.id: c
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

    returned_counts: dict[str, int] = {}
    for r in rows:
        if r.status == "ADMIN_RETURNED":
            returned_counts[r.underwriter_id] = returned_counts.get(r.underwriter_id, 0) + 1

    return [
        _serialize_admin_submission(
            r,
            client=client_map.get(r.client_id),
            uw=user_map.get(r.underwriter_id),
            audit=audit_map.get(r.assessment_id) if r.assessment_id else None,
            returned_count_for_uw=returned_counts.get(r.underwriter_id, 0),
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
    ret_cnt = (
        db.query(UnderwriterSubmission)
        .filter(
            UnderwriterSubmission.underwriter_id == sub.underwriter_id,
            UnderwriterSubmission.status == "ADMIN_RETURNED",
        )
        .count()
    )
    return _serialize_admin_submission(
        sub,
        client=client,
        uw=uw,
        audit=audit,
        returned_count_for_uw=ret_cnt,
    )
