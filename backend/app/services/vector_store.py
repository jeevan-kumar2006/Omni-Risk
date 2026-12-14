"""Hybrid Dual-Namespace ChromaDB + Pure-Python BM25/RRF RAG store."""

from __future__ import annotations

import logging
import math
import re
from collections import Counter
from datetime import date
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

    def _raw_embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Embed documents/passages for indexing (`RETRIEVAL_DOCUMENT`)."""
        if not texts:
            return []
        return self._get_embeddings().embed_documents(texts)

    embed_texts = _raw_embed_texts

    def embed_queries(self, queries: list[str]) -> list[list[float]]:
        """Embed search queries using `RETRIEVAL_QUERY` task type (preserving batching & test mocks)."""
        if not queries:
            return []
        bound_fn = getattr(self.embed_texts, "__func__", self.embed_texts)
        if bound_fn is not _BASE_EMBED_TEXTS and "embed_queries" not in self.__dict__:
            return self.embed_texts(queries)
        return self._get_embeddings().embed_documents(queries, task_type="RETRIEVAL_QUERY")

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

    def ingest_clauses(
        self,
        clauses: list[dict[str, Any]],
        reset: bool = False,
        policy_version: str | None = None,
    ) -> int:
        """Embed-before-delete atomic clause ingestion (optionally version-scoped by policy_version)."""
        if not clauses:
            return 0

        docs = [c["document"] for c in clauses]
        # Compute embeddings FIRST so failures never destroy existing indexed rules
        embeddings = self.embed_texts(docs)

        if reset:
            self.reset_global_collection()

        ids = [
            f"{policy_version}::{c['source_document']}::{c['clause_id']}"
            if policy_version
            else c["id"]
            for c in clauses
        ]
        new_ids = set(ids)
        stale_ids: list[str] = []
        if policy_version:
            existing_pv = self.global_collection.get(where={"policy_version": policy_version}, include=[])
            for eid in existing_pv.get("ids") or []:
                if eid not in new_ids:
                    stale_ids.append(eid)
        else:
            for c in clauses:
                existing = self.global_collection.get(where={"clause_id": c["clause_id"]}, include=[])
                for eid in existing.get("ids") or []:
                    if eid not in new_ids:
                        stale_ids.append(eid)

        metadatas = []
        for c in clauses:
            meta_dict: dict[str, Any] = {
                "clause_id": c["clause_id"],
                "title": c["title"],
                "category": c["category"],
                "irdai_product_tier": c["irdai_product_tier"],
                "effective_date": c["effective_date"],
                "source_document": c["source_document"],
            }
            if policy_version:
                meta_dict["policy_version"] = policy_version
            metadatas.append(meta_dict)

        self.global_collection.upsert(
            ids=ids,
            documents=docs,
            embeddings=embeddings,
            metadatas=metadatas,
        )
        if stale_ids:
            self.global_collection.delete(ids=stale_ids)
        return len(clauses)

    def delete_policy_version_vectors(self, policy_version: str) -> int:
        """Remove all global guideline vectors belonging to a specific policy_version."""
        existing = self.global_collection.get(where={"policy_version": policy_version}, include=[])
        ids = existing.get("ids") or []
        if ids:
            self.global_collection.delete(ids=ids)
        return len(ids)

    def policy_version_clause_ids(self, policy_version: str) -> set[str]:
        """Return set of clause_ids currently indexed in ChromaDB for a specific policy_version."""
        res = self.global_collection.get(where={"policy_version": policy_version}, include=["metadatas"])
        return {
            str((m or {}).get("clause_id", "")).upper()
            for m in (res.get("metadatas") or [])
            if (m or {}).get("clause_id")
        }

    def list_indexed_policy_versions(self) -> set[str]:
        """Return all distinct policy_version tags present in global_indian_pc_rules."""
        res = self.global_collection.get(include=["metadatas"])
        return {
            str((m or {}).get("policy_version"))
            for m in (res.get("metadatas") or [])
            if (m or {}).get("policy_version")
        }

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

    def list_guidelines(self, policy_version: str | None = None) -> list[dict[str, Any]]:
        if policy_version:
            res = self.global_collection.get(
                where={"policy_version": policy_version},
                include=["documents", "metadatas"],
            )
            if not (res.get("ids") or []):
                # Fallback to untagged legacy vectors only if this version has no tagged rows yet
                all_res = self.global_collection.get(include=["documents", "metadatas"])
                ids_f, docs_f, metas_f = [], [], []
                for idx, doc_id in enumerate(all_res.get("ids") or []):
                    m = (all_res.get("metadatas") or [])[idx] or {}
                    if not m.get("policy_version"):
                        ids_f.append(doc_id)
                        docs_f.append((all_res.get("documents") or [])[idx] or "")
                        metas_f.append(m)
                res = {"ids": ids_f, "documents": docs_f, "metadatas": metas_f}
        else:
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

    @staticmethod
    def _is_clause_eligible(
        meta: dict[str, Any],
        product_tier: str | None = None,
        as_of_date: str | None = None,
    ) -> bool:
        """Evaluate product tier, explicit policy status, and ISO effective_date eligibility."""
        raw_status = meta.get("status")
        if raw_status is not None and str(raw_status).strip().upper() not in {"ACTIVE", "PUBLISHED"}:
            return False

        if product_tier:
            tier_raw = str(meta.get("irdai_product_tier") or "ALL").strip().upper()
            tier_tokens = [tok for tok in re.split(r"[/,|\s]+", tier_raw) if tok]
            if "ALL" not in tier_tokens and product_tier.strip().upper() not in tier_tokens:
                return False

        if as_of_date:
            try:
                as_of_parsed = date.fromisoformat(str(as_of_date).strip())
            except ValueError:
                logger.warning("Invalid as_of_date '%s' supplied to query_global_rules; excluding clause.", as_of_date)
                return False

            eff_raw = meta.get("effective_date")
            if not eff_raw:
                logger.warning("Clause '%s' missing effective_date; excluding under as_of_date=%s.", meta.get("clause_id"), as_of_date)
                return False
            try:
                eff_parsed = date.fromisoformat(str(eff_raw).strip())
            except ValueError:
                logger.warning(
                    "Clause '%s' has malformed effective_date '%s'; excluding.",
                    meta.get("clause_id"),
                    eff_raw,
                )
                return False
            if eff_parsed > as_of_parsed:
                return False

            exp_raw = meta.get("expiry_date")
            if exp_raw:
                try:
                    exp_parsed = date.fromisoformat(str(exp_raw).strip())
                    if exp_parsed < as_of_parsed:
                        return False
                except ValueError:
                    logger.warning("Clause '%s' has malformed expiry_date '%s'; excluding.", meta.get("clause_id"), exp_raw)
                    return False

        return True

    @traceable(run_type="retriever", name="chroma_global_indian_pc_rules")
    def query_global_rules(
        self,
        queries: list[str],
        top_k: int = 3,
        max_total: int = 12,
        product_tier: str | None = None,
        as_of_date: str | None = None,
        policy_version: str | None = None,
        min_dense_score: float = 0.0,
        lexical_only: bool = False,
        rrf_k: float = 10.0,
        dense_weight: float = 1.0,
        bm25_weight: float = 1.0,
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

        # Enforce policy_version isolation so staged/failed/superseded vectors are NEVER retrieved
        has_exact_pv = bool(
            policy_version and any((m or {}).get("policy_version") == policy_version for m in all_metas)
        )

        # Apply policy_version, product-tier, status & explicit effective-date eligibility filter
        eligible_indices: list[int] = []
        for i, meta in enumerate(all_metas):
            m = meta or {}
            row_pv = m.get("policy_version")
            if policy_version:
                if has_exact_pv:
                    if row_pv != policy_version:
                        continue
                else:
                    # Legacy untagged fallback: exclude any vector explicitly tagged for another version
                    if row_pv is not None:
                        continue
            if self._is_clause_eligible(m, product_tier=product_tier, as_of_date=as_of_date):
                eligible_indices.append(i)

        if not eligible_indices:
            return []

        elig_docs = [all_docs[i] for i in eligible_indices]
        elig_metas = [all_metas[i] or {} for i in eligible_indices]
        elig_ids = [all_ids[i] for i in eligible_indices]
        elig_id_to_idx = {doc_id: idx for idx, doc_id in enumerate(elig_ids)}

        bm25 = _BM25Index(elig_docs)
        dense_res: dict[str, Any] = {"ids": [], "distances": []}
        if not use_lexical_only and total > 0:
            try:
                query_embeddings = self.embed_queries(queries)
                n_results = min(max(top_k * 4, 16), total)
                dense_res = self.global_collection.query(
                    query_embeddings=query_embeddings,
                    n_results=n_results,
                    include=["documents", "metadatas", "distances"],
                )
                # Bounded candidate backfill if post-filtering left too few eligible dense hits
                eligible_dense_ids = {
                    did
                    for row_ids in (dense_res.get("ids") or [])
                    for did in row_ids
                    if did in elig_id_to_idx
                }
                if len(eligible_dense_ids) < top_k and n_results < total:
                    expanded_n = min(max(top_k * 8, 50), total)
                    dense_res = self.global_collection.query(
                        query_embeddings=query_embeddings,
                        n_results=expanded_n,
                        include=["documents", "metadatas", "distances"],
                    )
            except Exception as exc:
                logger.warning(
                    "Dense embedding query failed (%s); falling back to BM25 lexical retrieval.",
                    exc,
                )

        # Stage 1: Candidate generation per query (dense + BM25)
        clause_query_rrf: dict[str, list[float]] = {}
        clause_best_dense: dict[str, float] = {}
        clause_best_bm25: dict[str, float] = {}
        clause_meta_idx: dict[str, int] = {}

        for q_idx, query_text in enumerate(queries):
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
                    clause_meta_idx.setdefault(cid, e_idx)
                    rank_counter += 1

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
                    clause_meta_idx.setdefault(cid, e_idx)

            # Stage 2: Fuse candidates via RRF and separate dense-only relevance filtering from BM25 scale
            for cid in set(dense_ranks_by_cid) | set(bm25_ranks_by_cid):
                d_rank = dense_ranks_by_cid.get(cid)
                b_rank = bm25_ranks_by_cid.get(cid)
                d_score = dense_scores_by_cid.get(cid, 0.0)
                b_score = bm25_scores_by_cid.get(cid, 0.0)

                if d_rank is not None and b_rank is None and min_dense_score > 0.0 and d_score < min_dense_score:
                    continue

                rrf_score = (dense_weight / (rrf_k + d_rank) if d_rank else 0.0) + (
                    bm25_weight / (rrf_k + b_rank) if b_rank else 0.0
                )
                clause_query_rrf.setdefault(cid, []).append(rrf_score)
                clause_best_dense[cid] = max(clause_best_dense.get(cid, -1.0), d_score)
                clause_best_bm25[cid] = max(clause_best_bm25.get(cid, 0.0), b_score)

        # Commutative multi-query aggregation (sorted top-2 query RRF contributions -> query-order invariant)
        results: list[dict[str, Any]] = []
        for cid, q_scores in clause_query_rrf.items():
            e_idx = clause_meta_idx[cid]
            meta = elig_metas[e_idx]
            sorted_q = sorted(q_scores, reverse=True)
            fused_score = sorted_q[0] + (0.15 * sorted_q[1] if len(sorted_q) > 1 else 0.0)
            results.append(
                {
                    "id": elig_ids[e_idx],
                    "clause_id": cid,
                    "title": meta.get("title", ""),
                    "category": meta.get("category", ""),
                    "irdai_product_tier": meta.get("irdai_product_tier", "ALL"),
                    "effective_date": meta.get("effective_date", ""),
                    "source_document": meta.get("source_document", ""),
                    "excerpt": elig_docs[e_idx],
                    "score": round(fused_score, 6),
                    "dense_score": round(max(0.0, clause_best_dense.get(cid, 0.0)), 4),
                    "bm25_score": round(clause_best_bm25.get(cid, 0.0), 4),
                }
            )

        ranked = sorted(results, key=lambda item: (-item["score"], item["clause_id"]))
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
        rrf_k: float = 10.0,
        lexical_only: bool = False,
    ) -> list[dict[str, Any]]:
        """Hybrid Dense + BM25 RRF query over `client_documents` strictly isolated by `client_id`."""
        if not queries:
            return []

        rows = self.client_collection.get(
            where={"client_id": str(client_id)},
            include=["documents", "metadatas"],
        )
        raw_ids = rows.get("ids") or []
        raw_docs = rows.get("documents") or []
        raw_metas = rows.get("metadatas") or []

        c_ids: list[str] = []
        c_docs: list[str] = []
        c_metas: list[dict[str, Any]] = []
        for did, doc, meta in zip(raw_ids, raw_docs, raw_metas):
            m = meta or {}
            if str(m.get("client_id")) != str(client_id):
                continue
            c_ids.append(did)
            c_docs.append(doc or "")
            c_metas.append(m)

        if not c_ids:
            return []

        c_id_to_idx = {did: idx for idx, did in enumerate(c_ids)}
        bm25 = _BM25Index(c_docs)
        dense_res: dict[str, Any] = {"ids": [], "distances": []}

        if not lexical_only:
            n_results = min(max(top_k * 2, 6), len(c_ids))
            try:
                query_embeddings = self.embed_queries(queries)
                dense_res = self.client_collection.query(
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

        doc_query_rrf: dict[str, list[float]] = {}
        doc_best_dense: dict[str, float] = {}
        doc_best_bm25: dict[str, float] = {}

        for q_idx, query_text in enumerate(queries):
            q_ids = ((dense_res.get("ids") or [[]] * (q_idx + 1))[q_idx]) if dense_res.get("ids") else []
            q_dists = ((dense_res.get("distances") or [[]] * (q_idx + 1))[q_idx]) if dense_res.get("distances") else []
            dense_ranks: dict[str, int] = {}
            dense_scores: dict[str, float] = {}
            rank_counter = 1
            for did, dist in zip(q_ids, q_dists):
                idx = c_id_to_idx.get(did)
                if idx is None:
                    continue
                if str(c_metas[idx].get("client_id")) != str(client_id):
                    continue
                if did not in dense_ranks:
                    dense_ranks[did] = rank_counter
                    dense_scores[did] = 1.0 - float(dist)
                    rank_counter += 1

            bm25_scores = bm25.score_all(query_text)
            bm25_ranked = sorted(
                ((idx, sc) for idx, sc in enumerate(bm25_scores) if sc > 0),
                key=lambda x: x[1],
                reverse=True,
            )[: max(top_k * 2, 6)]
            bm25_ranks: dict[str, int] = {}
            bm25_score_map: dict[str, float] = {}
            for b_rank, (idx, sc) in enumerate(bm25_ranked, start=1):
                did = c_ids[idx]
                bm25_ranks[did] = b_rank
                bm25_score_map[did] = sc

            for did in set(dense_ranks) | set(bm25_ranks):
                d_rank = dense_ranks.get(did)
                b_rank = bm25_ranks.get(did)
                rrf_score = (1.0 / (rrf_k + d_rank) if d_rank else 0.0) + (
                    1.0 / (rrf_k + b_rank) if b_rank else 0.0
                )
                doc_query_rrf.setdefault(did, []).append(rrf_score)
                if did in dense_scores:
                    doc_best_dense[did] = max(doc_best_dense.get(did, -1.0), dense_scores[did])
                if did in bm25_score_map:
                    doc_best_bm25[did] = max(doc_best_bm25.get(did, 0.0), bm25_score_map[did])

        if not doc_query_rrf:
            # If zero dense hits and zero BM25 positive scores, return empty rather than random chunks
            return []

        results: list[dict[str, Any]] = []
        for did, q_scores in doc_query_rrf.items():
            idx = c_id_to_idx[did]
            meta = c_metas[idx]
            sorted_q = sorted(q_scores, reverse=True)
            fused_score = sorted_q[0] + (0.15 * sorted_q[1] if len(sorted_q) > 1 else 0.0)
            results.append(
                {
                    "id": did,
                    "step_number": int(meta.get("step_number", 0)),
                    "page_number": meta.get("page_number"),
                    "source_document": meta.get("source_document", ""),
                    "excerpt": c_docs[idx],
                    "score": round(fused_score, 6),
                    "dense_score": round(max(0.0, doc_best_dense.get(did, 0.0)), 4),
                    "bm25_score": round(doc_best_bm25.get(did, 0.0), 4),
                }
            )

        ranked = sorted(results, key=lambda item: (-item["score"], item["id"]))
        return ranked[:max_total]


_BASE_EMBED_TEXTS = DualNamespaceVectorStore._raw_embed_texts
_vector_store_instance: DualNamespaceVectorStore | None = None


def get_vector_store() -> DualNamespaceVectorStore:
    global _vector_store_instance
    if _vector_store_instance is None:
        _vector_store_instance = DualNamespaceVectorStore()
    return _vector_store_instance


def reset_vector_store_singleton() -> None:
    global _vector_store_instance
    _vector_store_instance = None
