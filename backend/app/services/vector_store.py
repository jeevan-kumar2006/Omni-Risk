"""Hybrid Dual-Namespace ChromaDB + Pure-Python BM25/RRF RAG store."""

from __future__ import annotations

import logging
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

import chromadb
from langsmith import traceable

from app.config import get_settings

logger = logging.getLogger(__name__)

GLOBAL_COLLECTION_NAME = "global_indian_pc_rules"
CLIENT_COLLECTION_NAME = "client_documents"

FORBIDDEN_NON_INDIAN_PATTERNS = [
    (re.compile(r"\bUSD\b", re.IGNORECASE), "USD"),
    (re.compile(r"\bFEMA\b", re.IGNORECASE), "FEMA"),
    (re.compile(r"\bISO\s+Form\b", re.IGNORECASE), "ISO Form"),
    (re.compile(r"\bCP\s+00\s+10\b", re.IGNORECASE), "CP 00 10"),
    (re.compile(r"\bNFPA-only\b", re.IGNORECASE), "NFPA-only"),
    (re.compile(r"\bOSHA\b", re.IGNORECASE), "OSHA"),
    (re.compile(r"\bZIP\s+code\b", re.IGNORECASE), "ZIP code"),
]

CLAUSE_HEADING_RE = re.compile(r"^##\s+\[(CL-[A-Za-z0-9.-]+)\]\s+(.+?)\s*$", re.MULTILINE)
META_LINE_RE = re.compile(r"^-\s+\*\*([a-zA-Z0-9_]+)\*\*:\s*(.+?)\s*$", re.MULTILINE)
REQUIRED_CLAUSE_META = ("clause_id", "category", "irdai_product_tier", "effective_date")
PAGE_MARKER_RE = re.compile(r"\[Page\s+(\d+)\]")


def validate_no_forbidden_terms(text: str, source_document: str) -> None:
    for pattern, label in FORBIDDEN_NON_INDIAN_PATTERNS:
        if pattern.search(text):
            raise ValueError(f"Forbidden non-Indian terminology detected in '{source_document}': '{label}'.")


def _tokenize_bm25(text: str) -> list[str]:
    """Acronym- and clause-ID-preserving tokenizer (keeps CL-4.2, G-2, IS-1893, BSUS, STFI)."""
    return re.findall(r"[a-z0-9]+(?:[.-][a-z0-9]+)*", text.lower())


class _BM25Index:
    """Lightweight pure-Python Okapi BM25 scorer."""

    def __init__(self, docs: list[str], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self.doc_tokens = [_tokenize_bm25(d) for d in docs]
        self.doc_lens = [len(t) for t in self.doc_tokens]
        self.n_docs = len(docs)
        self.avgdl = (sum(self.doc_lens) / self.n_docs) if self.n_docs else 0.0
        self.tf: list[Counter[str]] = [Counter(t) for t in self.doc_tokens]
        df: Counter[str] = Counter()
        for tset in (set(t) for t in self.doc_tokens):
            for tok in tset:
                df[tok] += 1
        self.idf = {
            tok: math.log(1.0 + (self.n_docs - freq + 0.5) / (freq + 0.5))
            for tok, freq in df.items()
        }

    def score_all(self, query: str) -> list[float]:
        if not self.n_docs or self.avgdl == 0:
            return [0.0] * self.n_docs
        q_tokens = _tokenize_bm25(query)
        scores = [0.0] * self.n_docs
        for idx, doc_tf in enumerate(self.tf):
            dl = self.doc_lens[idx]
            denom_base = self.k1 * (1.0 - self.b + self.b * (dl / self.avgdl))
            s = 0.0
            for qt in q_tokens:
                freq = doc_tf.get(qt, 0)
                if freq == 0:
                    continue
                idf = self.idf.get(qt, 0.0)
                s += idf * (freq * (self.k1 + 1.0)) / (freq + denom_base)
            scores[idx] = s
        return scores


def parse_manual_markdown(md_text: str, source_document: str = "indian_commercial_pc_manual.md") -> list[dict[str, Any]]:
    """Split Indian P&C underwriting manual strictly by `## [CL-x.y]` clause boundaries."""
    matches = list(CLAUSE_HEADING_RE.finditer(md_text))
    if not matches:
        raise ValueError(f"No clause headings matching '## [CL-x.y] Title' found in '{source_document}'.")

    validate_no_forbidden_terms(md_text, source_document)

    clauses: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, match in enumerate(matches):
        clause_id = match.group(1).strip().upper()
        title = match.group(2).strip()
        start = match.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(md_text)
        section_text = md_text[start:end].strip()

        if clause_id in seen_ids:
            raise ValueError(f"Duplicate clause_id '{clause_id}' detected in '{source_document}'.")
        seen_ids.add(clause_id)

        meta_map = {m.group(1).strip(): m.group(2).strip() for m in META_LINE_RE.finditer(section_text)}
        for req_key in REQUIRED_CLAUSE_META:
            if not meta_map.get(req_key):
                raise ValueError(f"Clause '{clause_id}' is missing required metadata field '{req_key}'.")

        if meta_map["clause_id"].strip().upper() != clause_id:
            raise ValueError(
                f"Clause heading ID '{clause_id}' does not match metadata clause_id '{meta_map['clause_id']}'."
            )

        clauses.append(
            {
                "id": f"{source_document}::{clause_id}",
                "clause_id": clause_id,
                "title": title,
                "category": meta_map["category"],
                "irdai_product_tier": meta_map["irdai_product_tier"],
                "effective_date": meta_map["effective_date"],
                "source_document": source_document,
                "document": section_text,
            }
        )

    return clauses


def parse_manual_pdf(
    raw_text: str,
    source_document: str,
    default_category: str = "IRDAI Product & Valuation",
    default_tier: str = "ALL",
    effective_date: str = "2025-04-01",
) -> list[dict[str, Any]]:
    """Parse an admin-uploaded PDF manual into clause chunks with forbidden-term enforcement."""
    validate_no_forbidden_terms(raw_text, source_document)

    cl_matches = list(re.finditer(r"\[(CL-[A-Za-z0-9.-]+)\]\s*([^\n]+)", raw_text))
    clauses: list[dict[str, Any]] = []
    if cl_matches:
        seen: set[str] = set()
        for idx, m in enumerate(cl_matches):
            cid = m.group(1).strip().upper()
            if cid in seen:
                continue
            seen.add(cid)
            start = m.start()
            end = cl_matches[idx + 1].start() if idx + 1 < len(cl_matches) else len(raw_text)
            chunk = raw_text[start:end].strip()
            clauses.append(
                {
                    "id": f"{source_document}::{cid}",
                    "clause_id": cid,
                    "title": m.group(2).strip()[:120],
                    "category": default_category,
                    "irdai_product_tier": default_tier,
                    "effective_date": effective_date,
                    "source_document": source_document,
                    "document": chunk,
                }
            )
        return clauses

    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw_text) if p.strip()]
    buckets: list[str] = []
    current = ""
    for para in paragraphs:
        if len(current) + len(para) > 1000 and current:
            buckets.append(current.strip())
            current = para
        else:
            current = f"{current}\n\n{para}".strip()
    if current:
        buckets.append(current.strip())

    for idx, chunk in enumerate(buckets, start=1):
        cid = f"CL-ADM-1.{idx}"
        first_line = chunk.splitlines()[0][:100]
        clauses.append(
            {
                "id": f"{source_document}::{cid}",
                "clause_id": cid,
                "title": first_line,
                "category": default_category,
                "irdai_product_tier": default_tier,
                "effective_date": effective_date,
                "source_document": source_document,
                "document": chunk,
            }
        )
    return clauses


def chunk_client_text_with_metadata(
    raw_text: str,
    max_chars: int = 900,
    overlap_chars: int = 150,
) -> list[dict[str, Any]]:
    """Chunk client document text preserving `[Page N]` numbers and controlled overlap."""
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw_text) if p.strip()]
    chunks: list[dict[str, Any]] = []
    current_page = 1
    buf = ""
    buf_page = 1

    for p in paragraphs:
        pm = PAGE_MARKER_RE.search(p)
        if pm:
            current_page = int(pm.group(1))
            if not buf:
                buf_page = current_page

        if len(buf) + len(p) + 2 > max_chars and buf:
            chunks.append({"text": buf.strip(), "page_number": buf_page})
            tail = buf[-overlap_chars:].strip() if overlap_chars > 0 else ""
            buf = f"{tail}\n\n{p}".strip() if tail else p
            buf_page = current_page
        else:
            if not buf:
                buf_page = current_page
            buf = f"{buf}\n\n{p}".strip() if buf else p

    if buf:
        # Handle single oversized paragraph cleanly
        if len(buf) > max_chars:
            step = max(100, max_chars - overlap_chars)
            for start in range(0, len(buf), step):
                part = buf[start : start + max_chars].strip()
                if part:
                    chunks.append({"text": part, "page_number": buf_page})
                if start + max_chars >= len(buf):
                    break
        else:
            chunks.append({"text": buf.strip(), "page_number": buf_page})

    return chunks


def chunk_client_text(raw_text: str, max_chars: int = 900, overlap_chars: int = 150) -> list[str]:
    """Backward-compatible wrapper returning chunk strings."""
    return [c["text"] for c in chunk_client_text_with_metadata(raw_text, max_chars=max_chars, overlap_chars=overlap_chars)]


class DualNamespaceVectorStore:
    """Persistent ChromaDB client + BM25/RRF hybrid retriever."""

    def __init__(self, persist_dir: Path | None = None) -> None:
        settings = get_settings()
        path = persist_dir or settings.chroma_dir_path
        path.mkdir(parents=True, exist_ok=True)
        self.client = chromadb.PersistentClient(path=str(path))
        self.global_collection = self.client.get_or_create_collection(
            name=GLOBAL_COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )
        self.client_collection = self.client.get_or_create_collection(
            name=CLIENT_COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )
        self._embeddings_client = None

    def _get_embeddings(self):
        if self._embeddings_client is None:
            settings = get_settings()
            if not settings.has_gemini_api_key:
                raise RuntimeError(
                    "GEMINI_API_KEY is missing. Configure GEMINI_API_KEY in .env to compute embeddings via "
                    f"'{settings.GEMINI_EMBEDDING_MODEL}'."
                )
            from langchain_google_genai import GoogleGenerativeAIEmbeddings

            self._embeddings_client = GoogleGenerativeAIEmbeddings(
                model=settings.GEMINI_EMBEDDING_MODEL,
                google_api_key=settings.GEMINI_API_KEY,
            )
        return self._embeddings_client

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        return self._get_embeddings().embed_documents(texts)

    def embed_query(self, query: str) -> list[float]:
        return self._get_embeddings().embed_query(query)

    # ------------------------------------------------------------------
    # Global Indian P&C Underwriting Manual (`global_indian_pc_rules`)
    # ------------------------------------------------------------------
    def global_count(self) -> int:
        return self.global_collection.count()

    def client_doc_count(self, client_id: str | None = None) -> int:
        if client_id is None:
            return self.client_collection.count()
        res = self.client_collection.get(where={"client_id": str(client_id)}, include=[])
        return len(res.get("ids", []))

    def reset_global_collection(self) -> None:
        self.client.delete_collection(GLOBAL_COLLECTION_NAME)
        self.global_collection = self.client.get_or_create_collection(
            name=GLOBAL_COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )

    def ingest_clauses(self, clauses: list[dict[str, Any]], reset: bool = False) -> int:
        """Embed-before-delete atomic clause ingestion."""
        if not clauses:
            return 0

        docs = [c["document"] for c in clauses]
        # Compute embeddings FIRST so failures never destroy existing indexed rules
        embeddings = self.embed_texts(docs)

        if reset:
            self.reset_global_collection()

        new_ids = {c["id"] for c in clauses}
        stale_ids: list[str] = []
        for c in clauses:
            existing = self.global_collection.get(where={"clause_id": c["clause_id"]}, include=[])
            for eid in existing.get("ids") or []:
                if eid not in new_ids:
                    stale_ids.append(eid)

        ids = [c["id"] for c in clauses]
        metadatas = [
            {
                "clause_id": c["clause_id"],
                "title": c["title"],
                "category": c["category"],
                "irdai_product_tier": c["irdai_product_tier"],
                "effective_date": c["effective_date"],
                "source_document": c["source_document"],
            }
            for c in clauses
        ]
        self.global_collection.upsert(
            ids=ids,
            documents=docs,
            embeddings=embeddings,
            metadatas=metadatas,
        )
        if stale_ids:
            self.global_collection.delete(ids=stale_ids)
        return len(clauses)

    def upsert_single_clause(
        self,
        clause_id: str,
        title: str,
        category: str,
        irdai_product_tier: str,
        effective_date: str,
        document: str,
        source_document: str = "indian_commercial_pc_manual.md",
    ) -> dict[str, Any]:
        validate_no_forbidden_terms(f"{title}\n{document}", source_document)
        cid = clause_id.strip().upper()
        clause = {
            "id": f"{source_document}::{cid}",
            "clause_id": cid,
            "title": title.strip(),
            "category": category.strip(),
            "irdai_product_tier": irdai_product_tier.strip(),
            "effective_date": effective_date.strip(),
            "source_document": source_document,
            "document": document.strip(),
        }
        self.ingest_clauses([clause], reset=False)
        return clause

    def delete_clause(self, clause_id: str) -> int:
        cid = clause_id.strip().upper()
        existing = self.global_collection.get(where={"clause_id": cid}, include=[])
        ids = existing.get("ids") or []
        if ids:
            self.global_collection.delete(ids=ids)
        return len(ids)

    def list_guidelines(self) -> list[dict[str, Any]]:
        res = self.global_collection.get(include=["documents", "metadatas"])
        items: list[dict[str, Any]] = []
        for idx, doc_id in enumerate(res.get("ids") or []):
            meta = (res.get("metadatas") or [])[idx] or {}
            doc = (res.get("documents") or [])[idx] or ""
            items.append(
                {
                    "id": doc_id,
                    "clause_id": meta.get("clause_id", ""),
                    "title": meta.get("title", ""),
                    "category": meta.get("category", ""),
                    "irdai_product_tier": meta.get("irdai_product_tier", "ALL"),
                    "effective_date": meta.get("effective_date", ""),
                    "source_document": meta.get("source_document", ""),
                    "document": doc,
                }
            )
        items.sort(key=lambda x: x["clause_id"])
        return items

    @traceable(run_type="retriever", name="chroma_global_indian_pc_rules")
    def query_global_rules(
        self,
        queries: list[str],
        top_k: int = 3,
        max_total: int = 12,
        product_tier: str | None = None,
        as_of_date: str | None = None,
        min_dense_score: float = 0.0,
        lexical_only: bool = False,
    ) -> list[dict[str, Any]]:
        """Hybrid Dense + BM25 RRF retrieval (or pure BM25 when lexical_only=True or embeddings unavailable)."""
        if not queries:
            return []

        total = self.global_collection.count()
        all_ids: list[str] = []
        all_docs: list[str] = []
        all_metas: list[dict[str, Any]] = []
        use_lexical_only = lexical_only

        if total == 0:
            settings = get_settings()
            if settings.manual_path.exists():
                md_text = settings.manual_path.read_text(encoding="utf-8")
                parsed_clauses = parse_manual_markdown(md_text, source_document=settings.manual_path.name)
                if settings.has_gemini_api_key and not lexical_only:
                    try:
                        self.ingest_clauses(parsed_clauses, reset=False)
                        total = self.global_collection.count()
                        logger.info(
                            "Auto-ingested %d clauses into empty 'global_indian_pc_rules' on first query.",
                            total,
                        )
                    except Exception as exc:
                        logger.warning(
                            "Lazy auto-ingest into ChromaDB failed (%s); falling back to BM25 over manual.",
                            exc,
                        )
                if total == 0 and parsed_clauses:
                    logger.warning(
                        "ChromaDB 'global_indian_pc_rules' is empty; using BM25 lexical fallback over %s.",
                        settings.manual_path.name,
                    )
                    all_ids = [c["id"] for c in parsed_clauses]
                    all_docs = [c["document"] for c in parsed_clauses]
                    all_metas = [
                        {
                            "clause_id": c["clause_id"],
                            "title": c["title"],
                            "category": c["category"],
                            "irdai_product_tier": c["irdai_product_tier"],
                            "effective_date": c["effective_date"],
                            "source_document": c["source_document"],
                        }
                        for c in parsed_clauses
                    ]
                    use_lexical_only = True
            if total == 0 and not all_ids:
                return []

        if total > 0:
            all_rows = self.global_collection.get(include=["documents", "metadatas"])
            all_ids = all_rows.get("ids") or []
            all_docs = all_rows.get("documents") or []
            all_metas = all_rows.get("metadatas") or []
            if not all_ids:
                return []

        # Apply product-tier & effective-date eligibility filter
        eligible_indices: list[int] = []
        for i, meta in enumerate(all_metas):
            m = meta or {}
            tier = (m.get("irdai_product_tier") or "ALL").upper()
            eff = m.get("effective_date") or ""
            if product_tier and tier != "ALL" and product_tier.upper() not in tier:
                continue
            if as_of_date and eff and eff > as_of_date:
                continue
            eligible_indices.append(i)

        if not eligible_indices:
            return []

        elig_docs = [all_docs[i] for i in eligible_indices]
        elig_metas = [all_metas[i] or {} for i in eligible_indices]
        elig_ids = [all_ids[i] for i in eligible_indices]

        bm25 = _BM25Index(elig_docs)
        dense_res: dict[str, Any] = {"ids": [], "distances": []}
        if not use_lexical_only and total > 0:
            try:
                query_embeddings = self.embed_texts(queries)
                n_results = min(max(top_k * 2, 6), total)
                dense_res = self.global_collection.query(
                    query_embeddings=query_embeddings,
                    n_results=n_results,
                    include=["documents", "metadatas", "distances"],
                )
            except Exception as exc:
                logger.warning(
                    "Dense embedding query failed (%s); falling back to BM25 lexical retrieval.",
                    exc,
                )

        rrf_k = 10.0
        best_by_clause: dict[str, dict[str, Any]] = {}
        elig_id_to_idx = {doc_id: idx for idx, doc_id in enumerate(elig_ids)}

        for q_idx, query_text in enumerate(queries):
            # Dense ranking map
            q_ids = ((dense_res.get("ids") or [[]] * (q_idx + 1))[q_idx]) if dense_res.get("ids") else []
            q_dists = ((dense_res.get("distances") or [[]] * (q_idx + 1))[q_idx]) if dense_res.get("distances") else []
            dense_scores_by_cid: dict[str, float] = {}
            dense_ranks_by_cid: dict[str, int] = {}
            rank_counter = 1
            for did, dist in zip(q_ids, q_dists):
                e_idx = elig_id_to_idx.get(did)
                if e_idx is None:
                    continue
                cid = elig_metas[e_idx].get("clause_id", "")
                if not cid:
                    continue
                dense_score = 1.0 - float(dist)
                if cid not in dense_ranks_by_cid:
                    dense_ranks_by_cid[cid] = rank_counter
                    dense_scores_by_cid[cid] = dense_score
                    rank_counter += 1

            # BM25 lexical ranking map
            bm25_scores = bm25.score_all(query_text)
            bm25_ranked = sorted(
                ((idx, sc) for idx, sc in enumerate(bm25_scores) if sc > 0),
                key=lambda x: x[1],
                reverse=True,
            )[: max(top_k * 2, 6)]
            bm25_ranks_by_cid: dict[str, int] = {}
            bm25_scores_by_cid: dict[str, float] = {}
            for b_rank, (e_idx, b_sc) in enumerate(bm25_ranked, start=1):
                cid = elig_metas[e_idx].get("clause_id", "")
                if cid and cid not in bm25_ranks_by_cid:
                    bm25_ranks_by_cid[cid] = b_rank
                    bm25_scores_by_cid[cid] = b_sc

            # Fuse candidates via Reciprocal Rank Fusion
            for e_idx, meta in enumerate(elig_metas):
                cid = meta.get("clause_id", "")
                if not cid:
                    continue
                d_rank = dense_ranks_by_cid.get(cid)
                b_rank = bm25_ranks_by_cid.get(cid)
                if d_rank is None and b_rank is None:
                    continue

                d_score = dense_scores_by_cid.get(cid, 0.0)
                b_score = bm25_scores_by_cid.get(cid, 0.0)
                if d_score < min_dense_score and b_score <= 0.0:
                    continue

                rrf_score = (1.0 / (rrf_k + d_rank) if d_rank else 0.0) + (
                    1.0 / (rrf_k + b_rank) if b_rank else 0.0
                )

                prev = best_by_clause.get(cid)
                if prev is None:
                    best_by_clause[cid] = {
                        "id": elig_ids[e_idx],
                        "clause_id": cid,
                        "title": meta.get("title", ""),
                        "category": meta.get("category", ""),
                        "irdai_product_tier": meta.get("irdai_product_tier", "ALL"),
                        "effective_date": meta.get("effective_date", ""),
                        "source_document": meta.get("source_document", ""),
                        "excerpt": elig_docs[e_idx],
                        "score": round(rrf_score, 6),
                        "dense_score": round(d_score, 4),
                        "bm25_score": round(b_score, 4),
                    }
                else:
                    hi = max(prev["score"], rrf_score)
                    lo = min(prev["score"], rrf_score)
                    prev["score"] = round(hi + 0.15 * lo, 6)
                    prev["dense_score"] = max(prev["dense_score"], round(d_score, 4))
                    prev["bm25_score"] = max(prev["bm25_score"], round(b_score, 4))

        ranked = sorted(best_by_clause.values(), key=lambda item: item["score"], reverse=True)
        return ranked[:max_total]

    # ------------------------------------------------------------------
    # Multi-Tenant Client Documents (`client_documents`)
    # ------------------------------------------------------------------
    def delete_client_documents(self, client_id: str, step_number: int | None = None) -> int:
        where: dict[str, Any]
        if step_number is not None:
            where = {"$and": [{"client_id": str(client_id)}, {"step_number": int(step_number)}]}
        else:
            where = {"client_id": str(client_id)}
        existing = self.client_collection.get(where=where, include=[])
        ids = existing.get("ids") or []
        if ids:
            self.client_collection.delete(ids=ids)
        return len(ids)

    def upsert_client_document(
        self,
        client_id: str,
        underwriter_id: str,
        step_number: int,
        source_document: str,
        raw_text: str,
    ) -> int:
        """Embed-before-delete atomic upsert for tenant-isolated client document chunks."""
        chunk_items = chunk_client_text_with_metadata(raw_text)
        if not chunk_items:
            return 0
        texts = [c["text"] for c in chunk_items]
        # Compute embeddings FIRST so errors never drop previously indexed chunks
        embeddings = self.embed_texts(texts)

        ids = [f"{client_id}::step{step_number}::chunk{i}" for i in range(1, len(chunk_items) + 1)]
        metadatas = [
            {
                "client_id": str(client_id),
                "underwriter_id": str(underwriter_id),
                "step_number": int(step_number),
                "page_number": int(c["page_number"]),
                "source_document": source_document,
            }
            for c in chunk_items
        ]

        existing = self.client_collection.get(
            where={"$and": [{"client_id": str(client_id)}, {"step_number": int(step_number)}]},
            include=[],
        )
        new_id_set = set(ids)
        stale_ids = [eid for eid in (existing.get("ids") or []) if eid not in new_id_set]

        self.client_collection.upsert(
            ids=ids,
            documents=texts,
            embeddings=embeddings,
            metadatas=metadatas,
        )
        if stale_ids:
            self.client_collection.delete(ids=stale_ids)
        return len(chunk_items)

    @traceable(run_type="retriever", name="chroma_client_documents")
    def query_client_documents(
        self,
        client_id: str,
        queries: list[str],
        top_k: int = 2,
        max_total: int = 8,
    ) -> list[dict[str, Any]]:
        """Query `client_documents` strictly isolated by `where={'client_id': str(client_id)}` via batched embeddings."""
        client_total = self.client_doc_count(client_id=str(client_id))
        if client_total == 0 or not queries:
            return []

        n_results = min(top_k, client_total)
        try:
            query_embeddings = self.embed_texts(queries)
            res = self.client_collection.query(
                query_embeddings=query_embeddings,
                n_results=n_results,
                where={"client_id": str(client_id)},
                include=["documents", "metadatas", "distances"],
            )
        except Exception as exc:
            logger.warning(
                "Client document dense query failed (%s); falling back to BM25 lexical search.",
                exc,
            )
            rows = self.client_collection.get(
                where={"client_id": str(client_id)},
                include=["documents", "metadatas"],
            )
            c_ids = rows.get("ids") or []
            c_docs = rows.get("documents") or []
            c_metas = rows.get("metadatas") or []
            if not c_ids:
                return []
            bm25 = _BM25Index(c_docs)
            scored: dict[str, dict[str, Any]] = {}
            for q in queries:
                for idx, sc in enumerate(bm25.score_all(q)):
                    if sc <= 0:
                        continue
                    doc_id = c_ids[idx]
                    meta = c_metas[idx] or {}
                    if str(meta.get("client_id")) != str(client_id):
                        continue
                    prev = scored.get(doc_id)
                    if prev is None or sc > prev["score"]:
                        scored[doc_id] = {
                            "id": doc_id,
                            "step_number": int(meta.get("step_number", 0)),
                            "page_number": meta.get("page_number"),
                            "source_document": meta.get("source_document", ""),
                            "excerpt": c_docs[idx],
                            "score": round(float(sc), 4),
                        }
            return sorted(scored.values(), key=lambda x: x["score"], reverse=True)[:max_total]

        best_by_id: dict[str, dict[str, Any]] = {}
        for q_idx in range(len(queries)):
            ids = (res.get("ids") or [[]])[q_idx]
            docs = (res.get("documents") or [[]])[q_idx]
            metas = (res.get("metadatas") or [[]])[q_idx]
            dists = (res.get("distances") or [[]])[q_idx]

            for doc_id, doc, meta, dist in zip(ids, docs, metas, dists):
                if str((meta or {}).get("client_id")) != str(client_id):
                    continue
                score = 1.0 - float(dist)
                prev = best_by_id.get(doc_id)
                if prev is None or score > prev["score"]:
                    best_by_id[doc_id] = {
                        "id": doc_id,
                        "step_number": int((meta or {}).get("step_number", 0)),
                        "page_number": (meta or {}).get("page_number"),
                        "source_document": (meta or {}).get("source_document", ""),
                        "excerpt": doc,
                        "score": round(score, 4),
                    }

        ranked = sorted(best_by_id.values(), key=lambda item: item["score"], reverse=True)
        return ranked[:max_total]


_vector_store_instance: DualNamespaceVectorStore | None = None


def get_vector_store() -> DualNamespaceVectorStore:
    global _vector_store_instance
    if _vector_store_instance is None:
        _vector_store_instance = DualNamespaceVectorStore()
    return _vector_store_instance


def reset_vector_store_singleton() -> None:
    global _vector_store_instance
    _vector_store_instance = None
