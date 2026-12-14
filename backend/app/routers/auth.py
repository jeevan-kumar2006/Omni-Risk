"""Authentication endpoints (`/api/auth/login`, `/api/auth/me`) with brute-force rate limiting."""

from __future__ import annotations

import time
from collections import OrderedDict, deque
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
_FAILED_ATTEMPTS: OrderedDict[str, deque[float]] = OrderedDict()


def reset_login_rate_limiter() -> None:
    """Clear in-memory failed login counters (used in automated tests)."""
    with _RATE_LOCK:
        _FAILED_ATTEMPTS.clear()


def _client_key(request: Request) -> str:
    """Resolve client IP safely; ignore X-Forwarded-For unless peer is an explicitly trusted proxy."""
    settings = get_settings()
    peer_ip = request.client.host if request.client else "unknown"
    if settings.TRUST_PROXY_HEADERS and peer_ip in settings.trusted_proxy_ips_set:
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            candidate = forwarded.split(",")[0].strip()
            if candidate:
                return candidate
    return peer_ip


def _prune_and_evict_locked(cutoff: float, max_buckets: int) -> None:
    stale_keys: list[str] = []
    for k, dq in _FAILED_ATTEMPTS.items():
        while dq and dq[0] < cutoff:
            dq.popleft()
        if not dq:
            stale_keys.append(k)
    for k in stale_keys:
        _FAILED_ATTEMPTS.pop(k, None)
    cap = max(1, max_buckets)
    while len(_FAILED_ATTEMPTS) > cap:
        _FAILED_ATTEMPTS.popitem(last=False)


def _prune_and_check_rate_limit(
    keys: str | list[str],
    max_attempts: int,
    window_seconds: int,
    max_buckets: int = 5000,
) -> None:
    key_list = [keys] if isinstance(keys, str) else keys
    now = time.monotonic()
    cutoff = now - max(1, window_seconds)
    with _RATE_LOCK:
        _prune_and_evict_locked(cutoff, max_buckets)
        for key in key_list:
            dq = _FAILED_ATTEMPTS.get(key)
            if dq is not None and len(dq) >= max_attempts:
                _FAILED_ATTEMPTS.move_to_end(key)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many failed login attempts. Please wait before retrying.",
                )


def _record_failed_attempt(
    keys: str | list[str],
    window_seconds: int = 300,
    max_buckets: int = 5000,
) -> None:
    key_list = [keys] if isinstance(keys, str) else keys
    now = time.monotonic()
    cutoff = now - max(1, window_seconds)
    with _RATE_LOCK:
        _prune_and_evict_locked(cutoff, max_buckets)
        cap = max(1, max_buckets)
        for key in key_list:
            if key not in _FAILED_ATTEMPTS and len(_FAILED_ATTEMPTS) >= cap:
                _FAILED_ATTEMPTS.popitem(last=False)
            dq = _FAILED_ATTEMPTS.setdefault(key, deque())
            dq.append(now)
            _FAILED_ATTEMPTS.move_to_end(key)


def _clear_attempts(keys: str | list[str]) -> None:
    key_list = [keys] if isinstance(keys, str) else keys
    with _RATE_LOCK:
        for key in key_list:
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
    email_norm = payload.email.strip().lower()
    rate_keys = [f"ip:{_client_key(request)}", f"acct:{email_norm}"]
    _prune_and_check_rate_limit(
        rate_keys,
        max_attempts=settings.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds=settings.AUTH_RATE_LIMIT_WINDOW_SECONDS,
        max_buckets=settings.AUTH_RATE_LIMIT_MAX_BUCKETS,
    )

    user = db.query(User).filter(User.email == email_norm).first()
    if user is None or not verify_password(payload.password, user.hashed_password):
        _record_failed_attempt(
            rate_keys,
            window_seconds=settings.AUTH_RATE_LIMIT_WINDOW_SECONDS,
            max_buckets=settings.AUTH_RATE_LIMIT_MAX_BUCKETS,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if getattr(user, "is_terminated", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account access has been revoked by an administrator.",
        )

    _clear_attempts(rate_keys)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=_to_user_response(db, user))


@router.get("/me", response_model=UserResponse)
def read_current_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    return _to_user_response(db, current_user)


_MAX_AVATAR_BYTES = 150 * 1024  # 150 KB strict base64 payload cap


@router.patch("/me/avatar", response_model=UserResponse)
def update_my_avatar(
    payload: AvatarUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    if payload.avatar_url and len(payload.avatar_url.encode("utf-8")) > _MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Avatar image payload exceeds the 150 KB maximum limit. Please upload a smaller image.",
        )
    current_user.avatar_url = payload.avatar_url
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return _to_user_response(db, current_user)
