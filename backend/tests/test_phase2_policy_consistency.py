"""Phase 2 failure-injection, rollback, concurrency, reconciliation & migration-safety tests (FIND-06)."""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.models import AssessmentAudit, Client, PolicyVersion
from app.services.policy_lifecycle import (
    ensure_active_policy_row,
    reconcile_policy_store,
    rollback_policy_version,
    upsert_policy_clause,
)
from app.services.risk_engine import _LLMIndianRiskDraft, run_client_risk_assessment
from app.services.seeder import run_startup_seeder
from app.services.underwriting.rule_registry import PolicyParameters, get_active_policy_config, reset_policy_config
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
                executive_summary="Verified Indian P&C risk assessment.",
            )
        )


@pytest.fixture()
def phase2_env(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "test_phase2.db"
    chroma_dir = tmp_path / "chroma_phase2"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")

    get_settings.cache_clear()
    reset_vector_store_singleton()
    reset_policy_config()

    import app.database as db_mod
    import app.services.seeder as seeder_mod
    import app.services.vector_store as vs_mod

    test_engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    TestSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: [_fake_embed(t) for t in texts])
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_queries", lambda _self, queries: [_fake_embed(q) for q in queries])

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
    reset_policy_config()
    get_settings.cache_clear()
    reset_vector_store_singleton()


def _admin_headers(client: TestClient) -> dict[str, str]:
    settings = get_settings()
    tok = client.post(
        "/api/auth/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    ).json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}


def test_sql_succeeds_vector_fails_no_split_brain_and_retry_recovers(phase2_env, monkeypatch):
    """Scenario 1 & 5: Vector failure marks staged row FAILED without activating it; retry with same key recovers."""
    TestSession, vs = phase2_env
    with TestClient(app) as client:
        headers = _admin_headers(client)
        g_map = {g["clause_id"]: g for g in client.get("/api/admin/guidelines", headers=headers).json()}
        cl42 = g_map["CL-4.2"]

        # Inject ChromaDB/embedding failure during indexing
        def _boom(_texts):
            raise RuntimeError("Simulated Chroma/Embedding outage")

        monkeypatch.setattr(vs, "embed_texts", _boom)

        idem_key = "idem-cl42-retry-001"
        r_fail = client.put(
            "/api/admin/guidelines/CL-4.2",
            headers={**headers, "X-Idempotency-Key": idem_key},
            json={
                "title": cl42["title"],
                "category": cl42["category"],
                "irdai_product_tier": cl42["irdai_product_tier"],
                "effective_date": cl42["effective_date"],
                "source_document": cl42["source_document"],
                "document": "Updated roof age limit to 18 years for Asbestos.",
                "parameters": {"non_rcc_max_age_years": 18},
            },
        )
        assert r_fail.status_code == 503

        # Active policy MUST still be v1.0.0 with default non_rcc_max_age_years=25!
        db = TestSession()
        try:
            active_cfg = get_active_policy_config(db=db)
            assert active_cfg.policy_version == "v1.0.0"
            assert active_cfg.parameters.non_rcc_max_age_years == 25
            failed_row = db.query(PolicyVersion).filter(PolicyVersion.idempotency_key == idem_key).first()
            assert failed_row is not None
            assert failed_row.status == "FAILED"
            assert failed_row.vector_status == "FAILED"
            assert failed_row.is_active is False
            failed_tag = failed_row.version_tag
        finally:
            db.close()

        # Restore embeddings and retry with the SAME X-Idempotency-Key -> resumes failed_tag and activates cleanly
        monkeypatch.setattr(vs, "embed_texts", lambda texts: [_fake_embed(t) for t in texts])
        r_retry = client.put(
            "/api/admin/guidelines/CL-4.2",
            headers={**headers, "X-Idempotency-Key": idem_key},
            json={
                "title": cl42["title"],
                "category": cl42["category"],
                "irdai_product_tier": cl42["irdai_product_tier"],
                "effective_date": cl42["effective_date"],
                "source_document": cl42["source_document"],
                "document": "Updated roof age limit to 18 years for Asbestos.",
                "parameters": {"non_rcc_max_age_years": 18},
            },
        )
        assert r_retry.status_code == 200

        # Scenario 4: Duplicate request with same X-Idempotency-Key does NOT create another PolicyVersion
        r_dup = client.put(
            "/api/admin/guidelines/CL-4.2",
            headers={**headers, "X-Idempotency-Key": idem_key},
            json={
                "title": cl42["title"],
                "category": cl42["category"],
                "irdai_product_tier": cl42["irdai_product_tier"],
                "effective_date": cl42["effective_date"],
                "source_document": cl42["source_document"],
                "document": "Updated roof age limit to 18 years for Asbestos.",
                "parameters": {"non_rcc_max_age_years": 18},
            },
        )
        assert r_dup.status_code == 200

        db = TestSession()
        try:
            active_cfg = get_active_policy_config(db=db)
            assert active_cfg.policy_version == failed_tag
            assert active_cfg.parameters.non_rcc_max_age_years == 18
            assert db.query(PolicyVersion).count() == 2  # v1.0.0 + resumed v1.0.1 only
        finally:
            db.close()


def test_vector_succeeds_sql_activation_fails_and_retrieval_stays_isolated(phase2_env, monkeypatch):
    """Scenario 2 & 8: Vector write succeeds, SQLite activation fails -> retrieval strictly serves active v1.0.0."""
    TestSession, vs = phase2_env
    db = TestSession()
    try:
        active_row = ensure_active_policy_row(db, vs)
        assert active_row.version_tag == "v1.0.0"

        # Fail the SECOND db.commit() (activation flip) after staging commit #1 & ChromaDB upsert succeed
        real_commit = db.commit
        commit_calls = {"count": 0}

        def _fail_on_activation():
            commit_calls["count"] += 1
            if commit_calls["count"] == 2:
                raise RuntimeError("Simulated SQLite activation failure")
            return real_commit()

        monkeypatch.setattr(db, "commit", _fail_on_activation)

        with pytest.raises(RuntimeError, match="SQLite activation failed"):
            upsert_policy_clause(
                db=db,
                vs=vs,
                clause={
                    "clause_id": "CL-4.2",
                    "title": "Staged Unactivated Roof Limit",
                    "category": "Building & Structural Hazard",
                    "irdai_product_tier": "ALL",
                    "effective_date": "2025-04-01",
                    "source_document": "indian_commercial_pc_manual.md",
                    "document": "STAGED_ONLY_SECRET_TEXT roof age limit 18 years.",
                },
                parameters={"non_rcc_max_age_years": 18},
                updated_by="admin@omnirisk.in",
            )

        # Restore real commit for inspection
        monkeypatch.setattr(db, "commit", real_commit)
        active_cfg = get_active_policy_config(db=db)
        assert active_cfg.policy_version == "v1.0.0"
        assert active_cfg.parameters.non_rcc_max_age_years == 25

        # Even though v1.0.1 vectors exist in ChromaDB, retrieval for active v1.0.0 MUST NOT return STAGED_ONLY_SECRET_TEXT!
        hits = vs.query_global_rules(
            ["STAGED_ONLY_SECRET_TEXT roof age limit CL-4.2"],
            top_k=5,
            max_total=10,
            policy_version=active_cfg.policy_version,
        )
        assert hits
        assert all("STAGED_ONLY_SECRET_TEXT" not in h["excerpt"] for h in hits)
    finally:
        db.close()


def test_crash_mid_update_reconciliation_and_rollback_preserves_audit_history(phase2_env):
    """Scenario 3 & 6: Crashed STAGED row reconciled cleanly; rollback restores previous policy & preserves audits."""
    TestSession, vs = phase2_env
    with TestClient(app) as client:
        headers = _admin_headers(client)

        # Run an assessment under v1.0.0 first
        db = TestSession()
        try:
            c_row = db.query(Client).filter(Client.slug == "bengaluru_it_park").first()
            assert c_row is not None
            b1 = run_client_risk_assessment(db=db, client=c_row, vector_store=vs, llm_override=_MockLLM())
            assert b1.policy_version == "v1.0.0"
        finally:
            db.close()

        # Activate v1.0.1 with non_rcc_max_age_years=19
        g_map = {g["clause_id"]: g for g in client.get("/api/admin/guidelines", headers=headers).json()}
        cl42 = g_map["CL-4.2"]
        r_v101 = client.put(
            "/api/admin/guidelines/CL-4.2",
            headers=headers,
            json={
                "title": cl42["title"],
                "category": cl42["category"],
                "irdai_product_tier": cl42["irdai_product_tier"],
                "effective_date": cl42["effective_date"],
                "source_document": cl42["source_document"],
                "document": "V101_MARKER roof age limit 19 years.",
                "parameters": {"non_rcc_max_age_years": 19},
            },
        )
        assert r_v101.status_code == 200

        # Run a second assessment under v1.0.1
        db = TestSession()
        try:
            c_row = db.query(Client).filter(Client.slug == "bengaluru_it_park").first()
            b2 = run_client_risk_assessment(db=db, client=c_row, vector_store=vs, llm_override=_MockLLM())
            assert b2.policy_version == "v1.0.1"

            # Simulate a process crash mid-update: abandoned STAGED row v1.0.99 + orphaned vectors in Chroma
            crashed = PolicyVersion(
                version_tag="v1.0.99",
                effective_date="2025-04-01",
                parameters_json=PolicyParameters().model_dump(mode="json"),
                clauses_json=list(ensure_active_policy_row(db, vs).clauses_json or []),
                status="STAGED",
                vector_status="PENDING",
                previous_version_tag="v1.0.1",
                is_active=False,
            )
            db.add(crashed)
            db.commit()
            vs.ingest_clauses(list(crashed.clauses_json or []), reset=False, policy_version="v1.0.99")
        finally:
            db.close()

        # Reconcile via Admin endpoint -> marks v1.0.99 FAILED and prunes its orphaned vectors
        r_rec = client.post("/api/admin/reconcile-policies", headers=headers)
        assert r_rec.status_code == 200
        rec = r_rec.json()
        assert rec["active_policy_version"] == "v1.0.1"
        assert rec["stale_staged_marked_failed"] == 1
        assert rec["orphaned_vectors_pruned"] >= 1
        assert rec["consistent"] is True

        # Rollback from v1.0.1 -> v1.0.0
        r_rb = client.post(
            "/api/admin/policy-versions/rollback",
            headers=headers,
            json={"reason": "Revert experimental roof-age change"},
        )
        assert r_rb.status_code == 200
        assert r_rb.json()["version_tag"] == "v1.0.0"
        assert r_rb.json()["is_active"] is True

        # Active config & retrieval immediately serve v1.0.0 (not V101_MARKER), while audit history keeps v1.0.0 & v1.0.1
        db = TestSession()
        try:
            cfg_now = get_active_policy_config(db=db)
            assert cfg_now.policy_version == "v1.0.0"
            assert cfg_now.parameters.non_rcc_max_age_years == 25
            hits = vs.query_global_rules(
                ["V101_MARKER roof age limit CL-4.2"],
                top_k=5,
                policy_version="v1.0.0",
            )
            assert all("V101_MARKER" not in h["excerpt"] for h in hits)

            audits = (
                db.query(AssessmentAudit)
                .order_by(AssessmentAudit.version_number.asc())
                .all()
            )
            assert [a.policy_version for a in audits] == ["v1.0.0", "v1.0.1"]
        finally:
            db.close()


def test_concurrent_admin_policy_updates_serialized_cleanly(phase2_env):
    """Scenario 7: Concurrent Admin updates serialize cleanly with unique version tags and zero lost updates."""
    TestSession, vs = phase2_env

    def _worker(clause_id: str, param_patch: dict):
        s = TestSession()
        try:
            active = ensure_active_policy_row(s, vs)
            cl_map = {c["clause_id"]: c for c in (active.clauses_json or [])}
            target = dict(cl_map[clause_id])
            target["document"] = f"{target['document']}\nUpdated concurrently for {clause_id}."
            _, pv = upsert_policy_clause(
                db=s,
                vs=vs,
                clause=target,
                parameters=param_patch,
                updated_by="admin@omnirisk.in",
            )
            return pv.version_tag
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_worker, "CL-4.2", {"non_rcc_max_age_years": 22})
        f2 = pool.submit(_worker, "CL-3.2", {"sprinkler_area_threshold_sqft": 8000.0})
        v1 = f1.result()
        v2 = f2.result()

    assert v1 != v2
    db = TestSession()
    try:
        active = get_active_policy_config(db=db)
        # Because updates were serialized, BOTH parameter edits are preserved in the final active version!
        assert active.parameters.non_rcc_max_age_years == 22
        assert active.parameters.sprinkler_area_threshold_sqft == 8000.0
        assert db.query(PolicyVersion).filter(PolicyVersion.is_active.is_(True)).count() == 1
    finally:
        db.close()


def test_alembic_0008_migration_safety_fresh_and_upgrade_copy(tmp_path: Path):
    """Migration safety: verify both fresh upgrade head and non-destructive upgrade from 0007 (plus copy of live DB if present)."""
    # 1. Fresh DB -> 0007 -> seed row -> upgrade 0008 -> verify row preserved + new columns exist
    db_copy = tmp_path / "upgrade_from_0007.db"
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_copy.as_posix()}")
    command.upgrade(cfg, "0007_audit_actor_attribution")

    eng = create_engine(f"sqlite:///{db_copy.as_posix()}")
    with eng.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO policy_versions (id, version_tag, effective_date, parameters_json, is_active, created_at) "
                "VALUES ('pv-legacy', 'v1.0.0', '2025-04-01', '{}', 1, '2026-01-01 00:00:00')"
            )
        )
    command.upgrade(cfg, "head")

    insp = inspect(eng)
    cols = {c["name"] for c in insp.get_columns("policy_versions")}
    assert {"clauses_json", "status", "vector_status", "previous_version_tag", "idempotency_key", "error_detail"} <= cols
    with eng.connect() as conn:
        row = conn.execute(text("SELECT version_tag, status, vector_status FROM policy_versions WHERE id='pv-legacy'")).fetchone()
        assert row == ("v1.0.0", "ACTIVE", "INDEXED")
    eng.dispose()

    # 2. If user's local omni_risk.db exists, test upgrading a COPY in tmp_path (never mutating original!)
    live_db = PROJECT_ROOT / "omni_risk.db"
    if live_db.exists():
        copied_live = tmp_path / "copied_live_omni_risk.db"
        shutil.copy2(live_db, copied_live)
        cfg_live = Config(str(BACKEND_DIR / "alembic.ini"))
        cfg_live.set_main_option("sqlalchemy.url", f"sqlite:///{copied_live.as_posix()}")
        command.upgrade(cfg_live, "head")
        eng_live = create_engine(f"sqlite:///{copied_live.as_posix()}")
        cols_live = {c["name"] for c in inspect(eng_live).get_columns("policy_versions")}
        assert {"clauses_json", "status", "vector_status", "previous_version_tag", "idempotency_key", "error_detail"} <= cols_live
        eng_live.dispose()
