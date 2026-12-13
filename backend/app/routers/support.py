"""Support & Escalation Ticket endpoints (Underwriter -> Admin workflow)."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.security import get_current_user
from app.database import get_db
from app.models import Client, SupportTicket, SupportTicketMessage, User
from app.schemas.support import (
    SupportTicketCreateRequest,
    SupportTicketMessageOut,
    SupportTicketOut,
    SupportTicketReplyRequest,
    SupportTicketUpdateRequest,
)

router = APIRouter(prefix="/api/support", tags=["Support & Escalations"])


def _serialize_ticket(ticket: SupportTicket, include_messages: bool = True) -> SupportTicketOut:
    creator_name = ticket.creator.full_name if ticket.creator else "Unknown User"
    creator_email = ticket.creator.email if ticket.creator else ""
    client_name = ticket.client.display_name if ticket.client else None
    msgs = ticket.messages or []
    return SupportTicketOut(
        id=ticket.id,
        ticket_number=ticket.ticket_number,
        created_by_user_id=ticket.created_by_user_id,
        created_by_name=creator_name,
        created_by_email=creator_email,
        client_id=ticket.client_id,
        client_name=client_name,
        clause_id=ticket.clause_id,
        subject=ticket.subject,
        category=ticket.category,  # type: ignore[arg-type]
        description=ticket.description,
        status=ticket.status,  # type: ignore[arg-type]
        closed_by_admin=bool(getattr(ticket, "closed_by_admin", False)),
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
        message_count=len(msgs),
        messages=[
            SupportTicketMessageOut(
                id=m.id,
                ticket_id=m.ticket_id,
                sender_id=m.sender_id,
                sender_name=m.sender_name,
                sender_role=m.sender_role,
                body=m.body,
                created_at=m.created_at,
            )
            for m in msgs
        ]
        if include_messages
        else [],
    )


def _get_accessible_ticket(ticket_id: str, user: User, db: Session) -> SupportTicket:
    ticket = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    if user.role != "ADMIN" and ticket.created_by_user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this support ticket.",
        )
    return ticket


@router.get("/tickets", response_model=list[SupportTicketOut])
def list_tickets(
    status_filter: str | None = Query(default=None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SupportTicketOut]:
    query = db.query(SupportTicket)
    if current_user.role != "ADMIN":
        query = query.filter(SupportTicket.created_by_user_id == current_user.id)
    if status_filter and status_filter.upper() in ("OPEN", "WAITING_ON_USER", "CLOSED"):
        query = query.filter(SupportTicket.status == status_filter.upper())
    tickets = query.order_by(SupportTicket.updated_at.desc(), SupportTicket.ticket_number.desc()).all()
    return [_serialize_ticket(t, include_messages=True) for t in tickets]


@router.post("/tickets", response_model=SupportTicketOut, status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: SupportTicketCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SupportTicketOut:
    if current_user.role == "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot raise support tickets.",
        )

    active_count = (
        db.query(SupportTicket)
        .filter(
            SupportTicket.created_by_user_id == current_user.id,
            SupportTicket.status != "CLOSED",
        )
        .count()
    )
    if active_count >= 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active ticket limit reached (3/3). Close an existing ticket individually before opening a new one.",
        )

    client_id = payload.client_id or None
    if client_id:
        client = db.query(Client).filter(Client.id == client_id).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Referenced client not found.")
        if current_user.role != "ADMIN" and client.underwriter_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot link a ticket to a client outside your workspace.",
            )

    max_num = db.query(func.max(SupportTicket.ticket_number)).scalar() or 0
    now = datetime.now(timezone.utc)
    ticket = SupportTicket(
        ticket_number=int(max_num) + 1,
        created_by_user_id=current_user.id,
        client_id=client_id,
        clause_id=payload.clause_id.strip().upper() if payload.clause_id else None,
        subject=payload.subject.strip(),
        category=payload.category,
        description=payload.description.strip(),
        status="OPEN",
        created_at=now,
        updated_at=now,
    )
    db.add(ticket)
    db.flush()

    initial_message = SupportTicketMessage(
        ticket_id=ticket.id,
        sender_id=current_user.id,
        sender_name=current_user.full_name,
        sender_role=current_user.role,
        body=payload.description.strip(),
        created_at=now,
    )
    db.add(initial_message)
    db.commit()
    db.refresh(ticket)
    return _serialize_ticket(ticket, include_messages=True)


@router.get("/tickets/{ticket_id}", response_model=SupportTicketOut)
def get_ticket(
    ticket_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SupportTicketOut:
    ticket = _get_accessible_ticket(ticket_id, current_user, db)
    return _serialize_ticket(ticket, include_messages=True)


def _enforce_underwriter_active_cap(user_id: str, db: Session) -> None:
    active_count = (
        db.query(SupportTicket)
        .filter(
            SupportTicket.created_by_user_id == user_id,
            SupportTicket.status != "CLOSED",
        )
        .count()
    )
    if active_count >= 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active ticket limit reached (3/3). Please close an existing ticket individually before opening or reopening another.",
        )


@router.post("/tickets/{ticket_id}/reply", response_model=SupportTicketOut)
def reply_to_ticket(
    ticket_id: str,
    payload: SupportTicketReplyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SupportTicketOut:
    ticket = _get_accessible_ticket(ticket_id, current_user, db)
    if current_user.role != "ADMIN" and ticket.status == "CLOSED":
        if getattr(ticket, "closed_by_admin", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This ticket was force-closed by an administrator and cannot be reopened.",
            )
        _enforce_underwriter_active_cap(current_user.id, db)

    now = datetime.now(timezone.utc)
    msg = SupportTicketMessage(
        ticket_id=ticket.id,
        sender_id=current_user.id,
        sender_name=current_user.full_name,
        sender_role=current_user.role,
        body=payload.body.strip(),
        created_at=now,
    )
    db.add(msg)

    if current_user.role == "ADMIN":
        if ticket.status != "CLOSED":
            ticket.status = "WAITING_ON_USER"
    else:
        ticket.status = "OPEN"

    ticket.updated_at = now
    db.commit()
    db.refresh(ticket)
    return _serialize_ticket(ticket, include_messages=True)


@router.patch("/tickets/{ticket_id}", response_model=SupportTicketOut)
def update_ticket_status(
    ticket_id: str,
    payload: SupportTicketUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SupportTicketOut:
    ticket = _get_accessible_ticket(ticket_id, current_user, db)
    if current_user.role != "ADMIN" and payload.status == "WAITING_ON_USER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators can set WAITING_ON_USER status.",
        )
    if current_user.role != "ADMIN" and ticket.status == "CLOSED" and payload.status != "CLOSED":
        if getattr(ticket, "closed_by_admin", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This ticket was force-closed by an administrator and cannot be reopened.",
            )
        _enforce_underwriter_active_cap(current_user.id, db)

    if current_user.role == "ADMIN" and payload.status == "CLOSED":
        ticket.closed_by_admin = True
    elif payload.status != "CLOSED":
        ticket.closed_by_admin = False
    ticket.status = payload.status
    ticket.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ticket)
    return _serialize_ticket(ticket, include_messages=True)
