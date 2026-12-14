"""Phase 1A regression tests: task types, filtering, backfill, hybrid client RAG, policy-aware query builder."""

from __future__ import annotations

import hashlib
import os
import re
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.services.query_builder import build_targeted_queries
from app.services.underwriting.rule_registry import PolicyConfigState, PolicyParameters
from app.services.vector_store import DualNamespaceVectorStore, parse_manual_markdown


def _hash_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


def test_document_vs_query_embedding_task_types_and_batching(tmp_path: Path):
    """Ingestion must use default document task type; search queries must pass task_type='RETRIEVAL_QUERY' batched."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_task_types")
    recorded_calls: list[tuple[list[str], str | None]] = []

    class _MockEmbeddings:
        def embed_documents(self, texts: list[str], *, task_type: str | None = None, **_kwargs):
            recorded_calls.append((list(texts), task_type))
            return [_hash_embed(t) for t in texts]

        def embed_query(self, text: str, *, task_type: str | None = None, **_kwargs):
            return _hash_embed(text)

    vs._embeddings_client = _MockEmbeddings()

    clauses = [
        {
            "id": "manual.md::CL-1.1",
            "clause_id": "CL-1.1",
            "title": "IRDAI Product Eligibility",
            "category": "IRDAI",
            "irdai_product_tier": "ALL",
            "effective_date": "2025-04-01",
            "source_document": "manual.md",
            "document": "BSUS BLUS SFSP IAR reinstatement value sum insured thresholds.",
        }
    ]
    vs.ingest_clauses(clauses, reset=True)
    assert len(recorded_calls) == 1
    assert recorded_calls[0][1] is None  # embed_documents defaults to RETRIEVAL_DOCUMENT

    vs.upsert_client_document(
        client_id="client-task-1",
        underwriter_id="uw-1",
        step_number=1,
        source_document="val.pdf",
        raw_text="[Page 1]\nSum Insured Rs 4 Crore GSTIN 29AABCT1234E1Z5.",
    )
    assert recorded_calls[1][1] is None  # document ingestion uses RETRIEVAL_DOCUMENT default

    vs.query_global_rules(["IRDAI sum insured threshold", "roof age limit"], top_k=2)
    assert len(recorded_calls[2][0]) == 2  # batched in a single call
    assert recorded_calls[2][1] == "RETRIEVAL_QUERY"

    vs.query_client_documents("client-task-1", ["GSTIN", "Sum Insured"], top_k=2)
    assert len(recorded_calls[3][0]) == 2
    assert recorded_calls[3][1] == "RETRIEVAL_QUERY"


def test_effective_date_status_and_product_eligibility_filtering(tmp_path: Path):
    """Exclude future-dated, missing-date, malformed-date, inactive-status, and mismatched-product clauses."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_elig")
    vs.embed_texts = lambda texts: [_hash_embed(t) for t in texts]  # type: ignore[method-assign]
    vs.embed_queries = lambda queries: [_hash_embed(q) for q in queries]  # type: ignore[method-assign]

    clauses = [
        {
            "id": "m::CL-1.1",
            "clause_id": "CL-1.1",
            "title": "Active All Tier",
            "category": "Cat",
            "irdai_product_tier": "ALL",
            "effective_date": "2025-04-01",
            "source_document": "m.md",
            "document": "Active all-tier fire hydrant rule.",
        },
        {
            "id": "m::CL-1.2",
            "clause_id": "CL-1.2",
            "title": "Compound BLUS/SFSP",
            "category": "Cat",
            "irdai_product_tier": "BLUS/SFSP",
            "effective_date": "2025-04-01",
            "source_document": "m.md",
            "document": "Fire hydrant underinsurance rule for BLUS and SFSP.",
        },
        {
            "id": "m::CL-2.1",
            "clause_id": "CL-2.1",
            "title": "Future Clause",
            "category": "Cat",
            "irdai_product_tier": "ALL",
            "effective_date": "2099-01-01",
            "source_document": "m.md",
            "document": "Fire hydrant rule effective in 2099.",
        },
        {
            "id": "m::CL-2.2",
            "clause_id": "CL-2.2",
            "title": "Malformed Date",
            "category": "Cat",
            "irdai_product_tier": "ALL",
            "effective_date": "not-a-date",
            "source_document": "m.md",
            "document": "Fire hydrant rule malformed date.",
        },
        {
            "id": "m::CL-2.3",
            "clause_id": "CL-2.3",
            "title": "Missing Date",
            "category": "Cat",
            "irdai_product_tier": "ALL",
            "effective_date": "",
            "source_document": "m.md",
            "document": "Fire hydrant rule missing effective date.",
        },
        {
            "id": "m::CL-3.1",
            "clause_id": "CL-3.1",
            "title": "BSUS Only",
            "category": "Cat",
            "irdai_product_tier": "BSUS",
            "effective_date": "2025-04-01",
            "source_document": "m.md",
            "document": "BSUS only fire hydrant rule.",
        },
    ]
    vs.ingest_clauses(clauses, reset=True)
    # Also inject a draft/inactive clause directly into metadata to verify status gating
    vs.global_collection.upsert(
        ids=["m::CL-9.9"],
        documents=["Fire hydrant inactive draft rule."],
        embeddings=[_hash_embed("Fire hydrant inactive draft rule.")],
        metadatas=[
            {
                "clause_id": "CL-9.9",
                "title": "Inactive Draft",
                "category": "Cat",
                "irdai_product_tier": "ALL",
                "effective_date": "2025-04-01",
                "source_document": "m.md",
                "status": "DRAFT",
            }
        ],
    )

    hits = vs.query_global_rules(
        ["fire hydrant rule"],
        top_k=5,
        max_total=10,
        product_tier="BLUS",
        as_of_date="2026-12-14",
    )
    hit_ids = {h["clause_id"] for h in hits}
    assert hit_ids == {"CL-1.1", "CL-1.2"}


def test_candidate_backfill_when_top_dense_hits_ineligible(tmp_path: Path):
    """When many ineligible clauses sit in Chroma, bounded backfill still surfaces eligible dense hits."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_backfill")

    # Identical dense vectors for ineligible BSUS clauses and 1 eligible IAR clause -> dense top_k would saturate
    clauses = []
    for i in range(1, 22):
        clauses.append(
            {
                "id": f"m::CL-{i}.1",
                "clause_id": f"CL-{i}.1",
                "title": f"BSUS Clause {i}",
                "category": "Cat",
                "irdai_product_tier": "BSUS",
                "effective_date": "2025-04-01",
                "source_document": "m.md",
                "document": "unrelated text",
            }
        )
    clauses.append(
        {
            "id": "m::CL-99.1",
            "clause_id": "CL-99.1",
            "title": "IAR Specific Target",
            "category": "Cat",
            "irdai_product_tier": "IAR",
            "effective_date": "2025-04-01",
            "source_document": "m.md",
            "document": "zeta unique iar token",
        }
    )

    vs.embed_texts = lambda texts: [[1.0, 0.0, 0.0, 0.0] for _ in texts]  # type: ignore[method-assign]
    vs.embed_queries = lambda queries: [[1.0, 0.0, 0.0, 0.0] for _ in queries]  # type: ignore[method-assign]
    vs.ingest_clauses(clauses, reset=True)

    # Query has NO lexical overlap with CL-99.1 ("completely different query") so it relies solely on dense backfill
    hits = vs.query_global_rules(
        ["completely different query"],
        top_k=1,
        max_total=3,
        product_tier="IAR",
        as_of_date="2026-12-14",
    )
    assert [h["clause_id"] for h in hits] == ["CL-99.1"]


def test_client_documents_genuine_hybrid_bm25_plus_dense_and_tenant_isolation(tmp_path: Path):
    """Client retrieval combines Dense + BM25 RRF (exact NOC match ranks #1 under uniform dense vectors) & isolates tenants."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_client_hybrid")
    # Uniform dense embeddings make dense cosine identical across chunks -> BM25 MUST rank exact NOC match #1
    vs.embed_texts = lambda texts: [[1.0, 0.0, 0.0, 0.0] for _ in texts]  # type: ignore[method-assign]
    vs.embed_queries = lambda queries: [[1.0, 0.0, 0.0, 0.0] for _ in queries]  # type: ignore[method-assign]

    vs.upsert_client_document(
        client_id="tenant-A",
        underwriter_id="uw-1",
        step_number=1,
        source_document="01_val.pdf",
        raw_text="[Page 1]\nGeneral corporate building description without fire license details.",
    )
    vs.upsert_client_document(
        client_id="tenant-A",
        underwriter_id="uw-1",
        step_number=3,
        source_document="03_noc.pdf",
        raw_text="[Page 1]\nState Fire NOC KSFES-NOC-2026-8841 expired on 2025-11-30; sprinklers absent.",
    )
    vs.upsert_client_document(
        client_id="tenant-B",
        underwriter_id="uw-2",
        step_number=3,
        source_document="tenant_b_secret.pdf",
        raw_text="[Page 1]\nKSFES-NOC-2026-8841 secret tenant B document.",
    )

    hits_a = vs.query_client_documents(
        client_id="tenant-A",
        queries=["KSFES-NOC-2026-8841 expired", "sprinklers absent"],
        top_k=2,
        max_total=5,
    )
    assert len(hits_a) >= 1
    assert hits_a[0]["source_document"] == "03_noc.pdf"
    assert hits_a[0]["bm25_score"] > 0
    assert all(h["source_document"] != "tenant_b_secret.pdf" for h in hits_a)


def test_query_order_invariance_and_malformed_empty_handling(tmp_path: Path):
    """Permuting query list yields identical RRF ranking/scores; empty & malformed inputs are safe."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_order")
    vs.embed_texts = lambda texts: [_hash_embed(t) for t in texts]  # type: ignore[method-assign]
    vs.embed_queries = lambda queries: [_hash_embed(q) for q in queries]  # type: ignore[method-assign]

    manual = Path(BACKEND_DIR).parent / "data" / "manuals" / "indian_commercial_pc_manual.md"
    clauses = parse_manual_markdown(manual.read_text(encoding="utf-8"), manual.name)
    vs.ingest_clauses(clauses, reset=True)

    q_fwd = [
        "roof age limit Asbestos 28 years CL-4.2",
        "State Fire NOC expired sprinkler CL-3.1",
        "prior claims 2 claims loss ratio CL-6.1",
    ]
    q_rev = list(reversed(q_fwd))

    res_fwd = vs.query_global_rules(q_fwd, top_k=3, max_total=10, product_tier="BLUS", as_of_date="2026-12-14")
    res_rev = vs.query_global_rules(q_rev, top_k=3, max_total=10, product_tier="BLUS", as_of_date="2026-12-14")
    assert [(r["clause_id"], r["score"]) for r in res_fwd] == [(r["clause_id"], r["score"]) for r in res_rev]

    # Empty & malformed cases
    assert vs.query_global_rules([], top_k=3) == []
    assert vs.query_global_rules(["fire"], as_of_date="invalid-date") == []
    assert vs.query_client_documents("nonexistent-client", ["fire"]) == []


def test_query_builder_uses_policy_registry_thresholds():
    """Tightening PolicyParameters dynamically adapts build_targeted_queries without hardcoded thresholds."""
    payloads = {
        1: {"reinstatement_value_inr": 100_000_000, "sum_insured_inr": 88_000_000, "occupancy_type": "Garment Unit"},
        2: {"building_age_years": 13, "roof_construction": "Asbestos", "floor_area_sqft": 6000},
        3: {"fire_noc_status": "VALID", "sprinkler_installed": False},
        4: {},
    }

    default_cfg = PolicyConfigState()
    q_default = build_targeted_queries(payloads, config=default_cfg)["global_rules"]
    assert "Roof Age Limit" not in q_default[1]  # 13 < default 15

    tight_cfg = PolicyConfigState(
        parameters=PolicyParameters(
            non_rcc_loading_min_age_years=10,
            non_rcc_max_age_years=12,
            non_rcc_decline_age_years=20,
            sprinkler_area_threshold_sqft=5000.0,
            unverified_claims_min_deductible_inr=25000,
        )
    )
    q_tight = build_targeted_queries(payloads, config=tight_cfg)["global_rules"]
    assert "Roof Age Limit" in q_tight[1]
    assert "12 years 20 years" in q_tight[1]
    assert "5000 sq ft" in q_tight[2]
    assert any("25000 deductible" in q for q in q_tight)
