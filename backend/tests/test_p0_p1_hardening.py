"""Regression tests for the final P0/P1 hardening pass (JSON RBAC, Support Force-Close/3-cap, 413 upload limit, stale OPEN conditions)."""

from __future__ import annotations

import hashlib
import os
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("NVIDIA_API_KEY", "")
os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.models import BindingCondition, Client, User
from app.services.risk_engine import _LLMIndianRiskDraft, run_client_risk_assessment
from app.services.seeder import run_startup_seeder
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


class _FakeStructuredLLM:
    def __init__(self, payload: _LLMIndianRiskDraft):
        self._payload = payload

    def invoke(self, _prompt: str) -> _LLMIndianRiskDraft:
        return self._payload


class _FakeLLM:
    def __init__(self, payload: _LLMIndianRiskDraft):
        self._payload = payload

    def with_structured_output(self, _cls):
        return _FakeStructuredLLM(self._payload)


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "test_hardening.db"
    chroma_dir = tmp_path / "chroma_hardening"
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


def test_support_force_close_and_reopen_cap_enforced(isolated_env):
    settings = get_settings()
    with TestClient(app) as client:
        a_login = client.post("/api/auth/login", json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD})
        a_headers = {"Authorization": f"Bearer {a_login.json()['access_token']}"}
        u_login = client.post("/api/auth/login", json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD})
        u_headers = {"Authorization": f"Bearer {u_login.json()['access_token']}"}

        # Create 3 tickets
        t_ids = []
        for idx in range(3):
            res = client.post(
                "/api/support/tickets",
                headers=u_headers,
                json={
                    "subject": f"Hardening Ticket {idx + 1}",
                    "category": "Guideline Exception",
                    "description": "Testing force-close and active ticket reopen cap rules.",
                },
            )
            assert res.status_code == 201
            t_ids.append(res.json()["id"])

        # Admin Force Closes ticket 0 -> underwriter CANNOT reopen via reply OR status patch (403)
        fc = client.patch(f"/api/support/tickets/{t_ids[0]}", headers=a_headers, json={"status": "CLOSED"})
        assert fc.status_code == 200 and fc.json()["closed_by_admin"] is True

        assert (
            client.post(
                f"/api/support/tickets/{t_ids[0]}/reply",
                headers=u_headers,
                json={"body": "Attempt to reopen force-closed ticket"},
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/support/tickets/{t_ids[0]}",
                headers=u_headers,
                json={"status": "OPEN"},
            ).status_code
            == 403
        )

        # Underwriter closes ticket 1 themselves (leaving 1 active: t_ids[2]), creates 2 new tickets (now 3/3 active),
        # then tries to reopen ticket 1 via PATCH and via reply -> both must fail with 400!
        assert client.patch(f"/api/support/tickets/{t_ids[1]}", headers=u_headers, json={"status": "CLOSED"}).status_code == 200
        for extra_idx in (1, 2):
            replacement = client.post(
                "/api/support/tickets",
                headers=u_headers,
                json={
                    "subject": f"Fills Slot #{extra_idx + 1}",
                    "category": "Client Escalation",
                    "description": "Filling active ticket slots to 3/3 before testing reopen cap.",
                },
            )
            assert replacement.status_code == 201

        assert client.patch(f"/api/support/tickets/{t_ids[1]}", headers=u_headers, json={"status": "OPEN"}).status_code == 400
        assert (
            client.post(
                f"/api/support/tickets/{t_ids[1]}/reply",
                headers=u_headers,
                json={"body": "Attempt to bypass 3-ticket cap on reopen"},
            ).status_code
            == 400
        )


def test_admin_rulebook_upload_rejects_oversized_files_413(isolated_env, monkeypatch):
    settings = get_settings()
    monkeypatch.setenv("MAX_UPLOAD_SIZE_BYTES", "1024")
    get_settings.cache_clear()

    with TestClient(app) as client:
        a_login = client.post("/api/auth/login", json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD})
        a_headers = {"Authorization": f"Bearer {a_login.json()['access_token']}"}

        oversized_pdf = b"%PDF-1.4\n" + (b"0" * 4096)
        res = client.post(
            "/api/admin/guidelines/upload",
            headers=a_headers,
            files={"file": ("oversized_manual.pdf", oversized_pdf, "application/pdf")},
        )
        assert res.status_code == 413

    get_settings.cache_clear()


def test_stale_open_binding_conditions_cleared_while_verified_preserved(isolated_env):
    TestSession, vs = isolated_env
    fake_draft = _LLMIndianRiskDraft(
        recommended_irdai_product="BSUS",
        overall_risk_tier="Low",
        executive_summary="Clean low risk Bengaluru IT Park office profile compliant with CL-1.1.",
        applicable_deductible_inr=10000,
    )
    fake_llm = _FakeLLM(fake_draft)

    db = TestSession()
    try:
        client_row = db.query(Client).filter(Client.slug == "bengaluru_it_park").first()
        assert client_row is not None

        # Seed one stale OPEN condition and one VERIFIED condition before re-assessing Low-risk clean client
        stale_open = BindingCondition(
            client_id=client_row.id,
            clause_id="CL-3.1",
            condition_text="OBSOLETE OPEN CONDITION: Submit expired Fire NOC renewal",
            status="OPEN",
        )
        audit_verified = BindingCondition(
            client_id=client_row.id,
            clause_id="CL-3.3",
            condition_text="PRESERVED VERIFIED CONDITION: CEA thermography log verified",
            status="VERIFIED",
            evidence_note="Signed CEA certificate attached",
        )
        db.add_all([stale_open, audit_verified])
        db.commit()

        brief = run_client_risk_assessment(db=db, client=client_row, vector_store=vs, llm_override=fake_llm)
        assert brief.overall_risk_tier == "Low"

        remaining = db.query(BindingCondition).filter(BindingCondition.client_id == client_row.id).all()
        texts = {c.condition_text: c.status for c in remaining}
        assert "OBSOLETE OPEN CONDITION: Submit expired Fire NOC renewal" not in texts
        assert texts.get("PRESERVED VERIFIED CONDITION: CEA thermography log verified") == "VERIFIED"
    finally:
        db.close()
