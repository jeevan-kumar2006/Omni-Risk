"""Phase 6 tests: Alembic fresh migrations, BindingCondition workflow, assessment history/diff/what-if, vector reconciliation, pagination, and health probes."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from types import SimpleNamespace

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.auth.security import hash_password
from app.database import Base, get_db
from app.main import create_app
from app.models import AssessmentAudit, BindingCondition, Client, ClientStepData, PolicyVersion, User
from app.services import risk_engine
from app.services.underwriting.rule_registry import reset_policy_config
from app.services.vector_store import DualNamespaceVectorStore, parse_manual_markdown, reset_vector_store_singleton


def _fake_embed(texts: list[str]) -> list[list[float]]:
    vecs: list[list[float]] = []
    for t in texts:
        low = t.lower()
        vecs.append(
            [
                1.0 if "roof" in low or "asbestos" in low else 0.1,
                1.0 if "fire" in low or "noc" in low or "sprinkler" in low else 0.1,
                1.0 if "bsus" in low or "blus" in low or "sfsp" in low or "underinsurance" in low else 0.1,
                1.0 if "flood" in low or "seismic" in low or "claims" in low else 0.1,
                float(len(t) % 13) / 13.0,
            ]
        )
    return vecs


class _FakeLLM:
    def with_structured_output(self, schema_cls):
        return SimpleNamespace(
            invoke=lambda _prompt: schema_cls(
                recommended_irdai_product="BLUS",
                overall_risk_tier="High",
                guideline_breaches=[],
                mandatory_endorsements=[],
                conditional_binding_requirements=[],
                applicable_deductible_inr=10000,
                executive_summary="Verified Indian P&C risk brief.",
            )
        )


def _setup_test_app(tmp_path: Path, monkeypatch):
    from app.config import get_settings

    reset_policy_config()
    reset_vector_store_singleton()
    db_path = tmp_path / "phase6.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(tmp_path / "chroma"))
    get_settings.cache_clear()

    test_engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: _fake_embed(texts))
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_query", lambda _self, query: _fake_embed([query])[0])

    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma")
    manual_path = Path(__file__).resolve().parents[2] / "data" / "manuals" / "indian_commercial_pc_manual.md"
    vs.ingest_clauses(parse_manual_markdown(manual_path.read_text(encoding="utf-8")), reset=False)

    import app.services.vector_store as vs_mod
    monkeypatch.setattr(vs_mod, "_vector_store_instance", vs)
    monkeypatch.setattr("app.services.risk_engine.get_vector_store", lambda: vs)
    monkeypatch.setattr("app.routers.admin.get_vector_store", lambda: vs)
    monkeypatch.setattr("app.routers.clients.get_vector_store", lambda: vs)
    monkeypatch.setattr("app.main.get_vector_store", lambda: vs)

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
        admin = User(
            email="admin6@omni-risk.in",
            full_name="Phase 6 Admin",
            hashed_password=hash_password("StrongPass123"),
            role="ADMIN",
        )
        uw = User(
            email="uw6@omni-risk.in",
            full_name="Phase 6 Underwriter",
            hashed_password=hash_password("StrongPass123"),
            role="UNDERWRITER",
        )
        db.add_all([admin, uw])
        db.commit()
        db.refresh(admin)
        db.refresh(uw)

        c1 = Client(underwriter_id=uw.id, display_name="Kaveri Textiles Pvt Ltd")
        c2 = Client(underwriter_id=uw.id, display_name="Deccan Agro Cold Chain")
        db.add_all([c1, c2])
        db.flush()

        # c1 starts with Asbestos 28yr roof + expired NOC + sprinkler gap -> High Risk with binding conditions
        steps_c1 = [
            ClientStepData(
                client_id=c1.id,
                step_number=1,
                status="UPLOADED",
                source_document="01.pdf",
                raw_text="Sum insured INR 12 Cr GSTIN 29AABCU9603R1ZM",
                extracted_json={
                    "gstin": "29AABCU9603R1ZM",
                    "legal_entity_name": "Kaveri Textiles Pvt Ltd",
                    "pincode": "560058",
                    "occupancy_type": "Textile Spinning Unit",
                    "reinstatement_value_inr": 120_000_000,
                    "sum_insured_inr": 120_000_000,
                    "valuation_status": "VERIFIED",
                },
                vector_sync_status="PENDING_SYNC",
            ),
            ClientStepData(
                client_id=c1.id,
                step_number=2,
                status="UPLOADED",
                source_document="02.pdf",
                raw_text="Asbestos roof age 28 years Zone II Low flood",
                extracted_json={
                    "building_age_years": 28,
                    "roof_construction": "Asbestos",
                    "floor_area_sqft": 45000,
                    "bis_seismic_zone": "Zone II",
                    "stfi_flood_proximity": "Low",
                    "structural_docs": "VERIFIED",
                },
                vector_sync_status="FAILED",
            ),
            ClientStepData(
                client_id=c1.id,
                step_number=3,
                status="UPLOADED",
                source_document="03.pdf",
                raw_text="Expired Fire NOC sprinkler false CEA valid",
                extracted_json={
                    "fire_noc_number": "KA-2021-01",
                    "fire_noc_expiry_date": "2023-03-31",
                    "fire_noc_status": "EXPIRED",
                    "nbc_group": "Group G",
                    "sprinkler_installed": False,
                    "hydrant_status": "Functional",
                    "cea_electrical_audit_valid": True,
                },
                vector_sync_status="SYNCED",
            ),
            ClientStepData(
                client_id=c1.id,
                step_number=4,
                status="UPLOADED",
                source_document="04.pdf",
                raw_text="Zero prior claims",
                extracted_json={
                    "prior_claims_count_3yr": 0,
                    "total_loss_inr": 0,
                    "peril_categories": [],
                    "claims_history": "VERIFIED",
                },
                vector_sync_status="SYNCED",
            ),
        ]
        db.add_all(steps_c1)
        db.commit()
        ids = {"uw_email": uw.email, "admin_email": admin.email, "c1_id": c1.id, "c2_id": c2.id}

    return app, TestingSessionLocal, vs, ids


def test_alembic_fresh_db_migration(tmp_path: Path, monkeypatch):
    """Verify alembic upgrade head builds all 7 schema tables cleanly on a brand-new SQLite file."""
    fresh_db = tmp_path / "alembic_fresh.db"
    monkeypatch.setenv("ALEMBIC_DATABASE_URL", f"sqlite:///{fresh_db}")
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{fresh_db}")
    command.upgrade(cfg, "head")

    eng = create_engine(f"sqlite:///{fresh_db}")
    tables = set(inspect(eng).get_table_names())
    assert {
        "users",
        "clients",
        "client_step_data",
        "assessment_audits",
        "document_artifacts",
        "policy_versions",
        "binding_conditions",
        "alembic_version",
    }.issubset(tables)

    with eng.connect() as conn:
        step_cols = {c["name"] for c in inspect(eng).get_columns("client_step_data")}
        audit_cols = {c["name"] for c in inspect(eng).get_columns("assessment_audits")}
        assert {"extraction_metadata", "vector_sync_status"}.issubset(step_cols)
        assert {"version_number", "policy_version", "input_snapshot_json", "deterministic_findings_json", "model_used"}.issubset(audit_cols)
        res = conn.execute(text("PRAGMA journal_mode;")).scalar()
        assert res is not None


def test_assessment_history_compare_whatif_and_conditions_workflow(tmp_path: Path, monkeypatch):
    """Verify persistent BindingConditions, versioned history, comparison diff, and non-destructive what-if."""
    app, SessionLocal, vs, ids = _setup_test_app(tmp_path, monkeypatch)

    # Monkeypatch assessment helper to use _FakeLLM deterministically
    orig_run = risk_engine.run_client_risk_assessment
    monkeypatch.setattr(
        "app.routers.clients.run_client_risk_assessment",
        lambda db, client: orig_run(db=db, client=client, vector_store=vs, llm_override=_FakeLLM()),
    )
    orig_whatif = risk_engine.run_what_if_assessment
    monkeypatch.setattr(
        "app.routers.clients.run_what_if_assessment",
        lambda db, client, step_overrides, run_llm=False: orig_whatif(
            db=db, client=client, step_overrides=step_overrides, run_llm=run_llm, vector_store=vs, llm_override=_FakeLLM()
        ),
    )

    with TestClient(app) as tc:
        tok = tc.post("/api/auth/login", json={"email": ids["uw_email"], "password": "StrongPass123"}).json()["access_token"]
        headers = {"Authorization": f"Bearer {tok}"}

        # 1. Run baseline assessment v1 -> High risk with persistent BindingConditions
        r1 = tc.post(f"/api/clients/{ids['c1_id']}/assess", headers=headers)
        assert r1.status_code == 200
        b1 = r1.json()
        assert b1["overall_risk_tier"] == "High"
        assert b1["assessment_id"]

        conds = tc.get(f"/api/clients/{ids['c1_id']}/conditions", headers=headers).json()
        assert len(conds) >= 1
        c_first = conds[0]
        assert c_first["status"] == "OPEN"

        # Direct OPEN -> VERIFIED must fail with 422
        bad = tc.patch(
            f"/api/clients/{ids['c1_id']}/conditions/{c_first['id']}",
            headers=headers,
            json={"status": "VERIFIED", "evidence_note": "Tried skipping"},
        )
        assert bad.status_code == 422

        # OPEN -> EVIDENCE_SUBMITTED -> VERIFIED succeeds with reviewer email
        sub = tc.patch(
            f"/api/clients/{ids['c1_id']}/conditions/{c_first['id']}",
            headers=headers,
            json={"status": "EVIDENCE_SUBMITTED", "evidence_note": "Uploaded renewed KA Fire NOC PDF."},
        )
        assert sub.status_code == 200
        assert sub.json()["status"] == "EVIDENCE_SUBMITTED"
        assert sub.json()["updated_by"] == ids["uw_email"]

        ver = tc.patch(
            f"/api/clients/{ids['c1_id']}/conditions/{c_first['id']}",
            headers=headers,
            json={"status": "VERIFIED"},
        )
        assert ver.status_code == 200
        assert ver.json()["status"] == "VERIFIED"

        # Test WAIVED requires waiver_reason >= 5 chars
        if len(conds) > 1:
            bad_w = tc.patch(
                f"/api/clients/{ids['c1_id']}/conditions/{conds[1]['id']}",
                headers=headers,
                json={"status": "WAIVED", "waiver_reason": "no"},
            )
            assert bad_w.status_code == 422
            ok_w = tc.patch(
                f"/api/clients/{ids['c1_id']}/conditions/{conds[1]['id']}",
                headers=headers,
                json={"status": "WAIVED", "waiver_reason": "RCC retrofit scheduled under signed SLA."},
            )
            assert ok_w.status_code == 200
            assert ok_w.json()["status"] == "WAIVED"

        # 2. Non-destructive What-If simulation changing roof to RCC, Fire NOC VALID, sprinkler True -> Low risk without DB mutation
        whatif_resp = tc.post(
            f"/api/clients/{ids['c1_id']}/what-if",
            headers=headers,
            json={
                "step_overrides": {
                    "2": {"roof_construction": "RCC", "building_age_years": 8},
                    "3": {"fire_noc_status": "VALID", "fire_noc_expiry_date": "2028-12-31", "sprinkler_installed": True},
                },
                "run_llm": False,
            },
        )
        assert whatif_resp.status_code == 200
        assert whatif_resp.json()["overall_risk_tier"] in {"Low", "Moderate"}
        assert whatif_resp.json()["overall_risk_tier"] != "High"
        assert whatif_resp.json()["guideline_breaches"] == []
        # Verify Step 2 in DB was NOT mutated!
        detail = tc.get(f"/api/clients/{ids['c1_id']}", headers=headers).json()
        assert detail["steps"]["2"]["extracted_json"]["roof_construction"] == "Asbestos"
        assert detail["steps"]["2"]["extracted_json"]["building_age_years"] == 28

        # 3. Mutate steps via PATCH cleanly + run assessment v2, then compare v1 vs v2
        tc.patch(
            f"/api/clients/{ids['c1_id']}/steps/2",
            headers=headers,
            json={"data": {"roof_construction": "RCC", "building_age_years": 8}},
        )
        r2 = tc.post(f"/api/clients/{ids['c1_id']}/assess", headers=headers)
        assert r2.status_code == 200
        b2 = r2.json()

        hist_resp = tc.get(f"/api/clients/{ids['c1_id']}/assessments", headers=headers)
        assert hist_resp.status_code == 200
        assert int(hist_resp.headers["X-Total-Count"]) == 2
        hist = hist_resp.json()
        assert hist[0]["version_number"] == 2
        assert hist[1]["version_number"] == 1

        cmp_resp = tc.get(
            f"/api/clients/{ids['c1_id']}/assessments/compare",
            params={"baseline_id": b1["assessment_id"], "candidate_id": b2["assessment_id"]},
            headers=headers,
        )
        assert cmp_resp.status_code == 200
        cmp_data = cmp_resp.json()
        assert "CL-4.2" in cmp_data["resolved_breaches"]


def test_admin_policy_versions_reconcile_pagination_and_health(tmp_path: Path, monkeypatch):
    """Verify PolicyVersion audit history, vector reconciliation, pagination headers, health probes, and Request-ID."""
    app, SessionLocal, vs, ids = _setup_test_app(tmp_path, monkeypatch)

    with TestClient(app) as tc:
        tok_admin = tc.post("/api/auth/login", json={"email": ids["admin_email"], "password": "StrongPass123"}).json()["access_token"]
        headers_admin = {"Authorization": f"Bearer {tok_admin}"}

        # Health probes & Request-ID
        live = tc.get("/health/live", headers={"X-Request-ID": "trace-abc-123"})
        assert live.status_code == 200
        assert live.json() == {"status": "live"}
        assert live.headers["X-Request-ID"] == "trace-abc-123"

        ready = tc.get("/health/ready")
        assert ready.status_code == 200
        assert ready.json()["database"] is True
        assert ready.json()["vector_store"] is True

        # Error envelope preserves `detail` + structured `error`
        err = tc.get("/api/clients/nonexistent-id", headers=headers_admin)
        assert err.status_code == 404
        assert "detail" in err.json()
        assert err.json()["error"]["code"] == "HTTP_404"
        assert err.json()["error"]["request_id"]

        # Pagination X-Total-Count
        p_clients = tc.get("/api/clients?limit=1&offset=0", headers=headers_admin)
        assert p_clients.status_code == 200
        assert int(p_clients.headers["X-Total-Count"]) == 2
        assert len(p_clients.json()) == 1

        p_users = tc.get("/api/admin/users?limit=1&offset=0", headers=headers_admin)
        assert p_users.status_code == 200
        assert int(p_users.headers["X-Total-Count"]) == 2
        assert len(p_users.json()) == 1

        # Simulate sync drift AFTER startup lifespan and verify manual reconcile endpoint repairs it
        with SessionLocal() as db:
            db.query(ClientStepData).filter(
                ClientStepData.client_id == ids["c1_id"],
                ClientStepData.step_number == 1,
            ).update({"vector_sync_status": "PENDING_SYNC"})
            db.query(ClientStepData).filter(
                ClientStepData.client_id == ids["c1_id"],
                ClientStepData.step_number == 2,
            ).update({"vector_sync_status": "FAILED"})
            db.commit()

        # Vector reconciliation repairs PENDING_SYNC and FAILED steps
        rec = tc.post("/api/admin/reconcile-vectors", headers=headers_admin)
        assert rec.status_code == 200
        rec_data = rec.json()
        assert rec_data["checked_steps"] == 2
        assert rec_data["reconciled_steps"] == 2
        assert rec_data["failed_steps"] == 0
        assert vs.client_doc_count(ids["c1_id"]) > 0

        # Admin PolicyVersion history & parameter sensitivity
        upd = tc.put(
            "/api/admin/guidelines/CL-4.2",
            headers=headers_admin,
            json={
                "title": "Tightened Roof Age Limit",
                "category": "Building & Roof Construction",
                "irdai_product_tier": "ALL",
                "effective_date": "2026-01-01",
                "document": "Maximum non-RCC roof age tightened to 15 years across all tiers.",
                "source_document": "indian_commercial_pc_manual.md",
                "parameters": {"non_rcc_max_age_years": 15},
            },
        )
        assert upd.status_code == 200
        versions = tc.get("/api/admin/policy-versions", headers=headers_admin).json()
        assert len(versions) >= 1
        assert versions[0]["is_active"] is True
        assert versions[0]["parameters_json"]["non_rcc_max_age_years"] == 15

        rst = tc.post("/api/admin/policy-versions/reset", headers=headers_admin)
        assert rst.status_code == 200
        assert rst.json()["parameters_json"]["non_rcc_max_age_years"] == 25
