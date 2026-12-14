"""Phase 4 regression tests: Shared E2E <20s SLA deadline, 504 timeout mapping,
holdout dataset disjointness/diversity, and no-silent-mock evaluation guarantees."""

from __future__ import annotations

import json
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
SCRIPTS_DIR = BACKEND_DIR / "scripts"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from app.auth.security import create_access_token, hash_password
from app.database import Base, get_db
from app.main import app
from app.models import Client, User
from app.services import llm_client
from app.services.vector_store import DualNamespaceVectorStore, parse_manual_markdown
import run_evaluation


class _TinySchema(BaseModel):
    summary: str


def _fake_settings():
    return SimpleNamespace(
        has_nvidia_api_key=True,
        NVIDIA_API_KEY="test-key",
        NVIDIA_BASE_URL="https://integrate.api.nvidia.com/v1",
        NVIDIA_MODEL="nvidia/nemotron-3.5-lightning-30b-a3b",
        nvidia_fallback_models_list=["nvidia/nemotron-3.5-super-vl-120b-a12b"],
        NVIDIA_MAX_TOKENS=2048,
        NVIDIA_ENABLE_THINKING=False,
        LLM_TIMEOUT_SECONDS=30,
        PROMPT_VERSION="v2.0",
        LANGSMITH_TRACING=False,
        LANGSMITH_API_KEY="",
        LANGSMITH_PROJECT="omni-risk",
        LANGSMITH_ENDPOINT="https://api.smith.langchain.com",
    )


def test_shared_deadline_caps_primary_and_fallback_budgets(monkeypatch):
    """Primary + fallback per-attempt timeouts must share one wall-clock deadline (<20s)."""
    import langchain_nvidia_ai_endpoints as nv_mod

    seen_timeouts: dict[str, float] = {}

    class _FakeChatNVIDIA:
        def __init__(self, *, model: str, timeout: float | None = None, **kwargs):
            self.model_name = model
            seen_timeouts[model] = float(timeout or 0.0)

        def invoke(self, _messages):
            if self.model_name == "nvidia/nemotron-3.5-lightning-30b-a3b":
                raise RuntimeError("primary transient error")
            return SimpleNamespace(content='{"summary": "fallback ok"}')

    monkeypatch.setattr(nv_mod, "ChatNVIDIA", _FakeChatNVIDIA)
    monkeypatch.setattr(llm_client, "get_settings", _fake_settings)

    deadline = time.perf_counter() + 10.0
    result = llm_client.invoke_structured_messages_with_fallback(
        _TinySchema,
        "System",
        "User",
        deadline_monotonic=deadline,
    )
    assert result.parsed.summary == "fallback ok"
    assert result.fallback_used is True
    primary_t = seen_timeouts["nvidia/nemotron-3.5-lightning-30b-a3b"]
    fallback_t = seen_timeouts["nvidia/nemotron-3.5-super-vl-120b-a12b"]
    # Primary gets 60% of 10s (~6s), fallback gets remaining (<=10s), both strictly capped below 30s default.
    assert 0.5 < primary_t <= 6.5
    assert 0.5 < fallback_t <= 10.5
    assert primary_t < 10.0


def test_shared_deadline_raises_timeout_without_invoking_llm_when_expired(monkeypatch):
    """Expired wall-clock deadline must raise TimeoutError immediately without calling LLM."""
    import langchain_nvidia_ai_endpoints as nv_mod

    called = False

    class _NeverChatNVIDIA:
        def __init__(self, **kwargs):
            nonlocal called
            called = True
            raise AssertionError("LLM must not be invoked after deadline expiry")

    monkeypatch.setattr(nv_mod, "ChatNVIDIA", _NeverChatNVIDIA)
    monkeypatch.setattr(llm_client, "get_settings", _fake_settings)

    with pytest.raises(TimeoutError, match="SLA deadline exceeded"):
        llm_client.invoke_structured_messages_with_fallback(
            _TinySchema,
            "System",
            "User",
            deadline_monotonic=time.perf_counter() - 0.1,
        )
    assert not called


def test_shared_deadline_skips_fallback_when_primary_exhausts_budget(monkeypatch):
    """If primary call exhausts the remaining deadline, fallback must NOT start."""
    import langchain_nvidia_ai_endpoints as nv_mod

    called_models: list[str] = []

    class _SlowFailChatNVIDIA:
        def __init__(self, *, model: str, **kwargs):
            self.model_name = model

        def invoke(self, _messages):
            called_models.append(self.model_name)
            time.sleep(0.15)
            raise RuntimeError("primary slow timeout")

    monkeypatch.setattr(nv_mod, "ChatNVIDIA", _SlowFailChatNVIDIA)
    monkeypatch.setattr(llm_client, "get_settings", _fake_settings)

    with pytest.raises(TimeoutError, match="SLA deadline"):
        llm_client.invoke_structured_messages_with_fallback(
            _TinySchema,
            "System",
            "User",
            deadline_monotonic=time.perf_counter() + 0.65,
        )
    assert called_models == ["nvidia/nemotron-3.5-lightning-30b-a3b"]


def test_assess_endpoint_returns_504_on_sla_timeout(tmp_path, monkeypatch):
    """POST /api/clients/{id}/assess must map TimeoutError to HTTP 504 and never claim success."""
    from app.routers import clients as clients_router

    eng = create_engine(f"sqlite:///{(tmp_path / 'sla504.db').as_posix()}", connect_args={"check_same_thread": False})
    SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=eng)

    db = SessionLocal()
    try:
        uw = User(
            email="uw.sla@omnirisk.in",
            full_name="UW SLA",
            hashed_password=hash_password("TestPass123!"),
            role="UNDERWRITER",
        )
        db.add(uw)
        db.commit()
        db.refresh(uw)

        c = Client(
            underwriter_id=uw.id,
            display_name="SLA Timeout Industries Pvt Ltd",
            file_id="123456789012345",
        )
        db.add(c)
        db.commit()
        db.refresh(c)
        cid = c.id
        token = create_access_token(uw)
    finally:
        db.close()

    def _override_get_db():
        s = SessionLocal()
        try:
            yield s
        finally:
            s.close()

    def _timeout_assess(db, client, actor=None):
        raise TimeoutError("Assessment E2E SLA deadline exceeded (18.0s budget).")

    app.dependency_overrides[get_db] = _override_get_db
    monkeypatch.setattr(clients_router, "run_client_risk_assessment", _timeout_assess)
    try:
        with TestClient(app) as http:
            resp = http.post(f"/api/clients/{cid}/assess", headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 504
        assert "SLA deadline exceeded" in resp.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_db, None)
        eng.dispose()


def test_holdout_disjointness_diversity_and_malnad_intact():
    """Dev and holdout splits must be strictly disjoint, diverse, and preserve incomplete Malnad."""
    dev_cases = json.loads((PROJECT_ROOT / "data" / "eval" / "dev_cases.json").read_text(encoding="utf-8"))
    holdout_cases = json.loads((PROJECT_ROOT / "data" / "eval" / "holdout_cases.json").read_text(encoding="utf-8"))

    overlap = run_evaluation.check_dataset_disjointness(dev_cases, holdout_cases)
    assert overlap["overlapping_case_ids"] == []
    assert overlap["overlapping_names"] == []
    assert overlap["overlapping_gstins"] == []

    assert len(holdout_cases) >= 16
    tiers = {c["expected_risk_tier"] for c in holdout_cases}
    products = {c["expected_product"] for c in holdout_cases}
    assert {"Low", "Moderate", "High", "Decline"}.issubset(tiers)
    assert {"BSUS", "BLUS", "SFSP", "IAR"}.issubset(products)

    # Verify HOLD-14 (Malnad incomplete case) explicitly skips Steps 3 & 4
    malnad_case = next((c for c in holdout_cases if c["case_id"] == "HOLD-14"), None)
    assert malnad_case is not None
    assert malnad_case["step_statuses"]["3"] == "SKIPPED"
    assert malnad_case["step_statuses"]["4"] == "SKIPPED"

    # Verify real synthetic client directory for malnad_spice_cold_storage remains incomplete
    malnad_dir = PROJECT_ROOT / "data" / "synthetic_clients" / "malnad_spice_cold_storage"
    assert malnad_dir.exists()
    pdfs = sorted(p.name.lower() for p in malnad_dir.glob("*.pdf"))
    assert "01_gst_ce_valuation.pdf" in pdfs
    assert "02_structural_oc_hazard.pdf" in pdfs
    assert not any(p.startswith("03_") or p.startswith("04_") for p in pdfs)


def test_eval_harness_live_e2e_never_substitutes_mock_on_failure(monkeypatch):
    """In live-e2e mode, a failing or timed-out LLM call must be recorded as FAILED, never mocked."""
    holdout_cases = json.loads((PROJECT_ROOT / "data" / "eval" / "holdout_cases.json").read_text(encoding="utf-8"))
    sample_cases = holdout_cases[:2]
    manual_text = (PROJECT_ROOT / "data" / "manuals" / "indian_commercial_pc_manual.md").read_text(encoding="utf-8")
    clauses = parse_manual_markdown(manual_text, source_document="indian_commercial_pc_manual.md")

    def _failing_assess(*args, **kwargs):
        raise TimeoutError("Simulated live LLM timeout")

    monkeypatch.setattr(run_evaluation, "run_client_risk_assessment", _failing_assess)

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        tmp_path = Path(tmp_dir)
        eng = create_engine(f"sqlite:///{(tmp_path / 'eval_fail.db').as_posix()}", connect_args={"check_same_thread": False})
        SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
        Base.metadata.create_all(bind=eng)

        vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma")
        vs.embed_texts = lambda texts: [run_evaluation._offline_hash_embed(t) for t in texts]
        vs.embed_queries = lambda queries: [run_evaluation._offline_hash_embed(q) for q in queries]
        vs.ingest_clauses(clauses, reset=True, policy_version="v1.0.0")

        db = SessionLocal()
        try:
            uw = User(email="eval.fail@omnirisk.in", full_name="Eval Fail", hashed_password="x", role="UNDERWRITER")
            db.add(uw)
            db.commit()
            db.refresh(uw)
        finally:
            db.close()

        result = run_evaluation._evaluate_split("holdout_fail_probe", sample_cases, "live-e2e", vs, SessionLocal, uw)
        assert result["latency_ms"]["failure_rate"] == 1.0
        assert result["latency_ms"]["timeout_rate"] == 1.0
        assert result["structured_output_validity_rate"] == 0.0
        assert result["e2e_decision"]["accuracy"] == 0.0
        assert all(c["e2e_predicted_tier"] == "FAILED" for c in result["cases"])
        eng.dispose()
