"""Integration tests for Admin Governance Overhaul, strict RBAC, 15-digit File IDs, Wallets, Support caps, and Avatar persistence."""

from __future__ import annotations

import hashlib
import io
import os
import re
import sys
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.services.seeder import run_startup_seeder
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "test_gov.db"
    chroma_dir = tmp_path / "chroma_gov"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")

    get_settings.cache_clear()
    reset_vector_store_singleton()

    import app.database as db_mod
    import app.services.seeder as seeder_mod
    import app.services.vector_store as vs_mod

    test_engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    TestSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)

    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: [_fake_embed(t) for t in texts])
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_query", lambda _self, query: _fake_embed(query))

    Base.metadata.create_all(bind=test_engine)

    def _override_get_db():
        s = TestSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_get_db
    vs = DualNamespaceVectorStore(persist_dir=chroma_dir)
    monkeypatch.setattr(vs_mod, "_vector_store_instance", vs)

    db = TestSession()
    try:
        run_startup_seeder(db=db, vector_store=vs)
    finally:
        db.close()

    yield TestSession, vs

    app.dependency_overrides.clear()
    get_settings.cache_clear()
    reset_vector_store_singleton()


def _make_sample_docx_bytes(text: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        xml_doc = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body>"
            + "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in text.splitlines())
            + "</w:body></w:document>"
        )
        zf.writestr("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"></Types>")
        zf.writestr("word/document.xml", xml_doc)
    return buf.getvalue()


def test_admin_governance_rbac_file_ids_and_user_controls(isolated_env):
    settings = get_settings()
    with TestClient(app) as client:
        a_login = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        assert a_login.status_code == 200
        a_headers = {"Authorization": f"Bearer {a_login.json()['access_token']}"}
        assert a_login.json()["user"]["designation"] == "Admin"

        u_login = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        assert u_login.status_code == 200
        u_data = u_login.json()["user"]
        u_headers = {"Authorization": f"Bearer {u_login.json()['access_token']}"}
        assert u_data["designation"] == "Junior Underwriter"

        # 1. Underwriter cannot create, edit, or delete clients (403)
        r_uw_create = client.post("/api/clients", headers=u_headers, json={"display_name": "Blocked UW Client"})
        assert r_uw_create.status_code == 403

        # 2. Admin creates client assigned to underwriter -> 15-digit unique numeric File ID
        r_adm_create = client.post(
            "/api/clients",
            headers=a_headers,
            json={"display_name": "Cauvery Precision Forgings Pvt Ltd", "underwriter_id": u_data["id"]},
        )
        assert r_adm_create.status_code == 201
        created_client = r_adm_create.json()
        file_id = created_client["file_id"]
        assert len(file_id) == 15 and file_id.isdigit()

        # Underwriter cannot PATCH or DELETE that client (403)
        assert (
            client.patch(
                f"/api/clients/{created_client['id']}",
                headers=u_headers,
                json={"display_name": "Tampered"},
            ).status_code
            == 403
        )
        assert client.delete(f"/api/clients/{created_client['id']}", headers=u_headers).status_code == 403

        # 3. Instant 15-digit File ID search works on GET /api/clients?q=...
        r_search = client.get(f"/api/clients?q={file_id}", headers=u_headers)
        assert r_search.status_code == 200
        assert len(r_search.json()) == 1
        assert r_search.json()[0]["file_id"] == file_id

        # 4. Admin creates new Junior Underwriter, edits email/password, reassigns client, then deletes user -> JWT 401
        r_new_uw = client.post(
            "/api/admin/users",
            headers=a_headers,
            json={
                "email": "kiran.uw@omnirisk.in",
                "full_name": "Kiran Gowda",
                "password": "Password123!",
                "role": "UNDERWRITER",
            },
        )
        assert r_new_uw.status_code == 201
        kiran = r_new_uw.json()
        assert kiran["designation"] == "Junior Underwriter"

        # Edit email & password by Admin
        r_edit_uw = client.patch(
            f"/api/admin/users/{kiran['id']}",
            headers=a_headers,
            json={
                "email": "kiran.updated@omnirisk.in",
                "password": "NewPassword123!",
                "is_flagged_for_termination": True,
                "termination_reason": "Repeated returns",
            },
        )
        assert r_edit_uw.status_code == 200
        assert r_edit_uw.json()["email"] == "kiran.updated@omnirisk.in"
        assert r_edit_uw.json()["is_flagged_for_termination"] is True

        kiran_login = client.post(
            "/api/auth/login",
            json={"email": "kiran.updated@omnirisk.in", "password": "NewPassword123!"},
        )
        assert kiran_login.status_code == 200
        kiran_headers = {"Authorization": f"Bearer {kiran_login.json()['access_token']}"}

        # Reassign client to Kiran -> regenerates fresh 15-digit File ID
        r_reassign = client.patch(
            f"/api/clients/{created_client['id']}",
            headers=a_headers,
            json={"underwriter_id": kiran["id"]},
        )
        assert r_reassign.status_code == 200
        new_file_id = r_reassign.json()["file_id"]
        assert len(new_file_id) == 15 and new_file_id != file_id

        # Delete Kiran -> client safely reassigned to Admin, Kiran's existing JWT immediately returns 401
        r_del_uw = client.delete(f"/api/admin/users/{kiran['id']}", headers=a_headers)
        assert r_del_uw.status_code == 204
        assert client.get("/api/auth/me", headers=kiran_headers).status_code == 401
        assert client.get(f"/api/clients/{created_client['id']}", headers=a_headers).status_code == 200

        # Admin delete client cleans up cleanly
        assert client.delete(f"/api/clients/{created_client['id']}", headers=a_headers).status_code == 204


def test_rulebook_docx_and_md_rejection_plus_clause_crud(isolated_env):
    settings = get_settings()
    with TestClient(app) as client:
        a_login = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        a_headers = {"Authorization": f"Bearer {a_login.json()['access_token']}"}

        # 1. Markdown upload rejected with 422
        r_md = client.post(
            "/api/admin/guidelines/upload",
            headers=a_headers,
            files={"file": ("manual.md", b"## [CL-9.1] Forbidden MD\nTest clause", "text/markdown")},
        )
        assert r_md.status_code == 422

        # 2. .docx upload accepted cleanly
        docx_bytes = _make_sample_docx_bytes(
            "## [CL-8.9] Cold Storage Ammonia Detection\n"
            "- **clause_id**: CL-8.9\n"
            "- **category**: Refrigeration Hazards\n"
            "- **irdai_product_tier**: ALL\n"
            "- **effective_date**: 2026-04-01\n"
            "All cold storage facilities must maintain calibrated ammonia leak sensors."
        )
        r_docx = client.post(
            "/api/admin/guidelines/upload",
            headers=a_headers,
            files={
                "file": (
                    "cold_storage_addendum.docx",
                    docx_bytes,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        assert r_docx.status_code == 200
        assert r_docx.json()["clauses_ingested"] >= 1

        # 3. Direct Add Clause & Delete Clause
        r_add = client.post(
            "/api/admin/guidelines",
            headers=a_headers,
            json={
                "clause_id": "CL-9.9",
                "title": "Rooftop Solar Disconnect Rule",
                "category": "Electrical Safety",
                "irdai_product_tier": "ALL",
                "effective_date": "2026-04-01",
                "source_document": "indian_commercial_pc_manual.pdf",
                "document": "Rooftop solar arrays require an accessible AC/DC isolator switch.",
            },
        )
        assert r_add.status_code == 201
        assert r_add.json()["clause_id"] == "CL-9.9"
        assert client.delete("/api/admin/guidelines/CL-9.9", headers=a_headers).status_code == 204


def test_support_caps_wallet_deductions_and_avatar_persistence(isolated_env):
    settings = get_settings()
    with TestClient(app) as client:
        a_login = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        a_headers = {"Authorization": f"Bearer {a_login.json()['access_token']}"}
        u_login = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        u_id = u_login.json()["user"]["id"]
        u_headers = {"Authorization": f"Bearer {u_login.json()['access_token']}"}

        # 1. Admin cannot raise support tickets (403)
        assert (
            client.post(
                "/api/support/tickets",
                headers=a_headers,
                json={
                    "subject": "Admin Blocked Ticket",
                    "category": "System Issue",
                    "description": "Admins cannot raise tickets.",
                },
            ).status_code
            == 403
        )

        # 2. Underwriter 3-ticket cap + individual close + Admin Force Close
        ticket_ids = []
        for idx in range(3):
            r_t = client.post(
                "/api/support/tickets",
                headers=u_headers,
                json={
                    "subject": f"Escalation Ticket #{idx + 1}",
                    "category": "Guideline Exception",
                    "description": "Detailed underwriting exception context for audit verification.",
                },
            )
            assert r_t.status_code == 201
            ticket_ids.append(r_t.json()["id"])

        r_4th = client.post(
            "/api/support/tickets",
            headers=u_headers,
            json={
                "subject": "4th Ticket Should Fail",
                "category": "Guideline Exception",
                "description": "Exceeds the 3 active ticket maximum.",
            },
        )
        assert r_4th.status_code == 400

        # Admin Force Close frees a slot and marks closed_by_admin
        r_force = client.patch(
            f"/api/support/tickets/{ticket_ids[0]}",
            headers=a_headers,
            json={"status": "CLOSED"},
        )
        assert r_force.status_code == 200
        assert r_force.json()["closed_by_admin"] is True

        # Now underwriter can create another ticket (3/3)
        r_after = client.post(
            "/api/support/tickets",
            headers=u_headers,
            json={
                "subject": "Replacement Ticket After Close",
                "category": "Client Escalation",
                "description": "Verifying freed ticket slot works cleanly.",
            },
        )
        assert r_after.status_code == 201

        # 3. Standalone wallet deduction without returned submission is blocked (400)
        r_deduct = client.post(
            f"/api/admin/wallets/{u_id}/deduct",
            headers=a_headers,
            json={"amount_inr": 250, "reason": "Returned unverified Fire NOC file twice"},
        )
        assert r_deduct.status_code == 400
        assert "ADMIN_RETURNED" in r_deduct.json()["detail"]

        r_my_w = client.get("/api/clients/wallet/me", headers=u_headers)
        assert r_my_w.status_code == 200
        assert r_my_w.json()["wallet_balance_inr"] == 0
        assert len(r_my_w.json()["transactions"]) == 0

        r_act = client.get(f"/api/admin/users/{u_id}/activity", headers=a_headers)
        assert r_act.status_code == 200
        assert len(r_act.json()["weekly_activity"]) == 7

        r_stats = client.get("/api/admin/profile/stats", headers=a_headers)
        assert r_stats.status_code == 200
        assert "clients_created_assigned" in r_stats.json()

        # 4. Avatar persistence across PATCH /me/avatar -> GET /me -> POST /login + 150 KB cap (413)
        oversized_avatar = "data:image/jpeg;base64," + ("A" * (160 * 1024))
        r_av_big = client.patch("/api/auth/me/avatar", headers=u_headers, json={"avatar_url": oversized_avatar})
        assert r_av_big.status_code == 413

        sample_avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
        r_av = client.patch("/api/auth/me/avatar", headers=u_headers, json={"avatar_url": sample_avatar})
        assert r_av.status_code == 200
        assert r_av.json()["avatar_url"] == sample_avatar

        r_me = client.get("/api/auth/me", headers=u_headers)
        assert r_me.status_code == 200
        assert r_me.json()["avatar_url"] == sample_avatar

        r_relogin = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        assert r_relogin.status_code == 200
        assert r_relogin.json()["user"]["avatar_url"] == sample_avatar
