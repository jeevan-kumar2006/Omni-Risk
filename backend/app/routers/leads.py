"""Public landing-page Contact-the-Team lead capture & Admin New Client conversion endpoints."""

from __future__ import annotations

import time
from collections import OrderedDict, deque
from datetime import datetime, timezone
from threading import Lock

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth.security import require_admin
from app.config import get_settings
from app.database import get_db
from app.models import Client, ClientLead, ClientStepData, User, _generate_file_id
from app.schemas.leads import (
    ClientLeadConvertRequest,
    ClientLeadConvertResponse,
    ClientLeadCreateRequest,
    ClientLeadOut,
    ClientLeadStatusUpdateRequest,
)

router = APIRouter(tags=["Incoming Client Leads"])

# Lightweight thread-safe in-memory rate limiter for public lead submissions (15 per 60s per IP)
_LEAD_RATE_WINDOW_SEC = 60.0
_LEAD_RATE_MAX_REQUESTS = 15
_LEAD_RATE_MAX_BUCKETS = 5000
_LEAD_RATE_LOCK = Lock()
_lead_hits: OrderedDict[str, deque[float]] = OrderedDict()


def _extract_client_ip(request: Request) -> str:
    settings = get_settings()
    peer_ip = (request.client.host if request.client else "unknown") or "unknown"
    if settings.TRUST_PROXY_HEADERS and peer_ip in settings.trusted_proxy_ips_set:
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            first_hop = forwarded.split(",")[0].strip()
            if first_hop:
                return first_hop
    return peer_ip


def _check_public_rate_limit(request: Request) -> None:
    ip = _extract_client_ip(request)
    now = time.monotonic()
    cutoff = now - _LEAD_RATE_WINDOW_SEC
    with _LEAD_RATE_LOCK:
        stale_ips: list[str] = []
        for k, dq in _lead_hits.items():
            while dq and dq[0] < cutoff:
                dq.popleft()
            if not dq:
                stale_ips.append(k)
        for k in stale_ips:
            _lead_hits.pop(k, None)
        while len(_lead_hits) > _LEAD_RATE_MAX_BUCKETS:
            _lead_hits.popitem(last=False)

        bucket = _lead_hits.get(ip)
        if bucket is None:
            if len(_lead_hits) >= _LEAD_RATE_MAX_BUCKETS:
                _lead_hits.popitem(last=False)
            bucket = deque()
            _lead_hits[ip] = bucket
        else:
            _lead_hits.move_to_end(ip)

        if len(bucket) >= _LEAD_RATE_MAX_REQUESTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many inquiries submitted from this network. Please wait a minute and try again.",
            )
        bucket.append(now)


def _generate_unique_file_id(db: Session) -> str:
    for _ in range(25):
        candidate = _generate_file_id()
        if not db.query(Client.id).filter(Client.file_id == candidate).first():
            return candidate
    raise RuntimeError("Failed to allocate unique 15-digit File ID.")


def _serialize_lead(lead: ClientLead) -> ClientLeadOut:
    return ClientLeadOut(
        id=lead.id,
        company_name=lead.company_name,
        contact_name=lead.contact_name,
        email=lead.email,
        phone=lead.phone,
        city_state=lead.city_state,
        business_type=lead.business_type,
        notes=lead.notes,
        status=lead.status,  # type: ignore[arg-type]
        onboarded_client_id=lead.onboarded_client_id,
        onboarded_file_id=lead.onboarded_file_id,
        created_at=lead.created_at,
        updated_at=lead.updated_at,
    )


@router.post("/api/leads", response_model=ClientLeadOut, status_code=status.HTTP_201_CREATED)
def submit_public_lead(
    payload: ClientLeadCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ClientLeadOut:
    """Public endpoint (no authentication required) for prospective clients to contact the underwriting team."""
    _check_public_rate_limit(request)
    lead = ClientLead(
        company_name=payload.company_name,
        contact_name=payload.contact_name,
        email=payload.email,
        phone=payload.phone,
        city_state=(payload.city_state or "").strip() or None,
        business_type=(payload.business_type or "").strip() or None,
        notes=(payload.notes or "").strip() or None,
        status="NEW",
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return _serialize_lead(lead)


@router.get("/api/admin/leads", response_model=list[ClientLeadOut])
def list_admin_leads(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ClientLeadOut]:
    """Admin-only list of incoming prospective client inquiries (newest first)."""
    rows = db.query(ClientLead).order_by(ClientLead.created_at.desc()).all()
    return [_serialize_lead(r) for r in rows]


@router.patch("/api/admin/leads/{lead_id}", response_model=ClientLeadOut)
def update_admin_lead_status(
    lead_id: str,
    payload: ClientLeadStatusUpdateRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ClientLeadOut:
    """Admin-only status transition (NEW / CONTACTED / ONBOARDED)."""
    lead = db.query(ClientLead).filter(ClientLead.id == lead_id).first()
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead inquiry not found.")
    lead.status = payload.status
    lead.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(lead)
    return _serialize_lead(lead)


@router.post("/api/admin/leads/{lead_id}/convert", response_model=ClientLeadConvertResponse, status_code=status.HTTP_201_CREATED)
def convert_lead_to_client(
    lead_id: str,
    payload: ClientLeadConvertRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ClientLeadConvertResponse:
    """Admin-only conversion: creates an official Client with 15-digit File ID, assigns to an underwriter, and marks lead ONBOARDED."""
    lead = db.query(ClientLead).filter(ClientLead.id == lead_id).first()
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead inquiry not found.")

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

    display_name = (payload.display_name or lead.company_name).strip()
    file_id = _generate_unique_file_id(db)
    client = Client(
        file_id=file_id,
        underwriter_id=target_uw_id,
        created_by_admin_id=admin.id,
        display_name=display_name,
        slug=None,
    )
    db.add(client)
    db.flush()
    for step_num in (1, 2, 3, 4):
        db.add(ClientStepData(client_id=client.id, step_number=step_num, status="PENDING"))

    lead.status = "ONBOARDED"
    lead.onboarded_client_id = client.id
    lead.onboarded_file_id = client.file_id
    lead.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(lead)
    db.refresh(client)

    return ClientLeadConvertResponse(
        lead=_serialize_lead(lead),
        client_id=client.id,
        file_id=client.file_id,
        display_name=client.display_name,
        underwriter_id=client.underwriter_id,
    )
