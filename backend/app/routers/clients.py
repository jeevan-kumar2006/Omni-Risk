"""Underwriter client workspace, 4-step PDF upload/skip, and risk assessment endpoints."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.auth.security import get_current_user, get_owned_client
from app.config import get_settings
from app.database import get_db
from app.models import AssessmentAudit, Client, ClientStepData, User
from app.schemas.risk_brief import IndianRiskBrief
from app.schemas.steps import (
    ClientCreateRequest,
    ClientDetailResponse,
    ClientSummaryResponse,
    StepPatchRequest,
    StepSkipRequest,
    StepStateResponse,
)
from app.services.pdf_parser import (
    build_skipped_step_payload,
    extract_pdf_text,
    parse_step_pdf,
    validate_step_patch,
)
from app.services.risk_engine import run_client_risk_assessment
from app.services.vector_store import get_vector_store

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/clients", tags=["Clients & Risk Assessment"])


def _validate_step_number(step_number: int) -> None:
    if step_number not in (1, 2, 3, 4):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="step_number must be between 1 and 4.",
        )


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
    return ClientDetailResponse(
        id=client.id,
        underwriter_id=client.underwriter_id,
        display_name=client.display_name,
        slug=client.slug,
        created_at=client.created_at,
        updated_at=client.updated_at,
        steps=steps,
        latest_assessment=latest_audit.brief_json if latest_audit else None,
    )


@router.get("", response_model=list[ClientSummaryResponse])
def list_clients(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ClientSummaryResponse]:
    query = db.query(Client)
    if current_user.role != "ADMIN":
        query = query.filter(Client.underwriter_id == current_user.id)
    clients = query.order_by(Client.created_at.asc()).all()

    summaries: list[ClientSummaryResponse] = []
    for c in clients:
        steps = db.query(ClientStepData).filter(ClientStepData.client_id == c.id).all()
        completed = sum(1 for s in steps if s.status in {"UPLOADED", "MANUAL", "SKIPPED"})
        skipped = sum(1 for s in steps if s.status == "SKIPPED")
        latest_audit = (
            db.query(AssessmentAudit)
            .filter(AssessmentAudit.client_id == c.id)
            .order_by(AssessmentAudit.created_at.desc())
            .first()
        )
        summaries.append(
            ClientSummaryResponse(
                id=c.id,
                underwriter_id=c.underwriter_id,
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


@router.post("", response_model=ClientDetailResponse, status_code=status.HTTP_201_CREATED)
def create_client(
    payload: ClientCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ClientDetailResponse:
    client = Client(
        underwriter_id=current_user.id,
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


@router.get("/{client_id}", response_model=ClientDetailResponse)
def get_client(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> ClientDetailResponse:
    return _serialize_client_detail(db, client)


@router.delete("/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_client(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> None:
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
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> StepStateResponse:
    """Immediately parse PDF, persist Step JSON to SQLite, and embed into `client_documents`."""
    _validate_step_number(step_number)
    filename = file.filename or f"step_{step_number}.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF documents (.pdf) are accepted for onboarding steps.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded PDF file is empty.")

    try:
        raw_text = extract_pdf_text(file_bytes)
        parsed_json = parse_step_pdf(step_number, raw_text, filename)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    settings = get_settings()
    if settings.has_gemini_api_key:
        try:
            get_vector_store().upsert_client_document(
                client_id=client.id,
                underwriter_id=client.underwriter_id,
                step_number=step_number,
                source_document=filename,
                raw_text=raw_text,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to embed client document into ChromaDB: {exc}",
            ) from exc

    step_row = (
        db.query(ClientStepData)
        .filter(ClientStepData.client_id == client.id, ClientStepData.step_number == step_number)
        .first()
    )
    if step_row is None:
        step_row = ClientStepData(client_id=client.id, step_number=step_number)
        db.add(step_row)

    step_row.status = "UPLOADED"
    step_row.source_document = filename
    step_row.raw_text = raw_text
    step_row.extracted_json = parsed_json
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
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
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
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
    client.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(step_row)

    return StepStateResponse(
        step_number=step_row.step_number,
        status=step_row.status,  # type: ignore[arg-type]
        source_document=step_row.source_document,
        extracted_json=step_row.extracted_json,
        updated_at=step_row.updated_at,
    )


@router.post("/{client_id}/assess", response_model=IndianRiskBrief)
def assess_client(
    client: Client = Depends(get_owned_client),
    db: Session = Depends(get_db),
) -> IndianRiskBrief:
    """Run <10s split-pipeline RAG cross-verification from pre-extracted Step 1-4 JSONs."""
    try:
        return run_client_risk_assessment(db=db, client=client)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
