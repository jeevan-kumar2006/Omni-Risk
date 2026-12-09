"""Phase 7 security tests: production fail-fast guards, JWT expiry/validation, RBAC escalation, tenant isolation, rate limiting."""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.auth.security import hash_password
from app.config import Settings, get_settings
from app.database import Base, get_db
from app.main import create_app
from app.models import Client, ClientStepData, User
from app.routers.auth import reset_login_rate_limiter
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton


def _fake_embed(texts: list[str]) -> list[list[float]]:
    return [[0.2, 0.2, 0.2, 0.2, float(len(t) % 7) / 7.0] for t in texts]


def _setup_sec_app(tmp_path: Path, monkeypatch):
    reset_login_rate_limiter()
    reset_vector_store_singleton()
    get_settings.cache_clear()

    db_path = tmp_path / "sec.db"
    test_engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: _fake_embed(texts))
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_query", lambda _self, query: _fake_embed([query])[0])
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma")

    import app.services.vector_store as vs_mod
    monkeypatch.setattr(vs_mod, "_vector_store_instance", vs)
    monkeypatch.setattr("app.main.get_vector_store", lambda: vs)
    monkeypatch.setattr("app.routers.admin.get_vector_store", lambda: vs)
    monkeypatch.setattr("app.routers.clients.get_vector_store", lambda: vs)

    import app.database as db_mod
    import app.services.seeder as seeder_mod
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)

    app = create_app()

    def _override_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db

    with TestingSessionLocal() as db:
        uw1 = User(email="uw1@omni-risk.in", full_name="UW One", hashed_password=hash_password("StrongPass123"), role="UNDERWRITER")
        uw2 = User(email="uw2@omni-risk.in", full_name="UW Two", hashed_password=hash_password("StrongPass123"), role="UNDERWRITER")
        admin = User(email="secadmin@omni-risk.in", full_name="Sec Admin", hashed_password=hash_password("StrongPass123"), role="ADMIN")
        db.add_all([uw1, uw2, admin])
        db.flush()

        c1 = Client(underwriter_id=uw1.id, display_name="UW1 Tenant Corp")
        db.add(c1)
        db.flush()
        db.add(
            ClientStepData(
                client_id=c1.id,
                step_number=1,
                status="MANUAL",
                extracted_json={
                    "gstin": "29AABCU9603R1ZM",
                    "legal_entity_name": "UW1 Tenant Corp",
                    "pincode": "560001",
                    "occupancy_type": "IT Software Office",
                    "reinstatement_value_inr": 25_000_000,
                    "sum_insured_inr": 25_000_000,
                    "valuation_status": "UNVERIFIED",
                },
            )
        )
        db.commit()
        ids = {"uw1": uw1.email, "uw2": uw2.email, "admin": admin.email, "c1_id": c1.id}

    return app, ids


def test_production_fail_fast_rejects_default_secret_and_demo_passwords():
    weak = Settings(
        ENVIRONMENT="production",
        JWT_SECRET_KEY="dev-omni-risk-secret-change-in-production-32bytes",
        ENABLE_DEMO_SEED=False,
    )
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        weak.validate_security_config()

    default_demo = Settings(
        ENVIRONMENT="production",
        JWT_SECRET_KEY="a-very-strong-random-production-secret-key-at-least-48-bytes",
        ENABLE_DEMO_SEED=True,
    )
    with pytest.raises(RuntimeError, match="ENABLE_DEMO_SEED"):
        default_demo.validate_security_config()

    safe_prod = Settings(
        ENVIRONMENT="production",
        JWT_SECRET_KEY="a-very-strong-random-production-secret-key-at-least-48-bytes",
        ENABLE_DEMO_SEED=False,
    )
    safe_prod.validate_security_config()


def test_jwt_validation_rbac_and_cross_tenant_isolation(tmp_path: Path, monkeypatch):
    app, ids = _setup_sec_app(tmp_path, monkeypatch)
    settings = get_settings()

    with TestClient(app) as tc:
        # 1. Missing & invalid & expired JWT -> 401
        assert tc.get("/api/clients").status_code == 401
        assert tc.get("/api/clients", headers={"Authorization": "Bearer invalid.jwt.token"}).status_code == 401

        expired_tok = jwt.encode(
            {"sub": "fake-id", "email": ids["uw1"], "role": "UNDERWRITER", "exp": datetime.now(timezone.utc) - timedelta(minutes=5)},
            settings.JWT_SECRET_KEY,
            algorithm=settings.JWT_ALGORITHM,
        )
        assert tc.get("/api/clients", headers={"Authorization": f"Bearer {expired_tok}"}).status_code == 401

        # 2. Privilege escalation: UNDERWRITER blocked from all ADMIN routes (403)
        uw1_tok = tc.post("/api/auth/login", json={"email": ids["uw1"], "password": "StrongPass123"}).json()["access_token"]
        uw1_h = {"Authorization": f"Bearer {uw1_tok}"}
        for path in ("/api/admin/users", "/api/admin/guidelines", "/api/admin/policy-versions"):
            assert tc.get(path, headers=uw1_h).status_code == 403
        assert tc.post("/api/admin/reconcile-vectors", headers=uw1_h).status_code == 403

        # 3. Cross-tenant isolation: UW2 cannot access UW1's client across ALL endpoints (403)
        uw2_tok = tc.post("/api/auth/login", json={"email": ids["uw2"], "password": "StrongPass123"}).json()["access_token"]
        uw2_h = {"Authorization": f"Bearer {uw2_tok}"}
        c1_id = ids["c1_id"]
        assert tc.get(f"/api/clients/{c1_id}", headers=uw2_h).status_code == 403
        assert tc.get(f"/api/clients/{c1_id}/conditions", headers=uw2_h).status_code == 403
        assert tc.get(f"/api/clients/{c1_id}/assessments", headers=uw2_h).status_code == 403
        assert tc.post(f"/api/clients/{c1_id}/what-if", headers=uw2_h, json={"step_overrides": {}}).status_code == 403
        assert tc.post(f"/api/clients/{c1_id}/steps/1/review", headers=uw2_h, json={"approved": True}).status_code == 403


def test_login_rate_limiter_and_safe_health(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("AUTH_RATE_LIMIT_MAX_ATTEMPTS", "3")
    monkeypatch.setenv("AUTH_RATE_LIMIT_WINDOW_SECONDS", "60")
    app, ids = _setup_sec_app(tmp_path, monkeypatch)

    try:
        with TestClient(app) as tc:
            for _ in range(3):
                r = tc.post("/api/auth/login", json={"email": ids["uw1"], "password": "WrongPassword99"})
                assert r.status_code == 401

            blocked = tc.post("/api/auth/login", json={"email": ids["uw1"], "password": "StrongPass123"})
            assert blocked.status_code == 429

            # Verify health output never exposes raw secret keys
            health = tc.get("/health").text
            assert "JWT_SECRET_KEY" not in health
            assert "StrongPass123" not in health
    finally:
        reset_login_rate_limiter()
        get_settings.cache_clear()
