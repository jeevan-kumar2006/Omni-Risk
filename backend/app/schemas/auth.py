"""Authentication and RBAC Pydantic v2 schemas."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

RoleType = Literal["ADMIN", "UNDERWRITER"]


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=4)


class UserCreate(BaseModel):
    email: str = Field(..., min_length=3)
    full_name: str = Field(..., min_length=2)
    password: str = Field(..., min_length=6)
    role: RoleType = "UNDERWRITER"


class UserResponse(BaseModel):
    id: str
    email: str
    full_name: str
    role: RoleType
    created_at: datetime
    client_count: int = 0
    assessment_count: int = 0

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
