"""Phase 1C tests: Trusted-proxy rate limiting, bounded bucket eviction, enumeration protection & audit attribution."""

from __future__ import annotations

import hashlib
import os
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.requests import Request

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.auth.security import hash_password
from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.models import AssessmentAudit, Client, ClientStepData, User
from app.routers.auth import _FAILED_ATTEMPTS, _client_key, _record_failed_attempt, reset_login_rate_limiter
from app.services.risk_engine import _LLMIndianRiskDraft
from app.services.seeder import run_startup_seeder
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


class _MockLLM:
    def with_structured_output(self, schema_cls):
        return SimpleNamespace(
            invoke=lambda _prompt: _LLMIndianRiskDraft(
                recommended_irdai_product="BSUS",
                overall_risk_tier="Low",
                applicable_deductible_inr=5000,
                executive_summary="Approved low risk office profile.",
            )
        )


@pytest.fixture()
def sec_audit_env(tmp_path: Path, monkeypatch):
    reset_login_rate_limiter()
    db_path = tmp_path / "test_p1c.db"
    chroma_dir = tmp_path / "chroma_p1c"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")
    monkeypatch.setenv("AUTH_RATE_LIMIT_MAX_ATTEMPTS", "3")
    monkeypatch.setenv("AUTH_RATE_LIMIT_WINDOW_SECONDS", "60")
    monkeypatch.setenv("AUTH_RATE_LIMIT_MAX_BUCKETS", "50")
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "false")

    get_settings.cache_clear()
    reset_vector_store_singleton()

    import app.database as db_mod
    import app.services.risk_engine as risk_mod
    import app.services.seeder as seeder_mod
    import app.services.vector_store as vs_mod

    test_engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    TestSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: [_fake_embed(t) for t in texts])
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_queries", lambda _self, queries: [_fake_embed(q) for q in queries])

    orig_assess = risk_mod.run_client_risk_assessment

    def _mocked_assess(db, client, vector_store=None, llm_override=None, actor=None):
        return orig_assess(db=db, client=client, vector_store=vector_store, llm_override=_MockLLM(), actor=actor)

    monkeypatch.setattr("app.routers.clients.run_client_risk_assessment", _mocked_assess)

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
    reset_login_rate_limiter()
    get_settings.cache_clear()
    reset_vector_store_singleton()


def _make_request(peer_host: str, xff: str | None = None) -> Request:
    headers = []
    if xff is not None:
        headers.append((b"x-forwarded-for", xff.encode("latin-1")))
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/auth/login",
        "headers": headers,
        "client": (peer_host, 12345),
    }
    return Request(scope)


def test_spoofed_forwarded_ip_blocked_and_trusted_proxy_respected(sec_audit_env, monkeypatch):
    """Rotating X-Forwarded-For cannot bypass login rate limit when TRUST_PROXY_HEADERS is False or peer untrusted."""
    settings = get_settings()

    # Unit check on _client_key
    assert _client_key(_make_request("198.51.100.5", "10.0.0.1")) == "198.51.100.5"

    monkeypatch.setenv("TRUST_PROXY_HEADERS", "true")
    monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,10.1.0.2")
    get_settings.cache_clear()
    assert _client_key(_make_request("10.1.0.2", "203.0.113.9, 10.1.0.2")) == "203.0.113.9"
    assert _client_key(_make_request("198.51.100.99", "203.0.113.9")) == "198.51.100.99"

    monkeypatch.setenv("TRUST_PROXY_HEADERS", "false")
    get_settings.cache_clear()
    reset_login_rate_limiter()

    with TestClient(app) as client:
        for idx in range(3):
            r = client.post(
                "/api/auth/login",
                headers={"X-Forwarded-For": f"10.0.0.{idx + 1}"},
                json={"email": f"attacker{idx}@omnirisk.in", "password": "WrongPassword99"},
            )
            assert r.status_code == 401

        # 4th attempt from same peer with fresh spoofed X-Forwarded-For AND fresh email still hits IP rate limit
        blocked = client.post(
            "/api/auth/login",
            headers={"X-Forwarded-For": "192.0.2.250"},
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        assert blocked.status_code == 429


def test_account_enumeration_protection_reset_and_bounded_eviction(sec_audit_env, monkeypatch):
    """Non-existent vs wrong password vs terminated wrong password yield identical 401; buckets stay bounded."""
    TestSession, _vs = sec_audit_env
    settings = get_settings()

    # Seed a terminated user directly
    db = TestSession()
    try:
        term = User(
            email="terminated.uw@omnirisk.in",
            full_name="Terminated UW",
            hashed_password=hash_password("StrongPass123"),
            role="UNDERWRITER",
            is_terminated=True,
        )
        db.add(term)
        db.commit()
    finally:
        db.close()

    with TestClient(app) as client:
        r_missing = client.post("/api/auth/login", json={"email": "nobody@omnirisk.in", "password": "BadPassword1"})
        reset_login_rate_limiter()
        r_wrong = client.post("/api/auth/login", json={"email": settings.UNDERWRITER_EMAIL, "password": "BadPassword1"})
        reset_login_rate_limiter()
        r_term_bad = client.post("/api/auth/login", json={"email": "terminated.uw@omnirisk.in", "password": "BadPassword1"})

        assert r_missing.status_code == r_wrong.status_code == r_term_bad.status_code == 401
        assert r_missing.json()["detail"] == r_wrong.json()["detail"] == r_term_bad.json()["detail"]

        # Failed login followed by valid login clears bucket (under limit=3)
        reset_login_rate_limiter()
        assert (
            client.post(
                "/api/auth/login",
                json={"email": settings.UNDERWRITER_EMAIL, "password": "BadPassword1"},
            ).status_code
            == 401
        )
        ok = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        assert ok.status_code == 200
        assert f"acct:{settings.UNDERWRITER_EMAIL}" not in _FAILED_ATTEMPTS

    # Bounded eviction across 200 distinct keys with max_buckets=50
    reset_login_rate_limiter()
    for i in range(200):
        _record_failed_attempt([f"ip:198.51.100.{i}"], window_seconds=60, max_buckets=50)
    assert len(_FAILED_ATTEMPTS) <= 50

    # Expiry pruning
    reset_login_rate_limiter()
    _record_failed_attempt(["ip:old"], window_seconds=1, max_buckets=50)
    with pytest.MonkeyPatch.context() as mp:
        real_monotonic = time.monotonic
        mp.setattr(time, "monotonic", lambda: real_monotonic() + 5.0)
        _record_failed_attempt(["ip:new"], window_seconds=1, max_buckets=50)
        assert "ip:old" not in _FAILED_ATTEMPTS
        assert "ip:new" in _FAILED_ATTEMPTS


def test_user_deletion_preserves_immutable_historical_audit_attribution(sec_audit_env):
    """Deleting an underwriter who ran assessments must preserve original actor attribution & revoke JWT."""
    TestSession, _vs = sec_audit_env
    settings = get_settings()

    with TestClient(app) as client:
        a_tok = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        ).json()["access_token"]
        a_headers = {"Authorization": f"Bearer {a_tok}"}

        # Create underwriter Meera & assign a client with Step 1
        r_meera = client.post(
            "/api/admin/users",
            headers=a_headers,
            json={
                "email": "meera.uw@omnirisk.in",
                "full_name": "Meera Hegde",
                "password": "MeeraPassword123",
                "role": "UNDERWRITER",
            },
        )
        assert r_meera.status_code == 201
        meera = r_meera.json()

        meera_tok = client.post(
            "/api/auth/login",
            json={"email": "meera.uw@omnirisk.in", "password": "MeeraPassword123"},
        ).json()["access_token"]
        meera_headers = {"Authorization": f"Bearer {meera_tok}"}

        r_client = client.post(
            "/api/clients",
            headers=a_headers,
            json={"display_name": "Shivamogga Arecanut Mill", "underwriter_id": meera["id"]},
        )
        assert r_client.status_code == 201
        cid = r_client.json()["id"]

        r_step1 = client.patch(
            f"/api/clients/{cid}/steps/1",
            headers=meera_headers,
            json={
                "data": {
                    "gstin": "29AABCS1234K1Z5",
                    "legal_entity_name": "Shivamogga Arecanut Mill",
                    "pincode": "577201",
                    "occupancy_type": "IT Park Office",
                    "reinstatement_value_inr": 20_000_000,
                    "sum_insured_inr": 20_000_000,
                    "valuation_status": "UNVERIFIED",
                }
            },
        )
        assert r_step1.status_code == 200

        # Meera runs assessment #1
        r_assess = client.post(f"/api/clients/{cid}/assess", headers=meera_headers)
        assert r_assess.status_code == 200

        # Admin deletes Meera -> returns 204
        r_del = client.delete(f"/api/admin/users/{meera['id']}", headers=a_headers)
        assert r_del.status_code == 204

        # Meera's JWT is immediately rejected (401) & re-login fails (403)
        assert client.get("/api/auth/me", headers=meera_headers).status_code == 401
        assert (
            client.post(
                "/api/auth/login",
                json={"email": "meera.uw@omnirisk.in", "password": "MeeraPassword123"},
            ).status_code
            == 403
        )

        # Client is safely reassigned to Admin AND assessment history retains Meera's exact actor identity!
        r_hist = client.get(f"/api/clients/{cid}/assessments", headers=a_headers)
        assert r_hist.status_code == 200
        items = r_hist.json()
        assert len(items) == 1
        assert items[0]["actor_user_id"] == meera["id"]
        assert items[0]["actor_email"] == "meera.uw@omnirisk.in"
        assert items[0]["actor_name"] == "Meera Hegde"

        db = TestSession()
        try:
            audit_row = db.query(AssessmentAudit).filter(AssessmentAudit.client_id == cid).first()
            assert audit_row is not None
            assert audit_row.underwriter_id == meera["id"]
            assert audit_row.actor_email == "meera.uw@omnirisk.in"
        finally:
            db.close()
