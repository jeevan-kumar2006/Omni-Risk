"""Tests for public Contact-the-Team lead submission, Admin-only New Client queue, and lead-to-client conversion."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("OMNI_RISK_ENV", "development")

from app.auth.security import hash_password
from app.database import Base, get_db
from app.main import create_app
from app.models import User


def _setup_leads_client(tmp_path: Path):
    db_file = tmp_path / "leads_test.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        uw = User(
            email="uw_leads@omnirisk.in",
            full_name="Priya Leads Tester",
            hashed_password=hash_password("Underwriter@123"),
            role="UNDERWRITER",
        )
        admin = User(
            email="admin_leads@omnirisk.in",
            full_name="Arjun Admin Tester",
            hashed_password=hash_password("Admin@123"),
            role="ADMIN",
        )
        db.add_all([uw, admin])
        db.commit()
        uw_id = uw.id
    finally:
        db.close()

    app = create_app()

    def _override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_get_db
    return TestClient(app), uw_id


def _login(client: TestClient, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_public_lead_submission_admin_queue_rbac_and_conversion(tmp_path: Path):
    client, uw_id = _setup_leads_client(tmp_path)
    uw_headers = {"Authorization": f"Bearer {_login(client, 'uw_leads@omnirisk.in', 'Underwriter@123')}"}
    admin_headers = {"Authorization": f"Bearer {_login(client, 'admin_leads@omnirisk.in', 'Admin@123')}"}

    # 1. Invalid email rejected (422)
    bad = client.post(
        "/api/leads",
        json={
            "company_name": "Invalid Email Co",
            "contact_name": "Test Person",
            "email": "not-an-email",
            "phone": "+91 98450 00000",
        },
    )
    assert bad.status_code == 422

    # 2. Public submission succeeds with NO authentication (201)
    created_res = client.post(
        "/api/leads",
        json={
            "company_name": "Sahyadri Precision Castings Pvt Ltd",
            "contact_name": "Suresh Rao",
            "email": "suresh@sahyadricastings.in",
            "phone": "+91 98450 55443",
            "city_state": "Shivamogga, Karnataka",
            "business_type": "Foundry & Machining Unit",
            "notes": "Estimated Sum Insured Rs 22 Cr (BLUS).",
        },
    )
    assert created_res.status_code == 201, created_res.text
    lead = created_res.json()
    assert lead["status"] == "NEW"
    lead_id = lead["id"]

    # 3. Underwriter is strictly blocked from Admin leads endpoints (403)
    assert client.get("/api/admin/leads", headers=admin_headers).status_code == 200
    assert client.get("/api/admin/leads", headers=uw_headers).status_code == 403
    assert (
        client.patch(f"/api/admin/leads/{lead_id}", headers=uw_headers, json={"status": "CONTACTED"}).status_code
        == 403
    )
    assert (
        client.post(f"/api/admin/leads/{lead_id}/convert", headers=uw_headers, json={"underwriter_id": uw_id}).status_code
        == 403
    )

    # 4. Admin marks lead Contacted
    contacted = client.patch(
        f"/api/admin/leads/{lead_id}",
        headers=admin_headers,
        json={"status": "CONTACTED"},
    )
    assert contacted.status_code == 200
    assert contacted.json()["status"] == "CONTACTED"

    # 5. Admin converts lead into an assigned client with 15-digit File ID
    conv = client.post(
        f"/api/admin/leads/{lead_id}/convert",
        headers=admin_headers,
        json={"display_name": "Sahyadri Precision Castings Pvt Ltd", "underwriter_id": uw_id},
    )
    assert conv.status_code == 201, conv.text
    conv_json = conv.json()
    assert len(conv_json["file_id"]) == 15 and conv_json["file_id"].isdigit()
    assert conv_json["underwriter_id"] == uw_id
    assert conv_json["lead"]["status"] == "ONBOARDED"
    assert conv_json["lead"]["onboarded_file_id"] == conv_json["file_id"]

    # Underwriter immediately sees the newly assigned client via 15-digit File ID search
    uw_clients = client.get(f"/api/clients?q={conv_json['file_id']}", headers=uw_headers)
    assert uw_clients.status_code == 200
    assert len(uw_clients.json()) == 1
    assert uw_clients.json()[0]["display_name"] == "Sahyadri Precision Castings Pvt Ltd"
