"""Dual-Namespace ChromaDB manager (`global_indian_pc_rules` & `client_documents`)."""

from __future__ import annotations

import logging
import re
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


def parse_manual_markdown(md_text: str, source_document: str = "indian_commercial_pc_manual.md") -> list[dict[str, Any]]:
    """Split Indian P&C underwriting manual strictly by `## [CL-x.y]` clause boundaries."""
    matches = list(CLAUSE_HEADING_RE.finditer(md_text))
    if not matches:
        raise ValueError(f"No clause headings matching '## [CL-x.y] Title' found in '{source_document}'.")

    # Check forbidden foreign terms across the entire manual
    for pattern, label in FORBIDDEN_NON_INDIAN_PATTERNS:
        if pattern.search(md_text):
            raise ValueError(f"Forbidden non-Indian terminology detected in '{source_document}': '{label}'.")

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


def parse_manual_pdf(raw_text: str, source_document: str, default_category: str = "IRDAI Product & Valuation", default_tier: str = "ALL", effective_date: str = "2025-04-01") -> list[dict[str, Any]]:
    """Parse an admin-uploaded PDF manual into clause chunks."""
    # Check if explicit [CL-x.y] markers are embedded in PDF text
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

    # Otherwise chunk semantically by paragraphs (~1000 chars) with CL-ADM-x.y IDs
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


def chunk_client_text(raw_text: str, max_chars: int = 900) -> list[str]:
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw_text) if p.strip()]
    chunks: list[str] = []
    buf = ""
    for p in paragraphs:
        if len(buf) + len(p) > max_chars and buf:
            chunks.append(buf.strip())
            buf = p
        else:
            buf = f"{buf}\n\n{p}".strip()
    if buf:
        chunks.append(buf.strip())
    return chunks or ([raw_text[:max_chars]] if raw_text else [])


class DualNamespaceVectorStore:
    """Persistent ChromaDB client managing `global_indian_pc_rules` & `client_documents`."""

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
        if not clauses:
            return 0
        if reset:
            self.reset_global_collection()

        # Remove any existing chunk with matching clause_id so edits never leave duplicates
        for c in clauses:
            existing = self.global_collection.get(where={"clause_id": c["clause_id"]}, include=[])
            if existing.get("ids"):
                self.global_collection.delete(ids=existing["ids"])

        docs = [c["document"] for c in clauses]
        embeddings = self.embed_texts(docs)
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
    def query_global_rules(self, queries: list[str], top_k: int = 3, max_total: int = 12) -> list[dict[str, Any]]:
        if self.global_collection.count() == 0 or not queries:
            return []

        n_results = min(top_k, self.global_collection.count())
        best_by_clause: dict[str, dict[str, Any]] = {}

        for query in queries:
            q_emb = self.embed_query(query)
            res = self.global_collection.query(
                query_embeddings=[q_emb],
                n_results=n_results,
                include=["documents", "metadatas", "distances"],
            )
            docs = (res.get("documents") or [[]])[0]
            metas = (res.get("metadatas") or [[]])[0]
            dists = (res.get("distances") or [[]])[0]

            for doc, meta, dist in zip(docs, metas, dists):
                cid = (meta or {}).get("clause_id", "")
                if not cid:
                    continue
                score = 1.0 - float(dist)
                prev = best_by_clause.get(cid)
                if prev is None or score > prev["score"]:
                    best_by_clause[cid] = {
                        "clause_id": cid,
                        "title": (meta or {}).get("title", ""),
                        "category": (meta or {}).get("category", ""),
                        "irdai_product_tier": (meta or {}).get("irdai_product_tier", "ALL"),
                        "effective_date": (meta or {}).get("effective_date", ""),
                        "source_document": (meta or {}).get("source_document", ""),
                        "excerpt": doc,
                        "score": score,
                    }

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
        # Remove prior chunks for the same (client_id, step_number) before re-indexing
        self.delete_client_documents(client_id=client_id, step_number=step_number)
        chunks = chunk_client_text(raw_text)
        if not chunks:
            return 0
        embeddings = self.embed_texts(chunks)
        ids = [f"{client_id}::step{step_number}::chunk{i}" for i in range(1, len(chunks) + 1)]
        metadatas = [
            {
                "client_id": str(client_id),
                "underwriter_id": str(underwriter_id),
                "step_number": int(step_number),
                "source_document": source_document,
            }
            for _ in chunks
        ]
        self.client_collection.upsert(
            ids=ids,
            documents=chunks,
            embeddings=embeddings,
            metadatas=metadatas,
        )
        return len(chunks)

    @traceable(run_type="retriever", name="chroma_client_documents")
    def query_client_documents(
        self,
        client_id: str,
        queries: list[str],
        top_k: int = 2,
        max_total: int = 8,
    ) -> list[dict[str, Any]]:
        """Query `client_documents` strictly isolated by `where={'client_id': str(client_id)}`."""
        client_total = self.client_doc_count(client_id=str(client_id))
        if client_total == 0 or not queries:
            return []

        n_results = min(top_k, client_total)
        best_by_id: dict[str, dict[str, Any]] = {}

        for query in queries:
            q_emb = self.embed_query(query)
            res = self.client_collection.query(
                query_embeddings=[q_emb],
                n_results=n_results,
                where={"client_id": str(client_id)},
                include=["documents", "metadatas", "distances"],
            )
            ids = (res.get("ids") or [[]])[0]
            docs = (res.get("documents") or [[]])[0]
            metas = (res.get("metadatas") or [[]])[0]
            dists = (res.get("distances") or [[]])[0]

            for doc_id, doc, meta, dist in zip(ids, docs, metas, dists):
                # Belt-and-suspenders tenant assertion
                if str((meta or {}).get("client_id")) != str(client_id):
                    continue
                score = 1.0 - float(dist)
                prev = best_by_id.get(doc_id)
                if prev is None or score > prev["score"]:
                    best_by_id[doc_id] = {
                        "id": doc_id,
                        "step_number": int((meta or {}).get("step_number", 0)),
                        "source_document": (meta or {}).get("source_document", ""),
                        "excerpt": doc,
                        "score": score,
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
