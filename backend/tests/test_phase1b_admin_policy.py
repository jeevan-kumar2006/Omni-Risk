"""Phase 1B tests: Authoritative Admin Policy Parameter Schema, UI contract parity & dynamic behavior."""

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
PROJECT_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.services.seeder import run_startup_seeder
from app.services.underwriting.rule_registry import CLAUSE_PARAM_MAP, PolicyParameters, reset_policy_config
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


@pytest.fixture()
def isolated_policy_env(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "test_policy.db"
    chroma_dir = tmp_path / "chroma_policy"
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


def test_frontend_admin_portal_keys_match_backend_clause_param_map():
    """AdminPortal.tsx CLAUSE_PARAM_KEYS must match backend CLAUSE_PARAM_MAP 1:1 with zero drift."""
    admin_tsx = (PROJECT_ROOT / "frontend" / "src" / "pages" / "AdminPortal.tsx").read_text(encoding="utf-8")
    m = re.search(
        r"export const CLAUSE_PARAM_KEYS:\s*Record<string,\s*string\[\]>\s*=\s*\{(.*?)\};",
        admin_tsx,
        re.DOTALL,
    )
    assert m is not None, "CLAUSE_PARAM_KEYS export not found in AdminPortal.tsx"
    body = m.group(1)
    entries = re.findall(r"'(CL-[^']+)':\s*\[(.*?)\]", body, re.DOTALL)
    ui_map: dict[str, list[str]] = {}
    for cid, keys_raw in entries:
        ui_map[cid] = re.findall(r"'([^']+)'", keys_raw)

    assert set(ui_map.keys()) == set(CLAUSE_PARAM_MAP.keys())
    for cid, expected_keys in CLAUSE_PARAM_MAP.items():
        assert sorted(ui_map[cid]) == sorted(expected_keys), f"Mismatch on clause {cid}"


def test_admin_param_schema_all_clauses_validation_and_dynamic_assessment(isolated_policy_env, monkeypatch):
    """Test schema endpoint, every configurable clause update, validation rejections, and downstream assessment impact."""
    settings = get_settings()
    defaults = PolicyParameters().model_dump()

    with TestClient(app) as client:
        a_tok = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        ).json()["access_token"]
        u_tok = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        ).json()["access_token"]
        a_headers = {"Authorization": f"Bearer {a_tok}"}
        u_headers = {"Authorization": f"Bearer {u_tok}"}

        # 1. Underwriter blocked (403)
        assert client.get("/api/admin/guidelines/param-schema", headers=u_headers).status_code == 403

        # 2. Schema lists all 11 configurable clauses accurately
        r_schema = client.get("/api/admin/guidelines/param-schema", headers=a_headers)
        assert r_schema.status_code == 200
        schema_data = r_schema.json()
        assert set(schema_data["clauses"].keys()) == set(CLAUSE_PARAM_MAP.keys())
        for cid, keys in CLAUSE_PARAM_MAP.items():
            returned_keys = [d["key"] for d in schema_data["clauses"][cid]]
            assert returned_keys == list(keys)

        # 3. Every supported clause can be updated via PUT /api/admin/guidelines/{clause_id}
        guidelines_by_id = {g["clause_id"]: g for g in client.get("/api/admin/guidelines", headers=a_headers).json()}
        for cid, keys in CLAUSE_PARAM_MAP.items():
            g = guidelines_by_id[cid]
            payload_params = {k: defaults[k] for k in keys}
            resp = client.put(
                f"/api/admin/guidelines/{cid}",
                headers=a_headers,
                json={
                    "title": g["title"],
                    "category": g["category"],
                    "irdai_product_tier": g["irdai_product_tier"],
                    "effective_date": g["effective_date"],
                    "source_document": g["source_document"],
                    "document": g["document"],
                    "parameters": payload_params,
                },
            )
            assert resp.status_code == 200, f"Failed updating {cid}: {resp.text}"

        # 4. Invalid values, missing/None values, wrong keys, unsupported clause -> 422
        cl42 = guidelines_by_id["CL-4.2"]
        for bad_params in (
            {"non_rcc_max_age_years": 999},  # > le=80 and > decline age
            {"non_rcc_max_age_years": None},  # null/missing numeric
            {"nonexistent_key": 10},  # unsupported key on CL-4.2
        ):
            r_bad = client.put(
                "/api/admin/guidelines/CL-4.2",
                headers=a_headers,
                json={
                    "title": cl42["title"],
                    "category": cl42["category"],
                    "irdai_product_tier": cl42["irdai_product_tier"],
                    "effective_date": cl42["effective_date"],
                    "source_document": cl42["source_document"],
                    "document": cl42["document"],
                    "parameters": bad_params,
                },
            )
            assert r_bad.status_code == 422

        # Unsupported clause CL-7.1 with parameters -> 422
        cl71 = guidelines_by_id["CL-7.1"]
        r_unsup = client.put(
            "/api/admin/guidelines/CL-7.1",
            headers=a_headers,
            json={
                "title": cl71["title"],
                "category": cl71["category"],
                "irdai_product_tier": cl71["irdai_product_tier"],
                "effective_date": cl71["effective_date"],
                "source_document": cl71["source_document"],
                "document": cl71["document"],
                "parameters": {"non_rcc_max_age_years": 20},
            },
        )
        assert r_unsup.status_code == 422

        # 5. Dynamic parameter update on newly exposed CL-3.2 + CL-4.2 affects subsequent assessment without code changes
        # Tighten CL-3.2 sprinkler area threshold from 10,000 to 5,000 sq.ft and CL-6.1 high_risk_claims_count_threshold=0
        cl32 = guidelines_by_id["CL-3.2"]
        r_upd32 = client.put(
            "/api/admin/guidelines/CL-3.2",
            headers=a_headers,
            json={
                "title": cl32["title"],
                "category": cl32["category"],
                "irdai_product_tier": cl32["irdai_product_tier"],
                "effective_date": cl32["effective_date"],
                "source_document": cl32["source_document"],
                "document": cl32["document"],
                "parameters": {"sprinkler_area_threshold_sqft": 5000.0},
            },
        )
        assert r_upd32.status_code == 200

        # Verify param-schema now reflects updated live value 5000.0
        schema_after = client.get("/api/admin/guidelines/param-schema", headers=a_headers).json()
        assert schema_after["clauses"]["CL-3.2"][0]["current_value"] == 5000.0

        # Assess mysuru_rice_mill with what-if (area=8,000 sq.ft > 5,000, sprinkler=False) -> triggers CL-3.2 breach
        clients_list = client.get("/api/clients", headers=u_headers).json()
        rice_mill = next(c for c in clients_list if "Rice Mill" in c["display_name"])
        r_whatif = client.post(
            f"/api/clients/{rice_mill['id']}/what-if",
            headers=u_headers,
            json={"step_overrides": {"2": {"floor_area_sqft": 8000}}, "run_llm": False},
        )
        assert r_whatif.status_code == 200
        breach_ids = {b["clause_id"] for b in r_whatif.json()["guideline_breaches"]}
        assert "CL-3.2" in breach_ids
