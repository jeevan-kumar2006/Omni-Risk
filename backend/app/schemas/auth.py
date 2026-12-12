"""Authentication and RBAC Pydantic v2 schemas."""

from datetime import datetime
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

RoleType = Literal["ADMIN", "UNDERWRITER"]
EMAIL_PATTERN = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=4, max_length=128)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, value: str) -> str:
        norm = value.strip().lower()
        if not EMAIL_PATTERN.match(norm):
            raise ValueError("Invalid email address format.")
        return norm


class UserCreate(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    role: RoleType = "UNDERWRITER"
    designation: str | None = Field(default=None, max_length=64)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, value: str) -> str:
        norm = value.strip().lower()
        if not EMAIL_PATTERN.match(norm):
            raise ValueError("Invalid email address format.")
        return norm

    @field_validator("password")
    @classmethod
    def _validate_strong_password(cls, value: str) -> str:
        if not re.search(r"[A-Z]", value) or not re.search(r"[a-z]", value) or not re.search(r"[0-9]", value):
            raise ValueError("Password must be at least 8 characters and include uppercase, lowercase, and a digit.")
        return value


class UserUpdateRequest(BaseModel):
    email: str | None = Field(default=None, min_length=3, max_length=255)
    full_name: str | None = Field(default=None, min_length=2, max_length=255)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    designation: str | None = Field(default=None, max_length=64)
    is_flagged_for_termination: bool | None = None
    termination_reason: str | None = Field(default=None, max_length=1000)
    is_terminated: bool | None = None

    @field_validator("email")
    @classmethod
    def _validate_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        norm = value.strip().lower()
        if not EMAIL_PATTERN.match(norm):
            raise ValueError("Invalid email address format.")
        return norm

    @field_validator("password")
    @classmethod
    def _validate_strong_password(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        if not re.search(r"[A-Z]", value) or not re.search(r"[a-z]", value) or not re.search(r"[0-9]", value):
            raise ValueError("Password must be at least 8 characters and include uppercase, lowercase, and a digit.")
        return value


class UserResponse(BaseModel):
    id: str
    email: str
    full_name: str
    role: RoleType
    designation: str = "Junior Underwriter"
    wallet_balance_inr: int = 0
    is_flagged_for_termination: bool = False
    termination_reason: str | None = None
    is_terminated: bool = False
    avatar_url: str | None = None
    created_at: datetime
    client_count: int = 0
    assessment_count: int = 0

    model_config = {"from_attributes": True}


class AvatarUpdateRequest(BaseModel):
    avatar_url: str | None = Field(default=None, max_length=4_000_000)

    @field_validator("avatar_url")
    @classmethod
    def _validate_avatar_data_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = re.sub(r"\s+", "", value.strip())
        if not trimmed:
            return None
        if not re.match(r"^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$", trimmed, re.IGNORECASE):
            raise ValueError("Avatar must be a valid base64 PNG, JPG, or WebP image data URL (max 2 MB).")
        return trimmed


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
