"""Tests for Support & Escalation Tickets and Analytics Summary endpoints."""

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
from app.models import Client, ClientStepData, User


def _build_isolated_client(tmp_path: Path):
    db_file = tmp_path / "support_test.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        uw1 = User(
            email="uw1@omnirisk.in",
            full_name="Priya Underwriter",
            hashed_password=hash_password("Underwriter@123"),
            role="UNDERWRITER",
        )
        uw2 = User(
            email="uw2@omnirisk.in",
            full_name="Ravi Underwriter",
            hashed_password=hash_password("Underwriter@123"),
            role="UNDERWRITER",
        )
        admin = User(
            email="admin@omnirisk.in",
            full_name="Arjun Admin",
            hashed_password=hash_password("Admin@123"),
            role="ADMIN",
        )
        db.add_all([uw1, uw2, admin])
        db.flush()

        c1 = Client(underwriter_id=uw1.id, display_name="Peenya Garment Unit")
        db.add(c1)
        db.flush()
        for step in (1, 2, 3, 4):
            db.add(ClientStepData(client_id=c1.id, step_number=step, status="UPLOADED" if step <= 2 else "PENDING"))
        db.commit()
        client_id = c1.id
    finally:
        db.close()

    app = create_app()

    def _override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = _override_get_db
    return TestClient(app), client_id


def _login(client: TestClient, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_support_ticket_underwriter_to_admin_lifecycle(tmp_path: Path):
    client, first_client_id = _build_isolated_client(tmp_path)
    uw1_headers = {"Authorization": f"Bearer {_login(client, 'uw1@omnirisk.in', 'Underwriter@123')}"}
    uw2_headers = {"Authorization": f"Bearer {_login(client, 'uw2@omnirisk.in', 'Underwriter@123')}"}
    admin_headers = {"Authorization": f"Bearer {_login(client, 'admin@omnirisk.in', 'Admin@123')}"}

    # 1. Underwriter creates ticket
    create_res = client.post(
        "/api/support/tickets",
        headers=uw1_headers,
        json={
            "subject": "Clarification Required — CL-4.2 Roof Age Exception",
            "category": "Guideline Exception",
            "client_id": first_client_id,
            "clause_id": "CL-4.2",
            "description": "Client has a 22-year metal sheet roof with fresh structural fitness certificate.",
        },
    )
    assert create_res.status_code == 201, create_res.text
    ticket = create_res.json()
    assert ticket["status"] == "OPEN"
    assert ticket["clause_id"] == "CL-4.2"
    assert ticket["message_count"] == 1
    ticket_id = ticket["id"]

    # 2. Tenant isolation: another underwriter cannot view or reply
    forbidden_res = client.get(f"/api/support/tickets/{ticket_id}", headers=uw2_headers)
    assert forbidden_res.status_code == 403

    # 3. Admin sees the ticket and replies -> transitions to WAITING_ON_USER
    admin_list = client.get("/api/support/tickets", headers=admin_headers)
    assert admin_list.status_code == 200
    assert any(t["id"] == ticket_id for t in admin_list.json())

    reply_res = client.post(
        f"/api/support/tickets/{ticket_id}/reply",
        headers=admin_headers,
        json={"body": "Approved for conditional binding subject to annual roof audit endorsement."},
    )
    assert reply_res.status_code == 200, reply_res.text
    replied = reply_res.json()
    assert replied["status"] == "WAITING_ON_USER"
    assert replied["message_count"] == 2

    # 4. Underwriter replies -> transitions back to OPEN
    uw_reply = client.post(
        f"/api/support/tickets/{ticket_id}/reply",
        headers=uw1_headers,
        json={"body": "Noted, endorsement added to the client brief."},
    )
    assert uw_reply.status_code == 200
    assert uw_reply.json()["status"] == "OPEN"

    # 5. Admin closes the ticket
    close_res = client.patch(
        f"/api/support/tickets/{ticket_id}",
        headers=admin_headers,
        json={"status": "CLOSED"},
    )
    assert close_res.status_code == 200
    assert close_res.json()["status"] == "CLOSED"


def test_analytics_summary_returns_real_metrics(tmp_path: Path):
    client, _ = _build_isolated_client(tmp_path)
    uw1_headers = {"Authorization": f"Bearer {_login(client, 'uw1@omnirisk.in', 'Underwriter@123')}"}

    res = client.get("/api/clients/analytics/summary?range_days=7", headers=uw1_headers)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["total_clients"] == 1
    assert data["onboarding_steps_completed"] == 2
    assert data["active_rules_count"] >= 19
    assert len(data["daily_activity"]) == 7
    assert 0.0 <= data["compliance_score_pct"] <= 100.0
    assert 0.0 <= data["bindable_rate_pct"] <= 100.0
