"""Tests for Underwriter Submission workflow, Dual PDF export with disclaimer, Audit endpoints, and Avatar upload."""

from __future__ import annotations

import os
import sys
from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("OMNI_RISK_ENV", "development")

from app.auth.security import hash_password
from app.database import Base, get_db
from app.main import create_app
from app.models import AssessmentAudit, BindingCondition, Client, ClientStepData, User


def _setup_isolated_client(tmp_path: Path):
    db_file = tmp_path / "submissions_test.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        uw = User(
            email="uw_sub@omnirisk.in",
            full_name="Priya Submission Tester",
            hashed_password=hash_password("Underwriter@123"),
            role="UNDERWRITER",
        )
        admin = User(
            email="admin_sub@omnirisk.in",
            full_name="Arjun Admin Tester",
            hashed_password=hash_password("Admin@123"),
            role="ADMIN",
        )
        db.add_all([uw, admin])
        db.flush()

        ready_client = Client(underwriter_id=uw.id, display_name="Mysuru Rice Mill Ready", slug="mysuru_rice_mill")
        incomplete_client = Client(underwriter_id=uw.id, display_name="Incomplete Draft Mill")
        db.add_all([ready_client, incomplete_client])
        db.flush()

        for step in (1, 2, 3, 4):
            db.add(
                ClientStepData(
                    client_id=ready_client.id,
                    step_number=step,
                    status="UPLOADED",
                    extracted_json={"gstin": "29AABCM1234E1Z5"} if step == 1 else {},
                )
            )
            db.add(
                ClientStepData(
                    client_id=incomplete_client.id,
                    step_number=step,
                    status="UPLOADED" if step == 1 else "PENDING",
                )
            )

        audit = AssessmentAudit(
            client_id=ready_client.id,
            underwriter_id=uw.id,
            overall_risk_tier="Moderate",
            recommended_irdai_product="BLUS",
            version_number=1,
            policy_version="v1.0.0",
            brief_json={
                "recommended_irdai_product": "BLUS",
                "overall_risk_tier": "Moderate",
                "applicable_deductible_inr": 25000,
                "policy_version": "v1.0.0",
                "executive_summary": "Moderate risk rice mill subject to electrical thermography condition.",
                "guideline_breaches": [
                    {
                        "clause_id": "CL-2.3",
                        "severity": "Major",
                        "policy_limit": "Annual CEA audit & IR thermography mandatory",
                        "client_actual_value": "Audit due within 30 days",
                        "source_document": "indian_commercial_pc_manual.md",
                    }
                ],
                "conditional_binding_requirements": [
                    "[CL-2.3] Submit annual CEA electrical thermography report within 30 days."
                ],
                "mandatory_endorsements": ["Spontaneous Combustion Endorsement"],
                "retrieved_evidence": [
                    {
                        "clause_id": "CL-2.3",
                        "category": "Fire & Electrical",
                        "irdai_product_tier": "BLUS",
                        "effective_date": "2025-04-01",
                        "excerpt": "Grain/rice mills under BLUS require CEA electrical audit compliance.",
                        "source_document": "indian_commercial_pc_manual.md",
                    }
                ],
            },
            execution_time_ms=1450,
        )
        db.add(audit)
        db.flush()

        db.add(
            BindingCondition(
                client_id=ready_client.id,
                assessment_id=audit.id,
                clause_id="CL-2.3",
                condition_text="[CL-2.3] Submit annual CEA electrical thermography report within 30 days.",
                status="OPEN",
            )
        )
        db.commit()
        ready_id = ready_client.id
        inc_id = incomplete_client.id
    finally:
        db.close()

    app = create_app()

    def _override_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = _override_db
    return TestClient(app), ready_id, inc_id


def _login(client: TestClient, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_submit_client_decision_and_admin_review(tmp_path: Path):
    client, ready_id, inc_id = _setup_isolated_client(tmp_path)
    uw_headers = {"Authorization": f"Bearer {_login(client, 'uw_sub@omnirisk.in', 'Underwriter@123')}"}
    admin_headers = {"Authorization": f"Bearer {_login(client, 'admin_sub@omnirisk.in', 'Admin@123')}"}

    # Incomplete client cannot be submitted
    bad_res = client.post(
        f"/api/clients/{inc_id}/submit",
        headers=uw_headers,
        json={"decision": "RECOMMEND_APPROVE", "remarks": "Should fail"},
    )
    assert bad_res.status_code == 400

    # Ready client submits cleanly and increments submitted_count
    sub_res = client.post(
        f"/api/clients/{ready_id}/submit",
        headers=uw_headers,
        json={"decision": "CONDITIONAL_APPROVAL", "remarks": "Verified rice mill with CEA condition."},
    )
    assert sub_res.status_code == 201, sub_res.text
    sub_data = sub_res.json()
    assert sub_data["status"] == "SUBMITTED"
    assert sub_data["decision"] == "CONDITIONAL_APPROVAL"

    me_res = client.get("/api/clients/submissions/me", headers=uw_headers)
    assert me_res.status_code == 200
    assert me_res.json()["submitted_count"] == 1

    # Admin reviews submission
    admin_list = client.get("/api/admin/submissions", headers=admin_headers)
    assert admin_list.status_code == 200
    assert len(admin_list.json()) == 1

    review_res = client.patch(
        f"/api/admin/submissions/{sub_data['id']}",
        headers=admin_headers,
        json={"status": "ADMIN_APPROVED", "admin_notes": "Cleared for binding with CL-2.3 warranty."},
    )
    assert review_res.status_code == 200
    assert review_res.json()["status"] == "ADMIN_APPROVED"
    assert review_res.json()["reviewed_by"] == "admin_sub@omnirisk.in"


def test_export_client_pdf_contains_mandatory_disclaimer(tmp_path: Path):
    client, ready_id, inc_id = _setup_isolated_client(tmp_path)
    uw_headers = {"Authorization": f"Bearer {_login(client, 'uw_sub@omnirisk.in', 'Underwriter@123')}"}

    # Unassessed client returns 400
    no_assess = client.get(f"/api/clients/{inc_id}/export-pdf", headers=uw_headers)
    assert no_assess.status_code == 400

    res = client.get(f"/api/clients/{ready_id}/export-pdf", headers=uw_headers)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.content.startswith(b"%PDF")

    reader = PdfReader(BytesIO(res.content))
    full_text = " ".join(" ".join(page.extract_text() or "" for page in reader.pages).split()).lower()
    assert "computer-generated reference underwriting report" in full_text
    assert "does not require a physical signature" in full_text


def test_avatar_upload_and_audit_endpoints(tmp_path: Path):
    client, _ready_id, _inc_id = _setup_isolated_client(tmp_path)
    uw_headers = {"Authorization": f"Bearer {_login(client, 'uw_sub@omnirisk.in', 'Underwriter@123')}"}

    # Reject invalid avatar URL
    bad = client.patch(
        "/api/auth/me/avatar",
        headers=uw_headers,
        json={"avatar_url": "javascript:alert(1)"},
    )
    assert bad.status_code == 422

    # Valid base64 PNG data URL persists across /me calls
    tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
    ok = client.patch("/api/auth/me/avatar", headers=uw_headers, json={"avatar_url": tiny_png})
    assert ok.status_code == 200
    assert ok.json()["avatar_url"] == tiny_png

    me = client.get("/api/auth/me", headers=uw_headers)
    assert me.status_code == 200
    assert me.json()["avatar_url"] == tiny_png

    # Guidelines, Breaches, Conditions endpoints for Underwriter
    g_res = client.get("/api/clients/guidelines", headers=uw_headers)
    assert g_res.status_code == 200
    assert len(g_res.json()) >= 19

    b_res = client.get("/api/clients/audit/breaches", headers=uw_headers)
    assert b_res.status_code == 200
    assert len(b_res.json()) == 1
    assert b_res.json()[0]["clause_id"] == "CL-2.3"

    c_res = client.get("/api/clients/audit/conditions", headers=uw_headers)
    assert c_res.status_code == 200
    assert len(c_res.json()) == 1


def test_flat_1000_commission_dedup_rework_queue_and_admin_profile_stats(tmp_path: Path):
    client, ready_id, _inc_id = _setup_isolated_client(tmp_path)
    uw_headers = {"Authorization": f"Bearer {_login(client, 'uw_sub@omnirisk.in', 'Underwriter@123')}"}
    admin_headers = {"Authorization": f"Bearer {_login(client, 'admin_sub@omnirisk.in', 'Admin@123')}"}

    # Initial wallet is 0
    w0 = client.get("/api/clients/wallet/me", headers=uw_headers)
    assert w0.status_code == 200
    assert w0.json()["wallet_balance_inr"] == 0

    # First submission credits flat ₹1,000
    sub1 = client.post(
        f"/api/clients/{ready_id}/submit",
        headers=uw_headers,
        json={"decision": "CONDITIONAL_APPROVAL", "remarks": "Initial submission for review."},
    )
    assert sub1.status_code == 201
    sub1_id = sub1.json()["id"]

    w1 = client.get("/api/clients/wallet/me", headers=uw_headers)
    assert w1.status_code == 200
    assert w1.json()["wallet_balance_inr"] == 1000
    assert w1.json()["total_credited_inr"] == 1000
    assert w1.json()["submitted_files_count"] == 1

    # Duplicate submission of the same file does NOT double-credit
    sub_dup = client.post(
        f"/api/clients/{ready_id}/submit",
        headers=uw_headers,
        json={"decision": "CONDITIONAL_APPROVAL", "remarks": "Accidental double submit."},
    )
    assert sub_dup.status_code == 201
    w_dup = client.get("/api/clients/wallet/me", headers=uw_headers)
    assert w_dup.status_code == 200
    assert w_dup.json()["wallet_balance_inr"] == 1000
    assert w_dup.json()["total_credited_inr"] == 1000

    # Admin wallet view matches exact live balance (1000)
    adm_wallets = client.get("/api/admin/wallets", headers=admin_headers)
    assert adm_wallets.status_code == 200
    assert len(adm_wallets.json()) == 1
    assert adm_wallets.json()[0]["wallet_balance_inr"] == 1000

    # Deduction blocked when status is ADMIN_APPROVED (400)
    bad_approve_deduct = client.patch(
        f"/api/admin/submissions/{sub1_id}",
        headers=admin_headers,
        json={
            "status": "ADMIN_APPROVED",
            "admin_notes": "Should fail deduction on approval",
            "deduct_commission": True,
            "deduction_amount_inr": 200,
        },
    )
    assert bad_approve_deduct.status_code == 400

    # Deduction blocked when amount exceeds available wallet balance (1000) -> 400 (never negative)
    bad_over_deduct = client.patch(
        f"/api/admin/submissions/{sub1_id}",
        headers=admin_headers,
        json={
            "status": "ADMIN_RETURNED",
            "admin_notes": "Over-deduction test",
            "deduct_commission": True,
            "deduction_amount_inr": 1500,
        },
    )
    assert bad_over_deduct.status_code == 400

    # Admin returns submission for rework with valid non-negative deduction (400 <= 1000 -> balance 600)
    ret = client.patch(
        f"/api/admin/submissions/{sub1_id}",
        headers=admin_headers,
        json={
            "status": "ADMIN_RETURNED",
            "admin_notes": "Upload latest CEA electrical audit certificate.",
            "deduct_commission": True,
            "deduction_amount_inr": 400,
        },
    )
    assert ret.status_code == 200

    w_after = client.get("/api/clients/wallet/me", headers=uw_headers)
    assert w_after.status_code == 200
    assert w_after.json()["wallet_balance_inr"] == 600
    assert w_after.json()["total_deducted_inr"] == 400

    # Attempting standalone or excess deduction via /wallets/{id}/deduct is blocked (400)
    uw_id = adm_wallets.json()[0]["user_id"]
    bad_standalone = client.post(
        f"/api/admin/wallets/{uw_id}/deduct",
        headers=admin_headers,
        json={"amount_inr": 100, "reason": "No submission id"},
    )
    assert bad_standalone.status_code == 400

    bad_excess_with_sub = client.post(
        f"/api/admin/wallets/{uw_id}/deduct",
        headers=admin_headers,
        json={"amount_inr": 700, "reason": "Exceeds remaining 600 balance", "submission_id": sub1_id},
    )
    assert bad_excess_with_sub.status_code == 400

    rework = client.get("/api/clients/rework", headers=uw_headers)
    assert rework.status_code == 200
    rework_list = rework.json()
    assert len(rework_list) == 1
    assert rework_list[0]["client_id"] == ready_id
    assert rework_list[0]["admin_notes"] == "Upload latest CEA electrical audit certificate."
    assert rework_list[0]["file_id"] is not None

    # Admin Profile stats include daily_activity time-series & approval rate
    stats = client.get("/api/admin/profile/stats?range_days=7", headers=admin_headers)
    assert stats.status_code == 200
    stats_json = stats.json()
    assert stats_json["files_returned"] == 1
    assert stats_json["total_submissions_reviewed"] == 1
    assert len(stats_json["daily_activity"]) == 7
