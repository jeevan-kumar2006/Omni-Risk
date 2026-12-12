"""Authentication endpoints (`/api/auth/login`, `/api/auth/me`) with brute-force rate limiting."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth.security import create_access_token, get_current_user, verify_password
from app.config import get_settings
from app.database import get_db
from app.models import AssessmentAudit, Client, User
from app.schemas.auth import AvatarUpdateRequest, LoginRequest, TokenResponse, UserResponse

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

_RATE_LOCK = Lock()
_FAILED_ATTEMPTS: dict[str, deque[float]] = defaultdict(deque)


def reset_login_rate_limiter() -> None:
    """Clear in-memory failed login counters (used in automated tests)."""
    with _RATE_LOCK:
        _FAILED_ATTEMPTS.clear()


def _client_key(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _prune_and_check_rate_limit(key: str, max_attempts: int, window_seconds: int) -> None:
    now = time.monotonic()
    cutoff = now - max(1, window_seconds)
    with _RATE_LOCK:
        dq = _FAILED_ATTEMPTS[key]
        while dq and dq[0] < cutoff:
            dq.popleft()
        if len(dq) >= max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed login attempts. Please wait before retrying.",
            )


def _record_failed_attempt(key: str) -> None:
    with _RATE_LOCK:
        _FAILED_ATTEMPTS[key].append(time.monotonic())


def _clear_attempts(key: str) -> None:
    with _RATE_LOCK:
        _FAILED_ATTEMPTS.pop(key, None)


def _to_user_response(db: Session, user: User) -> UserResponse:
    client_count = db.query(Client).filter(Client.underwriter_id == user.id).count()
    assessment_count = db.query(AssessmentAudit).filter(AssessmentAudit.underwriter_id == user.id).count()
    return UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        designation=getattr(user, "designation", None) or ("Admin" if user.role == "ADMIN" else "Junior Underwriter"),
        wallet_balance_inr=int(getattr(user, "wallet_balance_inr", 0) or 0),
        is_flagged_for_termination=bool(getattr(user, "is_flagged_for_termination", False)),
        termination_reason=getattr(user, "termination_reason", None),
        is_terminated=bool(getattr(user, "is_terminated", False)),
        avatar_url=user.avatar_url,
        created_at=user.created_at,
        client_count=client_count,
        assessment_count=assessment_count,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    settings = get_settings()
    rate_key = _client_key(request)
    _prune_and_check_rate_limit(
        rate_key,
        max_attempts=settings.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds=settings.AUTH_RATE_LIMIT_WINDOW_SECONDS,
    )

    email_norm = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email_norm).first()
    if user is None or not verify_password(payload.password, user.hashed_password):
        _record_failed_attempt(rate_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if getattr(user, "is_terminated", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account access has been revoked by an administrator.",
        )

    _clear_attempts(rate_key)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=_to_user_response(db, user))


@router.get("/me", response_model=UserResponse)
def read_current_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    return _to_user_response(db, current_user)


@router.patch("/me/avatar", response_model=UserResponse)
def update_my_avatar(
    payload: AvatarUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    current_user.avatar_url = payload.avatar_url
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return _to_user_response(db, current_user)
