"""ADMIN-only guideline management & user oversight endpoints."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.security import hash_password, require_admin
from app.database import get_db
from app.models import AssessmentAudit, Client, User
from app.schemas.auth import UserCreate, UserResponse
from app.services.pdf_parser import extract_pdf_text
from app.services.underwriting.rule_registry import get_active_policy_config, update_policy_parameters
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
) -> GuidelineClauseOut:
    """Live-edit a single Indian P&C rule clause in ChromaDB and update validated policy parameters."""
    if payload.parameters is not None:
        try:
            update_policy_parameters(
                clause_id=clause_id,
                parameters=payload.parameters,
                effective_date=payload.effective_date,
                persist_file=False,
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
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[UserResponse]:
    users = db.query(User).order_by(User.created_at.asc()).all()
    results: list[UserResponse] = []
    for u in users:
        results.append(
            UserResponse(
                id=u.id,
                email=u.email,
                full_name=u.full_name,
                role=u.role,  # type: ignore[arg-type]
                created_at=u.created_at,
                client_count=db.query(Client).filter(Client.underwriter_id == u.id).count(),
                assessment_count=db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == u.id).count(),
            )
        )
    return results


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
