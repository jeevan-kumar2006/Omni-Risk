"""Comprehensive offline + mocked RAG backend test suite for Omni Risk."""

from __future__ import annotations

import hashlib
import os
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import Client, ClientStepData, User
from app.services.pdf_parser import extract_pdf_text, parse_step_pdf
from app.services.query_builder import build_targeted_queries
from app.services.risk_engine import _LLMGuidelineBreach, _LLMIndianRiskDraft, apply_deterministic_guards, run_client_risk_assessment
from app.services.seeder import run_startup_seeder
from app.services.vector_store import DualNamespaceVectorStore, parse_manual_markdown, reset_vector_store_singleton
from scripts.generate_synthetic_pdfs import generate_all_synthetic_pdfs, get_demo_scenarios


def _fake_embed(text: str) -> list[float]:
    """Deterministic lightweight 32-dim cosine embedding for offline tests."""
    vec = [0.0] * 32
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    for tok in tokens:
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
    """Point SQLite and ChromaDB to isolated temporary paths per test."""
    db_path = tmp_path / "test_omni.db"
    chroma_dir = tmp_path / "chroma_test"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")

    get_settings.cache_clear()
    reset_vector_store_singleton()

    # Rebind SQLAlchemy engine/session for temp DB
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    import app.database as db_mod
    import app.services.seeder as seeder_mod

    test_engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    TestSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)

    # Mock embedding functions so ChromaDB operates 100% offline with zero network calls
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: [_fake_embed(t) for t in texts])
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_query", lambda _self, query: _fake_embed(query))

    Base.metadata.create_all(bind=test_engine)

    def _override_get_db():
        s = TestSession()
        try:
            yield s
        finally:
            s.close()

    from app.database import get_db
    app.dependency_overrides[get_db] = _override_get_db

    vs = DualNamespaceVectorStore(persist_dir=chroma_dir)
    import app.services.vector_store as vs_mod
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


def test_manual_validation_and_19_clauses():
    settings = get_settings()
    clauses = parse_manual_markdown(settings.manual_path.read_text(encoding="utf-8"), settings.manual_path.name)
    assert len(clauses) == 19
    ids = {c["clause_id"] for c in clauses}
    assert {"CL-1.1", "CL-1.2", "CL-2.2", "CL-3.1", "CL-4.2", "CL-5.1", "CL-6.1", "CL-7.3", "CL-7.4"} <= ids


def test_config_and_runtime_pins():
    import bcrypt
    from app.config import Settings

    default_settings = Settings(_env_file=None)
    assert default_settings.NVIDIA_MODEL == "nvidia/nemotron-3.5-lightning-30b-a3b"
    assert default_settings.NVIDIA_FALLBACK_MODELS == ""
    assert default_settings.nvidia_fallback_models_list == []
    assert default_settings.NVIDIA_BASE_URL == "https://integrate.api.nvidia.com/v1"
    assert default_settings.NVIDIA_ENABLE_THINKING is False
    assert default_settings.GEMINI_EMBEDDING_MODEL == "models/gemini-embedding-001"
    assert not hasattr(default_settings, "GEMINI_MODEL")
    assert not hasattr(default_settings, "GROQ_MODEL")
    assert "http://localhost:5173" in default_settings.allowed_origins_list
    assert bcrypt.__version__ == "4.0.1"


def test_llm_fallback_to_secondary_nvidia_model_on_primary_failure(monkeypatch):
    import sys
    import types
    from app.services.llm_client import invoke_structured_with_fallback

    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-test-key")
    monkeypatch.setenv("NVIDIA_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
    monkeypatch.setenv("NVIDIA_FALLBACK_MODELS", "nvidia/nemotron-3.5-super-vl-120b-a12b")
    get_settings.cache_clear()

    expected_draft = _LLMIndianRiskDraft(
        recommended_irdai_product="BSUS",
        overall_risk_tier="Low",
        applicable_deductible_inr=5000,
        executive_summary="NVIDIA fallback succeeded.",
    )

    captured_calls: list[dict] = []

    class _MockChatNVIDIA:
        def __init__(self, **kwargs):
            captured_calls.append(kwargs)
            self._model = kwargs.get("model")

        def invoke(self, _messages):
            if self._model == "nvidia/nemotron-3.5-lightning-30b-a3b":
                raise RuntimeError("503 Primary NIM unavailable")

            class _Msg:
                content = f"```json\n{expected_draft.model_dump_json()}\n```"

            return _Msg()

    fake_nvidia_mod = types.ModuleType("langchain_nvidia_ai_endpoints")
    fake_nvidia_mod.ChatNVIDIA = _MockChatNVIDIA
    monkeypatch.setitem(sys.modules, "langchain_nvidia_ai_endpoints", fake_nvidia_mod)

    result = invoke_structured_with_fallback(_LLMIndianRiskDraft, "test prompt")
    assert result.executive_summary == "NVIDIA fallback succeeded."
    assert [c["model"] for c in captured_calls] == [
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        "nvidia/nemotron-3.5-super-vl-120b-a12b",
    ]
    get_settings.cache_clear()


def test_langsmith_tracing_configuration(monkeypatch):
    from app.config import configure_langsmith

    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    monkeypatch.setenv("LANGSMITH_API_KEY", "lsv2_pt_test_key")
    monkeypatch.setenv("LANGSMITH_PROJECT", "omni-risk-test")
    get_settings.cache_clear()

    assert configure_langsmith() is True
    assert os.environ["LANGSMITH_TRACING"] == "true"
    assert os.environ["LANGCHAIN_TRACING_V2"] == "true"
    assert os.environ["LANGSMITH_PROJECT"] == "omni-risk-test"

    # Placeholder key must disable tracing cleanly
    monkeypatch.setenv("LANGSMITH_API_KEY", "your_langsmith_api_key_here")
    get_settings.cache_clear()
    assert configure_langsmith() is False
    assert os.environ["LANGSMITH_TRACING"] == "false"
    get_settings.cache_clear()


def test_synthetic_pdf_generation_and_parsing(tmp_path: Path):
    generated = generate_all_synthetic_pdfs(output_root=tmp_path / "synth")
    assert len(generated) == 5
    assert sum(len(v) for v in generated.values()) == 18

    # Verify Malnad Spice has only 2 PDFs (Steps 3 & 4 intentionally omitted)
    assert [p.name for p in generated["malnad_spice_cold_storage"]] == [
        "01_gst_ce_valuation.pdf",
        "02_structural_oc_hazard.pdf",
    ]

    # Verify Peenya Garment Unit parses exact expected fields
    peenya_files = {p.name: p for p in generated["peenya_garment_unit"]}
    s1 = parse_step_pdf(1, extract_pdf_text(peenya_files["01_gst_ce_valuation.pdf"].read_bytes()), "01_gst_ce_valuation.pdf")
    assert s1["gstin"] == "29AABCR9012K1Z8"
    assert s1["reinstatement_value_inr"] == 150_000_000
    assert s1["sum_insured_inr"] == 120_000_000

    s2 = parse_step_pdf(2, extract_pdf_text(peenya_files["02_structural_oc_hazard.pdf"].read_bytes()), "02_structural_oc_hazard.pdf")
    assert s2["building_age_years"] == 28
    assert s2["roof_construction"] == "Asbestos"

    s3 = parse_step_pdf(3, extract_pdf_text(peenya_files["03_state_fire_noc_audit.pdf"].read_bytes()), "03_state_fire_noc_audit.pdf")
    assert s3["fire_noc_status"] == "EXPIRED"
    assert s3["sprinkler_installed"] is False

    s4 = parse_step_pdf(4, extract_pdf_text(peenya_files["04_prior_claims_loss_run.pdf"].read_bytes()), "04_prior_claims_loss_run.pdf")
    assert s4["prior_claims_count_3yr"] == 2
    assert s4["total_loss_inr"] == 4_500_000


def test_query_builder_no_raw_json_brackets():
    queries = build_targeted_queries(
        {
            1: {"reinstatement_value_inr": 150_000_000, "sum_insured_inr": 120_000_000, "occupancy_type": "Garment Unit"},
            2: {"building_age_years": 28, "roof_construction": "Asbestos", "floor_area_sqft": 15000, "bis_seismic_zone": "Zone II", "stfi_flood_proximity": "Moderate"},
            3: {"fire_noc_status": "MISSING", "sprinkler_installed": False},
            4: {"claims_history": "UNVERIFIED"},
        }
    )
    for group in (queries["global_rules"], queries["client_docs"]):
        assert len(group) >= 4
        for q in group:
            assert "{" not in q and "}" not in q


def test_auth_rbac_and_tenant_isolation(isolated_env):
    TestSession, _vs = isolated_env
    settings = get_settings()
    with TestClient(app) as client:
        # Health & /docs OpenAPI
        assert client.get("/docs").status_code == 200
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["global_clauses_count"] == 19
        assert h.json()["model"] == settings.NVIDIA_MODEL
        expected_backup = settings.nvidia_fallback_models_list[0] if settings.nvidia_fallback_models_list else None
        assert h.json()["backup_model"] == expected_backup
        assert h.json()["embedding_model"] == "models/gemini-embedding-001"
        assert "groq_api_key_configured" not in h.json()

        # Login Priya (UNDERWRITER)
        u_res = client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        assert u_res.status_code == 200
        u_headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}

        # Priya sees all 5 seeded scenarios
        c_list = client.get("/api/clients", headers=u_headers).json()
        assert len(c_list) == 5

        # Priya blocked from Admin endpoints
        assert client.get("/api/admin/guidelines", headers=u_headers).status_code == 403

        # Login Admin & create second underwriter
        a_res = client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        assert a_res.status_code == 200
        a_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}

        create_u2 = client.post(
            "/api/admin/users",
            headers=a_headers,
            json={
                "email": "vikram@omnirisk.in",
                "full_name": "Vikram Rao",
                "password": "Vikram@Password1",
                "role": "UNDERWRITER",
            },
        )
        assert create_u2.status_code == 201
        u2_res = client.post("/api/auth/login", json={"email": "vikram@omnirisk.in", "password": "Vikram@Password1"})
        u2_headers = {"Authorization": f"Bearer {u2_res.json()['access_token']}"}

        # Vikram sees 0 clients and gets 403 trying to access Priya's client
        assert client.get("/api/clients", headers=u2_headers).json() == []
        priya_client_id = c_list[0]["id"]
        assert client.get(f"/api/clients/{priya_client_id}", headers=u2_headers).status_code == 403
        assert client.post(f"/api/clients/{priya_client_id}/assess", headers=u2_headers).status_code == 403


def test_chroma_client_namespace_strict_isolation(isolated_env):
    TestSession, vs = isolated_env
    db = TestSession()
    try:
        peenya = db.query(Client).filter(Client.slug == "peenya_garment_unit").first()
        ank = db.query(Client).filter(Client.slug == "ankleshwar_chemical_godown").first()
        assert peenya and ank

        hits = vs.query_client_documents(peenya.id, ["Hazardous chemical solvents Gujarat"], top_k=5, max_total=10)
        assert hits
        assert all(h["source_document"] in {
            "01_gst_ce_valuation.pdf",
            "02_structural_oc_hazard.pdf",
            "03_state_fire_noc_audit.pdf",
            "04_prior_claims_loss_run.pdf",
        } for h in hits)
        # Ensure Ankleshwar text never leaks into Peenya retrieval
        assert all("Narmada" not in h["excerpt"] and "Ankleshwar" not in h["excerpt"] for h in hits)
    finally:
        db.close()


def test_skip_flow_and_deterministic_guards(isolated_env, monkeypatch):
    TestSession, vs = isolated_env
    settings = get_settings()

    with TestClient(app) as api_client:
        a_res = api_client.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        admin_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}
        u_res = api_client.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        uw_id = u_res.json()["user"]["id"]
        headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}

        # Admin creates and assigns a brand new client, then Underwriter skips Steps 1/3
        new_c = api_client.post(
            "/api/clients",
            headers=admin_headers,
            json={"display_name": "Kaveri Plastics Hub", "underwriter_id": uw_id},
        ).json()
        cid = new_c["id"]

        skip1 = api_client.post(
            f"/api/clients/{cid}/steps/1/skip",
            headers=headers,
            json={
                "manual_data": {
                    "gstin": "29AABCK1111M1Z3",
                    "legal_entity_name": "Kaveri Plastics Hub",
                    "pincode": "560099",
                    "occupancy_type": "Plastics Molding Unit",
                    "reinstatement_value_inr": 40_000_000,
                    "sum_insured_inr": 38_000_000,
                }
            },
        )
        assert skip1.status_code == 200
        assert skip1.json()["extracted_json"]["valuation_status"] == "UNVERIFIED"

        skip3 = api_client.post(f"/api/clients/{cid}/steps/3/skip", headers=headers, json={})
        assert skip3.status_code == 200
        assert skip3.json()["extracted_json"]["fire_noc_status"] == "MISSING"

        skip4 = api_client.post(f"/api/clients/{cid}/steps/4/skip", headers=headers, json={})
        assert skip4.status_code == 200
        assert skip4.json()["extracted_json"]["claims_history"] == "UNVERIFIED"

        # Mock LLM returning an overly optimistic Low rating & wrong product & hallucinated clause
        fake_draft = _LLMIndianRiskDraft(
            recommended_irdai_product="SFSP",  # Wrong for Rs 4 Cr -> Guard must correct to BSUS
            overall_risk_tier="Low",           # Wrong for skipped Step 3 -> Guard must escalate to High
            skipped_documents=[],
            key_risk_indicators=["Manual valuation"],
            guideline_breaches=[
                _LLMGuidelineBreach(
                    clause_id="CL-99.9",  # Hallucinated -> Guard must strip
                    policy_limit="Fake",
                    client_actual_value="Fake",
                    source_document="Fake",
                    severity="Warning",
                )
            ],
            mandatory_endorsements=[],
            conditional_binding_requirements=[],
            applicable_deductible_inr=5000,  # Guard must raise to >= 10000 due to skipped Step 4
            executive_summary="Test summary.",
        )

        db = TestSession()
        try:
            client_obj = db.get(Client, cid)
            brief = run_client_risk_assessment(db=db, client=client_obj, vector_store=vs, llm_override=_FakeLLM(fake_draft))
            assert brief.recommended_irdai_product == "BSUS"
            assert brief.overall_risk_tier == "High"
            assert brief.applicable_deductible_inr >= 10_000
            assert len(brief.skipped_documents) == 4
            assert all(b.clause_id != "CL-99.9" for b in brief.guideline_breaches)
            assert len(brief.retrieved_evidence) > 0
        finally:
            db.close()


def test_admin_live_clause_edit_and_patch_step(isolated_env):
    TestSession, _vs = isolated_env
    settings = get_settings()
    with TestClient(app) as api_client:
        a_res = api_client.post("/api/auth/login", json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD})
        a_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}
        u_res = api_client.post("/api/auth/login", json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD})
        u_headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}

        # Admin edits CL-4.2 live
        clauses = api_client.get("/api/admin/guidelines", headers=a_headers).json()
        cl_42 = next(c for c in clauses if c["clause_id"] == "CL-4.2")
        put_res = api_client.put(
            "/api/admin/guidelines/CL-4.2",
            headers=a_headers,
            json={
                "title": cl_42["title"],
                "category": cl_42["category"],
                "irdai_product_tier": "ALL",
                "effective_date": "2025-05-01",
                "source_document": cl_42["source_document"],
                "document": cl_42["document"].replace("25 years", "15 years"),
            },
        )
        assert put_res.status_code == 200
        assert "15 years" in put_res.json()["document"]

        # Underwriter patches Step 2 via Live JSON Inspector
        clients = api_client.get("/api/clients", headers=u_headers).json()
        blr_id = next(c["id"] for c in clients if c["slug"] == "bengaluru_it_park")
        patch_res = api_client.patch(
            f"/api/clients/{blr_id}/steps/2",
            headers=u_headers,
            json={"data": {"building_age_years": 30, "roof_construction": "Asbestos"}},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["extracted_json"]["building_age_years"] == 30
        assert patch_res.json()["extracted_json"]["roof_construction"] == "Asbestos"


def test_step_pdf_upload_endpoint(isolated_env, tmp_path: Path):
    TestSession, vs = isolated_env
    settings = get_settings()
    generated = generate_all_synthetic_pdfs(output_root=tmp_path / "upload_pdfs")
    peenya_pdfs = {p.name: p for p in generated["peenya_garment_unit"]}

    with TestClient(app) as api_client:
        a_res = api_client.post("/api/auth/login", json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD})
        admin_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}
        u_res = api_client.post("/api/auth/login", json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD})
        uw_id = u_res.json()["user"]["id"]
        headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}

        new_c = api_client.post(
            "/api/clients",
            headers=admin_headers,
            json={"display_name": "Upload Flow Textiles", "underwriter_id": uw_id},
        ).json()
        cid = new_c["id"]

        with peenya_pdfs["01_gst_ce_valuation.pdf"].open("rb") as fh:
            up1 = api_client.post(
                f"/api/clients/{cid}/steps/1/upload",
                headers=headers,
                files={"file": ("01_gst_ce_valuation.pdf", fh, "application/pdf")},
            )
        assert up1.status_code == 200
        assert up1.json()["status"] == "UPLOADED"
        assert up1.json()["extracted_json"]["gstin"] == "29AABCR9012K1Z8"
        assert vs.client_doc_count(cid) > 0
