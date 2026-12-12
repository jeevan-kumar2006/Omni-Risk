"""Pydantic v2 schemas for Public Contact-the-Team Leads & Admin New Client Queue."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

LeadStatus = Literal["NEW", "CONTACTED", "ONBOARDED"]
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ClientLeadCreateRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=255)
    contact_name: str = Field(..., min_length=2, max_length=255)
    email: str = Field(..., min_length=5, max_length=255)
    phone: str = Field(..., min_length=7, max_length=40)
    city_state: str | None = Field(default=None, max_length=255)
    business_type: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _EMAIL_RE.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned

    @field_validator("company_name", "contact_name", "phone")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned


class ClientLeadOut(BaseModel):
    id: str
    company_name: str
    contact_name: str
    email: str
    phone: str
    city_state: str | None = None
    business_type: str | None = None
    notes: str | None = None
    status: LeadStatus
    onboarded_client_id: str | None = None
    onboarded_file_id: str | None = None
    created_at: datetime
    updated_at: datetime


class ClientLeadStatusUpdateRequest(BaseModel):
    status: LeadStatus


class ClientLeadConvertRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=255)
    underwriter_id: str | None = None


class ClientLeadConvertResponse(BaseModel):
    lead: ClientLeadOut
    client_id: str
    file_id: str
    display_name: str
    underwriter_id: str
