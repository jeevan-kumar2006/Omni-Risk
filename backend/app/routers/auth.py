"""Authentication endpoints (`/api/auth/login`, `/api/auth/me`)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth.security import create_access_token, get_current_user, verify_password
from app.database import get_db
from app.models import AssessmentAudit, Client, User
from app.schemas.auth import LoginRequest, TokenResponse, UserResponse

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _to_user_response(db: Session, user: User) -> UserResponse:
    client_count = db.query(Client).filter(Client.underwriter_id == user.id).count()
    assessment_count = db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == user.id).count()
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        created_at=user.created_at,
        client_count=client_count,
        assessment_count=assessment_count,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    email_norm = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email_norm).first()
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=_to_user_response(db, user))


@router.get("/me", response_model=UserResponse)
def read_current_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    return _to_user_response(db, current_user)
