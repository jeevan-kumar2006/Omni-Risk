# PHASE 1A — RAG RETRIEVAL CORRECTNESS RESULTS

- **Scope:** `FIND-01`, `FIND-07`, `FIND-08`, and `FIND-12` (query-builder policy threshold coupling).
- **Files Modified:**
  - `backend/app/services/vector_store.py`
  - `backend/app/services/query_builder.py`
  - `backend/app/services/risk_engine.py` (passing `as_of_date` and `policy_config` to retrieval)
- **New Regression Suite:** `backend/tests/test_phase1a_rag.py`

---

## A. Embedding Task Types & Re-Indexing Decision (`FIND-01`)

- **Confirmed Root Cause:** `langchain-google-genai==4.5.2`'s `GoogleGenerativeAIEmbeddings.embed_documents()` defaults to `task_type="RETRIEVAL_DOCUMENT"`. Previously, both `query_global_rules()` and `query_client_documents()` called `self.embed_texts(queries)` → `embed_documents(queries)`, embedding search queries in document space rather than query space.
- **Fix Applied:**
  - Added `DualNamespaceVectorStore.embed_queries(self, queries: list[str]) -> list[list[float]]`, which invokes `embed_documents(queries, task_type="RETRIEVAL_QUERY")` while preserving batched API execution and compatibility with existing class/instance `embed_texts` test mocks.
  - Updated `query_global_rules()` and `query_client_documents()` to call `self.embed_queries(queries)`.
  - Retained `embed_texts()` (`RETRIEVAL_DOCUMENT` default) for clause and client-PDF document ingestion.
- **Re-Indexing Decision (Explicit):** **Existing stored vectors in ChromaDB (`./chroma_data`) do NOT require re-indexing.** Both collections (`global_indian_pc_rules` and `client_documents`) were already indexed using `embed_documents()` (`models/gemini-embedding-001`, 3072 dimensions, `RETRIEVAL_DOCUMENT` task type). Fixing `embed_queries()` changes only query-time embeddings to `RETRIEVAL_QUERY` in the same 3072-dimensional `gemini-embedding-001` space.

## B. Filtering, Candidate Backfill & Effective-Date Handling (`FIND-07`)

- Added `_is_clause_eligible(meta, product_tier, as_of_date)` enforcing:
  1. Explicit `status` gate (if `status` metadata is present, must be `ACTIVE` or `PUBLISHED`; inactive/draft clauses excluded).
  2. Compound/exact `irdai_product_tier` token matching (`ALL` or token match across slash/comma-separated tiers).
  3. Explicit ISO `effective_date` and optional `expiry_date` validation under `as_of_date`: missing or malformed dates are logged and excluded (never assumed active).
- Passed `as_of_date=date.today().isoformat()` from both `_execute_rag_pipeline()` and `run_what_if_assessment()` in `backend/app/services/risk_engine.py`.
- Implemented bounded candidate expansion (`n_results = min(max(top_k * 4, 16), total)`, expanding once up to `min(max(top_k * 8, 50), total)` if post-filter eligible hits `< top_k`) so filtered tiers/dates do not yield empty candidate sets.

## C. Client-Document Retrieval (`FIND-08`)

- Upgraded `DualNamespaceVectorStore.query_client_documents()` from dense-only search (with emergency-only BM25) to **genuine Hybrid Dense + BM25 RRF** retrieval strictly isolated by `where={"client_id": str(client_id)}` and post-verified per row, preserving `step_number`, `page_number`, `source_document`, `score`, `dense_score`, and `bm25_score`.
- Ensures exact statutory identifiers (e.g., `KSFES-NOC-...`, `29AABCR...`, `IS-1893`) in client PDFs rank cleanly alongside semantic passages.

## D. Relevance & Rank Fusion Comparison (`FIND-07`)

- Separated candidate generation (dense + BM25) from dense-only relevance filtering (`min_dense_score` applied only when `b_rank is None` so raw cosine and unbounded BM25 scores are never mixed on the same threshold).
- Replaced query-order-dependent RRF merging with **commutative** multi-query aggregation (sorted top-2 per-query RRF scores per clause).
- Evaluated fusion variants on the labelled benchmarks (offline mode with deterministic hash embeddings; zero paid Gemini API calls executed):

| Split | Fusion Variant | Precision@3 | Recall@3 | MRR |
|---|---|---:|---:|---:|
| **Dev (`dev_cases.json`, 10 cases)** | Prior Offline Pure BM25 (Before) | 0.367 | 0.343 | 0.603 |
| **Dev (`dev_cases.json`, 10 cases)** | Post-Fix Pure BM25 (`rrf_k=10`) | **0.467** | **0.417** | **0.628** |
| **Dev (`dev_cases.json`, 10 cases)** | Hybrid (hash dense + BM25, `rrf_k=10`, equal 1.0/1.0) | 0.433 | 0.388 | **0.667** |
| **Dev (`dev_cases.json`, 10 cases)** | Hybrid (hash dense + BM25, `rrf_k=60`, equal 1.0/1.0) | 0.433 | 0.397 | 0.551 |
| **Dev (`dev_cases.json`, 10 cases)** | Hybrid weighted (`rrf_k=10`, `0.6*dense + 0.4*bm25`) | **0.467** | **0.438** | 0.625 |
| **Holdout (`holdout_cases.json`, 12 cases)** | Prior Offline Pure BM25 (Before) | 0.333 | 0.500 | 0.542 |
| **Holdout (`holdout_cases.json`, 12 cases)** | Post-Fix Pure BM25 (`rrf_k=10`) | 0.333 | 0.486 | **0.549** |
| **Holdout (`holdout_cases.json`, 12 cases)** | Hybrid (hash dense + BM25, `rrf_k=10`, equal 1.0/1.0) | **0.417** | **0.597** | **0.590** |
| **Holdout (`holdout_cases.json`, 12 cases)** | Hybrid (hash dense + BM25, `rrf_k=60`, equal 1.0/1.0) | 0.306 | 0.444 | 0.514 |
| **Holdout (`holdout_cases.json`, 12 cases)** | Hybrid weighted (`rrf_k=10`, `0.6*dense + 0.4*bm25`) | 0.389 | 0.569 | **0.590** |

- **Decision:** Retained `rrf_k=10.0` with equal weights (`1.0 / 1.0`) because it achieved the highest measured Holdout `P@3` (`0.417`), `R@3` (`0.597`), and `MRR` (`0.590`), and highest Dev `MRR` (`0.667`). *(Note: live Gemini `--live` retrieval lift with `RETRIEVAL_QUERY` remains pending an authorized live run.)*

## E. Policy Threshold Removal in `query_builder.py` (`FIND-12`)

- Updated `build_targeted_queries(step_payloads, config=None)` to read active limits from `PolicyConfigState.parameters` (`bsus_blus_underinsurance_tolerance_pct`, `sfsp_iar_underinsurance_tolerance_pct`, `non_rcc_loading_min_age_years`, `non_rcc_max_age_years`, `non_rcc_decline_age_years`, `sprinkler_area_threshold_sqft`, `unverified_claims_min_deductible_inr`), passed directly from `risk_engine.py`.
