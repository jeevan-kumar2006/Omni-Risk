"""Phase 4 tests: Hybrid BM25+Dense RRF, batched embeddings, filtering, overlap, atomicity & query builder."""

from __future__ import annotations

import hashlib
import os
import re
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.services.query_builder import build_targeted_queries
from app.services.vector_store import (
    DualNamespaceVectorStore,
    chunk_client_text_with_metadata,
    parse_manual_markdown,
    parse_manual_pdf,
)


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


def test_attribute_driven_query_builder_no_false_negatives():
    # Clean IT Park should NOT inject hazardous chemical godown or 25-yr roof limit queries
    q_it = build_targeted_queries(
        {
            1: {"reinstatement_value_inr": 45_000_000, "sum_insured_inr": 42_000_000, "occupancy_type": "IT Park Office"},
            2: {"building_age_years": 6, "roof_construction": "RCC", "floor_area_sqft": 22_000, "bis_seismic_zone": "Zone II", "stfi_flood_proximity": "Low"},
            3: {"fire_noc_status": "VALID", "nbc_group": "Group E", "sprinkler_installed": True, "cea_electrical_audit_valid": True},
            4: {"prior_claims_count_3yr": 0, "total_loss_inr": 0, "claims_history": "VERIFIED"},
        }
    )
    joined_it = " ".join(q_it["global_rules"]).lower()
    assert "hazardous chemical godown" not in joined_it
    assert "25 year limit" not in joined_it

    # Unknown sprinkler (None) must NOT emit "not installed" / "no automatic sprinkler"
    q_unk = build_targeted_queries(
        {
            1: {"reinstatement_value_inr": 90_000_000, "sum_insured_inr": 85_000_000, "occupancy_type": "Cold Storage"},
            3: {"fire_noc_status": "MISSING", "sprinkler_installed": None},
        }
    )
    fire_q = q_unk["global_rules"][2].lower()
    assert "not installed" not in fire_q
    assert "no automatic sprinkler" not in fire_q


def test_chunk_overlap_and_page_metadata():
    text = "[Page 1]\n" + ("Paragraph one data. " * 30) + "\n\n[Page 2]\n" + ("Paragraph two table row. " * 30)
    chunks = chunk_client_text_with_metadata(text, max_chars=400, overlap_chars=100)
    assert len(chunks) >= 3
    assert chunks[0]["page_number"] == 1
    assert any(c["page_number"] == 2 for c in chunks)
    # Overlap check: end of chunk 0 overlaps beginning of chunk 1
    assert chunks[0]["text"][-40:] in chunks[1]["text"]


def test_forbidden_terms_blocked_in_pdf_manual_and_single_clause(tmp_path: Path, monkeypatch):
    with pytest.raises(ValueError, match="USD"):
        parse_manual_pdf("[CL-1.1] Bad Rule\nDeductible USD 5000", "bad_manual.pdf")

    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_forbid")
    monkeypatch.setattr(vs, "embed_texts", lambda texts: [_fake_embed(t) for t in texts])
    with pytest.raises(ValueError, match="FEMA"):
        vs.upsert_single_clause(
            clause_id="CL-9.1",
            title="Foreign Flood Zone",
            category="STFI & Seismic Perils",
            irdai_product_tier="ALL",
            effective_date="2025-04-01",
            document="Must follow FEMA Zone AE rules.",
        )


def test_embed_before_delete_atomicity_and_batched_hybrid_filtering(tmp_path: Path, monkeypatch):
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "chroma_atomic")
    embed_call_sizes: list[int] = []

    def _counting_embed(texts: list[str]) -> list[list[float]]:
        embed_call_sizes.append(len(texts))
        return [_fake_embed(t) for t in texts]

    monkeypatch.setattr(vs, "embed_texts", _counting_embed)

    settings = get_settings()
    clauses = parse_manual_markdown(settings.manual_path.read_text(encoding="utf-8"), settings.manual_path.name)
    vs.ingest_clauses(clauses, reset=True)
    assert vs.global_count() == 19

    # Simulate embedding API failure during single-clause edit -> existing CL-4.2 must NOT be deleted!
    def _failing_embed(_texts):
        raise RuntimeError("Simulated embedding outage")

    monkeypatch.setattr(vs, "embed_texts", _failing_embed)
    with pytest.raises(RuntimeError, match="Simulated embedding outage"):
        vs.upsert_single_clause(
            clause_id="CL-4.2",
            title="Edited Roof Age",
            category="Building & Structural Hazard",
            irdai_product_tier="ALL",
            effective_date="2025-04-01",
            document="Updated roof age threshold 15 years.",
        )
    assert vs.global_count() == 19
    assert any(g["clause_id"] == "CL-4.2" for g in vs.list_guidelines())

    # Restore counting embed and verify batched hybrid query + product_tier & effective_date filtering
    monkeypatch.setattr(vs, "embed_texts", _counting_embed)
    embed_call_sizes.clear()
    hits = vs.query_global_rules(
        ["roof age 28 years CL-4.2", "BLUS rice mill spontaneous combustion CL-2.3"],
        top_k=3,
        max_total=8,
        product_tier="BSUS",  # CL-2.3 and CL-3.3 are BLUS-only -> must be filtered out!
        as_of_date="2025-04-01",
    )
    # Single batched embed_texts call for all 2 queries
    assert embed_call_sizes == [2]
    hit_ids = {h["clause_id"] for h in hits}
    assert "CL-4.2" in hit_ids
    assert "CL-2.3" not in hit_ids
    assert "CL-3.3" not in hit_ids
    assert all("score" in h and "dense_score" in h and "bm25_score" in h for h in hits)


def test_empty_chroma_falls_back_to_bm25_manual_retrieval(tmp_path: Path, monkeypatch):
    """Fresh clone with empty ChromaDB & unavailable Gemini embeddings must still retrieve clauses via BM25."""
    vs = DualNamespaceVectorStore(persist_dir=tmp_path / "empty_chroma")
    assert vs.global_count() == 0

    def _no_embeddings(_texts):
        raise RuntimeError("GEMINI_API_KEY is missing or embedding API unavailable")

    monkeypatch.setattr(vs, "embed_texts", _no_embeddings)

    hits = vs.query_global_rules(
        ["State Fire NOC expired CL-2.1", "non-RCC metal sheet roof age 28 years CL-4.2"],
        top_k=3,
        max_total=8,
        product_tier="BLUS",
    )
    assert len(hits) >= 2
    hit_ids = {h["clause_id"] for h in hits}
    assert "CL-4.2" in hit_ids
    assert "CL-2.1" in hit_ids
