# OMNI-RISK — COMPREHENSIVE FORENSIC TECHNICAL AUDIT

- **Repository:** `Omni-Risk` (`main` @ commit `d5f43ad`)
- **Audit Mode:** 100% Read-Only Forensic Investigation (zero source, DB, vector-store, or config mutations; zero live external API calls)
- **Authoritative Sources Verified:**
  - `Docs/Mini-Project-ps-synopsis.pdf` (VTU Belagavi Mini Project Synopsis, Batch A13, JNNCE Shivamogga, 4 pages)
  - `Docs/Omni Risk — Project & Domain Guide.pdf` (Domain & Architecture Guide)
  - `README.md` & `.agents/rules/01-architecture.md`, `02-indian-domain.md`, `03-pydantic-rag.md`
- **Isolated Non-Destructive Checks Executed During Audit:**
  - `.\backend\venv\Scripts\pytest.exe backend\tests -v -p no:cacheprovider` → **50 passed, 5 warnings** (121.43s; warnings are Starlette `HTTP_422_UNPROCESSABLE_ENTITY` / `HTTP_413_REQUEST_ENTITY_TOO_LARGE` deprecations)
  - `cd frontend; npx tsc --noEmit` → **Exit code 0 (0 TypeScript errors)**
  - Installed runtime versions verified via `importlib.metadata`: `fastapi 0.165.0`, `sqlalchemy 2.1.9`, `alembic 1.20.1`, `pydantic 2.14.4`, `chromadb 1.5.9`, `langchain 1.5.2`, `langchain-core 1.8.4`, `langchain-google-genai 4.5.2`, `langchain-nvidia-ai-endpoints 1.5.0`, `langsmith 0.16.2`, `pypdf 7.1.1`, `pdfplumber 0.11.11`.

---

## PART A — EXECUTIVE VERDICT & MATURITY SCORECARD

**Overall Technical Quality Score: 7.1 / 10** *(Strong deterministic underwriting & multi-tenant web engineering; materially overstated RAG, LangChain, and evaluation claims)*

Omni-Risk is a genuinely functional, well-structured Indian Commercial P&C pre-underwriting application with real multi-tenant RBAC, hardened PDF ingestion, a clean 5-state deterministic underwriting engine, Alembic migrations (`0001`–`0006`), and 50 passing isolated backend tests. However, a strict forensic inspection exposes **critical gaps between what the VTU synopsis / README claim and what the code actually executes**:

1. **RAG Retrieval Defect (Confirmed P0):** `DualNamespaceVectorStore.query_global_rules()` and `query_client_documents()` call `self.embed_texts(queries)` → `GoogleGenerativeAIEmbeddings.embed_documents()`, which in `langchain-google-genai==4.5.2` forces `task_type="RETRIEVAL_DOCUMENT"` instead of `"RETRIEVAL_QUERY"`. Every search query is embedded with the wrong asymmetric task type, directly degrading cosine retrieval (`Holdout P@3 = 0.389`, `R@3 = 0.556`).
2. **Evaluation Credibility Gap (Confirmed P0):** `backend/scripts/run_evaluation.py` **never calls any LLM**—even under `--live`. The headline `100% accuracy`, `100% schema validity`, `0.0% unsupported claims`, and `1.24s p95 latency` are **deterministic-engine + embedding-only** measurements with a hardcoded synthetic summary string. True end-to-end LLM latency (observed up to `66.27s` in prior runtime logs and bounded by `2 × 30s = 60s` timeout budget) and live LLM schema/hallucination rates are **unverified**.
3. **Architecture vs. Synopsis Divergence (Confirmed Design Weakness):** The synopsis specifies a LangChain + RAG agent that grounds LLM decisions in vector-indexed guidelines so updating reference documents updates decisions with zero code changes. In reality, **100% of underwriting verdicts, breaches, and deductibles are computed by hardcoded Python rules before RAG even runs**; the LLM only drafts `executive_summary`, and LangChain is used only as a thin chat/embedding wrapper (`ChatNVIDIA.invoke()` + `SystemMessage`/`HumanMessage`), with `with_structured_output()` dead code on `ChatNVIDIA`.
4. **Frontend ↔ Backend Contract Bug (Confirmed P1):** `AdminPortal.tsx:45-53` defines stale `CLAUSE_PARAM_KEYS` (`CL-2.1`, `CL-2.2`, `CL-5.1`, `CL-7.1`) that **do not exist** in backend `CLAUSE_PARAM_MAP` (`rule_registry.py:80-107`), causing `422 Unprocessable Entity` failures when Admins attempt to update those clauses' parameters from the UI.

| Dimension | Score | Evidence-Based Assessment |
|---|---:|---|
| **Architecture** | **7.5 / 10** | Clean separation of deterministic engine (`services/underwriting/`), dual-namespace ChromaDB, and FastAPI routers; dragged down by monolithic routers (`clients.py` 1,510 lines, `admin.py` 976 lines), write-on-GET wallet sync, and split SQLite/Chroma commits. |
| **Backend Engineering** | **7.5 / 10** | Strong Pydantic v2 schemas, PDF hardening (`%PDF-`, 10 MB streaming cap, SHA-256, OCR detection), 50 passing tests; weakened by router bloat, in-memory un-locked lead rate limiter, and `delete_user` audit-trail overwriting. |
| **Frontend Engineering** | **6.5 / 10** | Strict TypeScript (`0` `tsc` errors), lazy-loaded role bundles, clean dark obsidian UI; weakened by **0 frontend tests**, **0 ESLint**, `AdminPortal.tsx` parameter contract mismatch, monolithic `UnderwriterWorkbench.tsx` (1,403 lines), and orphaned `ProjectsOverview.tsx`. |
| **RAG Pipeline** | **5.5 / 10** | Hybrid BM25+RRF exists for global rules with strict `client_id` isolation; seriously impaired by `RETRIEVAL_DOCUMENT` query-embedding bug, dense-only `client_documents` retrieval, post-filter without backfill, dead `as_of_date` & `min_dense_score`, order-dependent multi-query RRF, and hardcoded `query_builder.py` thresholds. |
| **LangChain Compliance** | **4.5 / 10** | Uses `ChatNVIDIA`, `GoogleGenerativeAIEmbeddings`, `SystemMessage`/`HumanMessage`, and `langsmith.traceable`. Does **not** use LCEL, LangChain Retrievers, `ChatPromptTemplate`, OutputParsers, or Agents; `with_structured_output()` is bypassed in production for `ChatNVIDIA`. |
| **Security & RBAC** | **7.5 / 10** | Production fail-fast guards, immediate JWT revocation on termination/deletion, strict tenant isolation, Admin-only client & JSON import RBAC, base64 avatar validation; weakened by `X-Forwarded-For` spoofable login rate limiter (`auth.py:30-34`) and `sessionStorage` JWT exposure to XSS. |
| **Evaluation Credibility** | **4.5 / 10** | Reproducible deterministic benchmark exists, but conflates deterministic accuracy (`100%`) and embedding-only latency (`1.24s`) with E2E RAG/LLM SLA (`<20s`). Holdout set has only 12 cases (`0` IAR cases) and omits client-PDF retrieval evaluation. |
| **Deployment Readiness** | **7.5 / 10** | Fixed Docker `/app/db` volume mount, Alembic `0001`–`0006`, GitHub Actions CI, `/health/live` & `/health/ready`; minor gaps: `langsmith` missing from `requirements.txt`, container runs as `root` with dev deps (`pytest`, `pip-audit`), single-worker SQLite constraint. |

---

## PART B — VTU SYNOPSIS COMPLIANCE MATRIX

| # | Synopsis Requirement & Exact Page | Implementation Location | Status | Verified Evidence | Gap / Discrepancy | Recommended Correction |
|---|---|---|---|---|---|---|
| 1 | **Single-agent Generative AI system using LangChain & RAG** (Synopsis p.2 §3, p.3 §4) | `backend/app/services/risk_engine.py:208-243`, `llm_client.py:226-295`, `vector_store.py:252-739` | **PARTIAL** | Uses `ChatNVIDIA`, `GoogleGenerativeAIEmbeddings`, `SystemMessage`/`HumanMessage`, ChromaDB, and LangSmith `@traceable`. | No LangChain `BaseRetriever`, LCEL chain, `ChatPromptTemplate`, or Agent executor; `with_structured_output()` is skipped on `ChatNVIDIA`. | Wrap `DualNamespaceVectorStore` as a LangChain `BaseRetriever` and compose an explicit LCEL `prompt | llm | parser` chain. |
| 2 | **Ingestion of normalized synthetic Commercial P&C risk profiles in JSON via REST without manual intervention** (Synopsis p.2 §3, p.3 §4, p.4 §5) | `backend/app/routers/clients.py:267-360` (`POST /api/clients/import-json`), `services/pdf_parser.py` (`normalize_json_profile`) | **PASS** | Validates normalized JSON across Steps 1–4, persists to SQLite, and exposes Swagger `/docs`. Restricted to `ADMIN` (`require_admin`). | Does not auto-trigger `/assess` on import (requires a second API call); Underwriters get `403` due to Admin-only client RBAC. | Optionally add `auto_assess: bool = False` query flag on `import-json` for zero-touch API demos. |
| 3 | **Modular Vector Database indexing guidelines (roof age, fire safety, flood restrictions, loss thresholds)** (Synopsis p.2 §3, p.3 §4) | `data/manuals/indian_commercial_pc_manual.md` (`CL-1.1`–`CL-7.4`), `vector_store.py:88-354` | **PASS** | 19 structured Indian P&C clauses covering all 4 pillars indexed in ChromaDB `global_indian_pc_rules` with clause metadata. | Admin-uploaded `.pdf`/`.docx` manuals without `## [CL-x.y]` lose per-clause category/tier metadata (`parse_manual_pdf:163-165`). | Parse inline metadata lines in `parse_manual_pdf()` instead of stamping defaults. |
| 4 | **Dynamic retrieval of relevant clauses per applicant hazard attributes** (Synopsis p.2–3 §3, p.4 §5) | `query_builder.py:19-167`, `vector_store.py:410-595` | **PARTIAL** | Attribute-driven natural-language queries (no raw JSON brackets) + Hybrid BM25/Dense RRF. | Queries embedded with `RETRIEVAL_DOCUMENT` instead of `RETRIEVAL_QUERY` (`vector_store.py:501`); `query_builder.py` hardcodes numeric thresholds (`age >= 15`, `pct >= 10`). | Add `embed_queries(queries)` calling `embed_documents(queries, task_type="RETRIEVAL_QUERY")` and read thresholds from `PolicyConfigState`. |
| 5 | **Ground LLM in retrieved guidelines to eliminate factual hallucinations** (Synopsis p.3 §3–4) | `risk_engine.py:56-148`, `llm_client.py:161-176` | **PARTIAL** | Deterministic guardrails lock verdict/product/deductible/breaches and check summary text. | `validate_llm_narrative()` uses case-sensitive `.replace(bad_cid, ...)` (misses lowercase `cl-99.9`), regex misses `CL-ADM-*`, and Tier-contradiction only prepends a tag while leaving contradicted prose intact. | Use `re.sub(rf"\b{re.escape(bad_cid)}\b", ..., flags=re.IGNORECASE)` and replace (not prepend) contradicted summaries. |
| 6 | **Pydantic-validated structured output (`risk_tier`, `key_risk_indicators`, `guideline_breaches`, `conditional_binding_requirements`, `executive_summary`) with zero schema drift** (Synopsis p.3 §3–4, p.4 §5) | `backend/app/schemas/risk_brief.py`, `risk_engine.py:42-52, 296-339`, `llm_client.py:220` | **PASS** | `IndianRiskBrief` strictly validated by Pydantic v2 (`pydantic 2.14.4`). | `_extract_json_object()` fails if LLM emits an unbalanced `{` in prose before the JSON block (`llm_client.py:70-96`). | Scan for fenced ```` ```json ```` first or iterate candidate `{` positions until `json.loads()` succeeds. |
| 7 | **Over 85% decision accuracy across diverse commercial risk scenarios** (Synopsis p.3 §3) | `backend/scripts/run_evaluation.py`, `Docs/evaluation_report.md`, `data/eval/{dev,holdout}_cases.json` | **PARTIAL** | Deterministic engine achieves `100%` on 10 dev + 12 holdout cases (`84.6%` holdout breach F1). | Only 12 holdout cases (`0` IAR cases); zero live LLM evaluation. Accuracy is 100% deterministic Python, not RAG-driven. | Expand holdout to ≥30 balanced cases (incl. IAR) and add a `--live-e2e` mode testing real LLM synthesis + grounding. |
| 8 | **Complete execution under 20 seconds** (Synopsis p.3 §3) | `risk_engine.py:246-412`, `config.py:28` (`LLM_TIMEOUT_SECONDS=30`) | **UNVERIFIED** | Deterministic + embedding retrieval measured at `p95 = 1.24s` (`evaluation_report.md:26`). | **Live E2E LLM latency is not benchmarked** in `run_evaluation.py`. Worst-case timeout budget is `2 × 30s = 60s` (`llm_client.py:259-267`), and prior live runs hit `30s–66s`. | Lower per-model timeout to `8s` (primary) + `8s` (fallback) = `16s` max budget, and shrink `_LLMIndianRiskDraft` to `executive_summary` only to cut output tokens by ~70%. |
| 9 | **Instantaneous policy updates without modifying source code** (Synopsis p.3 §3) | `routers/admin.py:131-297`, `services/underwriting/rule_registry.py` | **PARTIAL** | Updating structured numeric parameters on 11 mapped clauses (`CLAUSE_PARAM_MAP`) dynamically alters deterministic decisions via `PolicyVersion`. | Editing prose text or uploading `.docx`/`.pdf` rules does **not** change deterministic decisions; `AdminPortal.tsx:45-53` sends invalid param keys (`422`) for `CL-2.1`, `CL-2.2`, `CL-5.1`, `CL-7.1`; SQLite commits before ChromaDB upsert. | Fix `AdminPortal.tsx` `CLAUSE_PARAM_KEYS` to match `CLAUSE_PARAM_MAP` and invert commit order (ChromaDB first, then SQLite). |
| 10 | **Streamlined Web UI & RESTful API (`/docs`)** (Synopsis p.3–4 §3–4) | `frontend/src/*`, `backend/app/main.py` | **PASS** | Complete React+TS Workbench, Admin Portal, Landing Page, and FastAPI OpenAPI `/docs`. | Zero frontend automated tests; `ProjectsOverview.tsx` orphaned. | Add Vitest smoke tests for API client and core forms; delete or wire `ProjectsOverview.tsx`. |

---

## PART C — CRITICAL & MAJOR FINDINGS REGISTER (CONFIRMED IN SOURCE)

### `FIND-01` — Search Queries Embedded with `RETRIEVAL_DOCUMENT` Instead of `RETRIEVAL_QUERY`
- **Severity:** **P0 (Critical)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/services/vector_store.py:286-292, 501, 672`
- **Function / Class:** `DualNamespaceVectorStore.embed_texts`, `query_global_rules`, `query_client_documents`
- **Problematic Code / Behaviour:** Both `query_global_rules` (line 501) and `query_client_documents` (line 672) call `self.embed_texts(queries)` which delegates to `GoogleGenerativeAIEmbeddings.embed_documents(texts)`. Direct source inspection of installed `langchain-google-genai==4.5.2` confirms `embed_documents()` defaults `effective_task_type = task_type or self.task_type or "RETRIEVAL_DOCUMENT"`, whereas `embed_query()` defaults to `"RETRIEVAL_QUERY"`. Meanwhile `self.embed_query()` (line 291) is dead code never invoked in production.
- **Reproduction Steps:** Inspect `vector_store.py:501` and `672`, and run `python -c "import inspect; from langchain_google_genai import GoogleGenerativeAIEmbeddings; print(inspect.getsource(GoogleGenerativeAIEmbeddings.embed_documents))"`.
- **Expected:** Documents indexed with `task_type="RETRIEVAL_DOCUMENT"`; search queries embedded with `task_type="RETRIEVAL_QUERY"`.
- **Actual:** Both documents and search queries are embedded in `RETRIEVAL_DOCUMENT` space, breaking Gemini Embedding 001 asymmetric query-to-passage alignment.
- **Impact:** Degraded dense cosine similarity and ranking (`Holdout P@3 = 0.389`, `R@3 = 0.556`, `MRR = 0.556`).
- **Synopsis Req Affected:** Dynamic, high-relevance semantic search over vector-indexed guidelines (p.3–4).
- **Recommended Correction:** Add `embed_queries(self, queries: list[str]) -> list[list[float]]` calling `self._get_embeddings().embed_documents(queries, task_type="RETRIEVAL_QUERY")` and use it at lines 501 and 672.
- **Required Regression Test:** Mock `GoogleGenerativeAIEmbeddings.embed_documents` and assert `task_type="RETRIEVAL_QUERY"` on `query_global_rules` / `query_client_documents` and `task_type` unset/`RETRIEVAL_DOCUMENT` on `ingest_clauses`.

### `FIND-02` — Evaluation Benchmark Never Invokes an LLM Yet Reports E2E Accuracy, Schema Validity & `<20s` SLA
- **Severity:** **P0 (Critical)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/scripts/run_evaluation.py:150-196, 343-346` & `README.md:111-121`
- **Function / Class:** `_evaluate_split()`
- **Problematic Code / Behaviour:** `_evaluate_split()` constructs a hardcoded `simulated_summary` (`"See CL-99.9..."`) and a synthetic `IndianRiskBrief` in Python, validates it against itself (`IndianRiskBrief.model_validate(guarded.model_dump())`), checks `"CL-99.9" in guarded.executive_summary`, and times only `evaluate_underwriting_profile` + `query_global_rules`. Even `--live` skips LLM inference entirely.
- **Reproduction Steps:** Read `backend/scripts/run_evaluation.py:150-196` and compare with `README.md:113-121` which places `Holdout p95 Latency: 1,242.5 ms` next to `<20s SLA`.
- **Expected:** Benchmark metrics clearly separate offline deterministic/retrieval latency from live E2E LLM latency, schema validity, and hallucination rates.
- **Actual:** Documentation presents deterministic + embedding-only metrics alongside E2E SLA targets, masking real LLM latency (`30s–66s` observed in runtime UI history) and unmeasured LLM schema/hallucination rates.
- **Impact:** High risk of credibility failure during VTU examiner viva if asked how `<20s` and `0.0%` hallucinations were measured.
- **Synopsis Req Affected:** `>85%` decision accuracy and `<20s` E2E execution SLA (p.3 §3).
- **Recommended Correction:** Relabel current metrics explicitly as "Deterministic + Retrieval Only" in `README.md` / `evaluation_report.md`, and add an opt-in `--live-e2e` flag in `run_evaluation.py` that invokes `invoke_structured_messages_with_fallback` on a stratified sample.
- **Required Regression Test:** Add unit test asserting report output distinguishes `deterministic_retrieval_p95_ms` from `e2e_llm_p95_ms`.

### `FIND-03` — Worst-Case LLM Timeout Budget (`60s`) Violates `<20s` SLA & Wastes Output Tokens on Discarded Fields
- **Severity:** **P0 (Critical)** | **Confidence:** Confirmed Design Weakness
- **File & Lines:** `backend/app/config.py:28`, `backend/app/services/llm_client.py:255-276`, `backend/app/services/risk_engine.py:42-52, 296-306`
- **Function / Class:** `invoke_structured_messages_with_fallback()`, `_LLMIndianRiskDraft`, `run_client_risk_assessment()`
- **Problematic Code / Behaviour:** `LLM_TIMEOUT_SECONDS = 30` is applied independently to primary (`nemotron-3-ultra-550b-a55b`) and fallback (`nemotron-3.5-super-vl-120b-a12b`), creating a **60-second** worst-case timeout window (3× the `<20s` SLA). Additionally, `_LLMIndianRiskDraft` forces the LLM to generate 9 JSON fields (including full `guideline_breaches`, `mandatory_endorsements`, `conditional_binding_requirements`), 8 of which are **completely ignored** at `risk_engine.py:296-306` (only `draft.executive_summary` is used!).
- **Reproduction Steps:** Inspect `risk_engine.py:294-306`: `draft` is only accessed on line 306 (`executive_summary=draft.executive_summary`).
- **Expected:** Bounded total LLM budget `<15s` and minimal schema requesting only `executive_summary` (plus optional `key_observations`), cutting output latency and JSON truncation risk.
- **Actual:** Slow generation of discarded JSON arrays + `60s` timeout ceiling.
- **Impact:** Frequent `<20s` SLA breaches under NVIDIA NIM latency spikes and avoidable JSON validation errors on unused fields.
- **Synopsis Req Affected:** `<20s` execution speed SLA (p.3 §3).
- **Recommended Correction:** Reduce `_LLMIndianRiskDraft` to `executive_summary` (and `cited_clause_ids`), set per-candidate timeout to `8s` (with a hard wall-clock deadline of `16s` across fallbacks).
- **Required Regression Test:** Test verifying total failover elapsed time stays under deadline when primary hangs.

### `FIND-04` — Frontend `AdminPortal.tsx` Clause Parameter Keys Mismatch Backend `CLAUSE_PARAM_MAP` (`422` Failure)
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `frontend/src/pages/AdminPortal.tsx:45-53` vs `backend/app/services/underwriting/rule_registry.py:80-107`
- **Function / Class:** `CLAUSE_PARAM_KEYS` vs `CLAUSE_PARAM_MAP`
- **Problematic Code / Behaviour:** `AdminPortal.tsx` maps `CL-2.1` → `expired_noc_max_days`, `CL-2.2` → `sprinkler_mandatory_area_sqft`, `CL-5.1` → `high_loss_ratio_count_3yr` / `skipped_claims_min_deductible_inr`, and `CL-7.1` → `skipped_docs_risk_floor`. None of those parameter names exist in `PolicyParameters` or `CLAUSE_PARAM_MAP` on the backend. Conversely, 7 real configurable clauses (`CL-3.2`, `CL-3.3`, `CL-4.1`, `CL-5.2`, `CL-6.1`, `CL-6.2`, `CL-7.4`) have no parameter inputs in the Admin UI.
- **Reproduction Steps:** Log in as Admin → Rulebook → Edit `CL-2.1`, `CL-2.2`, `CL-5.1`, or `CL-7.1` → enter any number in the parameter box → click Save → backend returns `HTTP 422`.
- **Expected:** Admin UI parameter keys match `CLAUSE_PARAM_MAP` 1:1 (or are fetched from a backend `/api/admin/policy-schema` endpoint).
- **Actual:** Guaranteed `422 Unprocessable Entity` on 4 clauses; 7 real clauses uneditable from the UI.
- **Impact:** Breaks the "zero-code dynamic policy update" workflow in the Admin UI for most clauses.
- **Synopsis Req Affected:** Instantaneous policy updates without modifying source code (p.3 §3).
- **Recommended Correction:** Sync `CLAUSE_PARAM_KEYS` in `AdminPortal.tsx` with `CLAUSE_PARAM_MAP` in `rule_registry.py` (or expose `CLAUSE_PARAM_MAP` via API).
- **Required Regression Test:** Contract test verifying all keys in `AdminPortal.tsx` are accepted by `PUT /api/admin/guidelines/{clause_id}`.

### `FIND-05` — Login Brute-Force Rate Limiter Bypassable via `X-Forwarded-For` Header Spoofing
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/routers/auth.py:30-34, 84-89`
- **Function / Class:** `_client_key()`
- **Problematic Code / Behaviour:** `_client_key()` blindly trusts the first IP in `X-Forwarded-For` without checking whether the request originated from a trusted reverse proxy.
- **Reproduction Steps:** Send 20 failed `POST /api/auth/login` requests incrementing `X-Forwarded-For: 10.0.0.1`, `10.0.0.2`, ..., `10.0.0.20` from the same client.
- **Expected:** `429 Too Many Requests` after `AUTH_RATE_LIMIT_MAX_ATTEMPTS` (10) attempts.
- **Actual:** All 20 requests return `401` (rate limiter never triggers); also causes unbounded memory growth in `_FAILED_ATTEMPTS` dict.
- **Impact:** Complete bypass of brute-force login protection + minor memory DoS vector.
- **Synopsis Req Affected:** Security & access control integrity.
- **Recommended Correction:** Key rate limits on `request.client.host` (only honoring `X-Forwarded-For` when `TRUST_PROXY_HEADERS=true` and peer IP is in trusted proxies) + combine with per-email lockout and periodic bucket eviction.
- **Required Regression Test:** Test sending spoofed `X-Forwarded-For` headers from one IP and asserting `429` after 10 failures.

### `FIND-06` — Split-Brain SQLite / ChromaDB Commit in Admin Clause Create & Update
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/routers/admin.py:145-173` (`create_guideline_clause`) and `256-284` (`upsert_guideline_clause`)
- **Function / Class:** `create_guideline_clause()`, `upsert_guideline_clause()`
- **Problematic Code / Behaviour:** `update_policy_parameters(..., db=db)` commits a new active `PolicyVersion` row to SQLite **before** `get_vector_store().upsert_single_clause(...)` runs. If Gemini embedding fails or forbidden terms trigger `ValueError`/`RuntimeError`, SQLite remains permanently mutated with the new `PolicyVersion` while ChromaDB retains the old clause text.
- **Reproduction Steps:** Call `PUT /api/admin/guidelines/CL-4.2` with valid `parameters` and a forbidden term (`"USD"`) or unavailable `GEMINI_API_KEY`.
- **Expected:** Atomic failure — neither SQLite `PolicyVersion` nor ChromaDB is modified.
- **Actual:** `PolicyVersion` advances in SQLite while ChromaDB rejects the update (`422` / `503`).
- **Impact:** Deterministic engine and RAG knowledge base silently diverge.
- **Synopsis Req Affected:** Consistent policy updates without code changes (p.3 §3).
- **Recommended Correction:** Validate parameters in memory first, execute `upsert_single_clause()` (which computes embeddings before write), and only then commit `PolicyVersion` to SQLite.
- **Required Regression Test:** Simulate embedding failure during `PUT /api/admin/guidelines/CL-4.2` with parameters and assert `PolicyVersion` count is unchanged.

### `FIND-07` — Post-Filter Without Backfill & Dead `as_of_date` / `min_dense_score` in Global RAG Retrieval
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/services/vector_store.py:479-566`, `backend/app/services/risk_engine.py:218-223`
- **Function / Class:** `DualNamespaceVectorStore.query_global_rules()`, `_execute_rag_pipeline()`
- **Problematic Code / Behaviour:**
  1. `global_collection.query()` runs without a `where` filter, fetches `min(max(top_k*2, 6), total)` global candidates, and drops ineligible clauses after retrieval (`if e_idx is None: continue`), shrinking dense recall whenever other tiers rank high.
  2. `risk_engine.py:218-223` never passes `as_of_date`, leaving effective-date filtering dead in production.
  3. `min_dense_score` defaults to `0.0` (never raised by any caller), making the threshold check effectively dead.
  4. Multi-query score fusion (`prev["score"] = round(hi + 0.15 * lo, 6)` at line 590) is **query-order dependent** when ≥3 queries hit the same clause.
- **Reproduction Steps:** Inspect `vector_store.py:503-528, 565, 590` and `risk_engine.py:218-223`.
- **Expected:** Pre-filtered or backfilled dense candidates, active `as_of_date` filtering, order-independent RRF accumulation (`sum` or `max + bonus`), and calibrated relevance floor.
- **Actual:** Asymmetric dense vs. BM25 candidate pools and order-dependent fusion scores.
- **Impact:** Suboptimal retrieval ranking (`Holdout R@3 = 0.556`, `P@3 = 0.389`).
- **Synopsis Req Affected:** High-relevance semantic retrieval (p.4 §5).
- **Recommended Correction:** Fetch `n_results=total` (for small manuals ≤200 clauses) or pass Chroma `where` filters; pass `as_of_date=date.today().isoformat()` from `risk_engine.py`; accumulate multi-query RRF commutatively (`sum` of top-2 query RRF scores).
- **Required Regression Test:** Test permuting query order yields identical clause ranking and scores; test future-dated clause is excluded by `_execute_rag_pipeline`.

### `FIND-08` — Client Document Retrieval (`client_documents`) Is Dense-Only (Not Hybrid)
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/services/vector_store.py:658-738`
- **Function / Class:** `DualNamespaceVectorStore.query_client_documents()`
- **Problematic Code / Behaviour:** Unlike `query_global_rules()`, `query_client_documents()` performs dense-only search and only invokes `_BM25Index` inside `except Exception:` when embeddings fail.
- **Reproduction Steps:** Inspect `vector_store.py:671-738`.
- **Expected:** Hybrid BM25 + Dense RRF for both namespaces (especially important for exact GSTINs, NOC numbers, dates, and rupee figures in client PDFs).
- **Actual:** Dense-only when embeddings succeed, contradicting `README.md:75`.
- **Impact:** Exact identifiers (e.g., `KSFES/NOC/2023/8841`, `29AABCR9012K1Z8`) in client PDFs lack lexical recall boost.
- **Synopsis Req Affected:** Accurate evidence grounding from client documents.
- **Recommended Correction:** Fuse dense + BM25 via RRF for `client_documents` just like `global_indian_pc_rules`.
- **Required Regression Test:** Test exact NOC number lookup retrieves the matching chunk in rank 1 even when dense vectors are uniform.

### `FIND-09` — Narrative Guardrail Bugs: Case-Sensitive Clause Strip, Missed `CL-ADM-*`, and Preserved Contradicted Text
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/services/risk_engine.py:88-107`
- **Function / Class:** `validate_llm_narrative()`
- **Problematic Code / Behaviour:**
  1. Line 100 finds `CL-99.9` via `.upper()`, then line 106 runs case-sensitive `cleaned.replace(bad_cid, "[unverified-clause]")` — lowercase `cl-99.9` is logged as ungrounded yet **left unstripped** in the returned summary!
  2. Regex `r"\bCL-\d+\.\d+\b"` fails to match Admin-created clause IDs like `CL-ADM-1.1`.
  3. When the LLM contradicts a `High`/`Decline` tier with `"Low Risk"` (lines 88-97), the guardrail **prepends** `[Reconciled Verdict: Decline...]` while leaving the false `"Low Risk"` text right behind it.
- **Reproduction Steps:** Call `validate_llm_narrative("Approved as Low Risk per cl-99.9.", det_high, [])`.
- **Expected:** `cl-99.9` stripped case-insensitively and contradicted summary replaced with a safe deterministic summary.
- **Actual:** Output contains both `"Low Risk"` and `"cl-99.9"`.
- **Impact:** Hallucinated lowercase citations and contradictory verdict prose can leak into exported PDFs and UI scorecards.
- **Synopsis Req Affected:** Elimination of factual hallucinations (p.3 §3).
- **Recommended Correction:** Use `re.compile(r"\bCL-[A-Z0-9]+(?:\.[A-Z0-9-]+)+\b", re.IGNORECASE)` with `re.sub(..., flags=re.IGNORECASE)` and replace contradicted narratives with a deterministic template.
- **Required Regression Test:** Add test with lowercase `cl-99.9` and `CL-ADM-9.9` verifying both are stripped and contradicted `"Low Risk"` text is removed.

### `FIND-10` — `_extract_json_object()` Fails When LLM Commentary Contains an Unbalanced `{`
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Defect
- **File & Lines:** `backend/app/services/llm_client.py:67-96` (also visible in `backend/tests/test_llm_guardrails.py:21-30`)
- **Function / Class:** `_extract_json_object()`
- **Problematic Code / Behaviour:** Starts scanning from the very first `{` in the response. If the LLM writes prose containing `{` before a ```` ```json ... ``` ```` block, brace depth never returns to 0 on the valid JSON object, returning malformed text and crashing `model_validate_json()`.
- **Reproduction Steps:** Pass `noisy` from `test_llm_guardrails.py:22-28` into `_extract_json_object()` and `json.loads()`.
- **Expected:** Extracts the valid JSON object inside the fenced block or first valid JSON object.
- **Actual:** Returns substring starting at `{ignored partial...` → `ValidationError`.
- **Impact:** Avoidable LLM call failures and fallback triggers.
- **Synopsis Req Affected:** Zero schema drift (p.4 §5).
- **Recommended Correction:** Check for ```` ```json ... ``` ```` fenced blocks first; otherwise iterate `{` start indices with `json.JSONDecoder().raw_decode()`.
- **Required Regression Test:** Re-enable assertion on `noisy` in `test_llm_guardrails.py`.

### `FIND-11` — Deleting an Underwriter Falsifies Historical Audit Attribution & Erases Financial Ledger
- **Severity:** **P1 (Major)** | **Confidence:** Confirmed Design Weakness
- **File & Lines:** `backend/app/routers/admin.py:453-470`
- **Function / Class:** `delete_user()`
- **Problematic Code / Behaviour:** Reassigns `AssessmentAudit.underwriter_id = admin.id` and `UnderwriterSubmission.underwriter_id = admin.id`, and hard-deletes all `WalletLedger` and `SupportTicket` rows for the deleted underwriter.
- **Reproduction Steps:** Delete an underwriter who has completed assessments and commission credits.
- **Expected:** Soft-delete / deactivate (`is_terminated=True`) preserving immutable audit & financial attribution, or nullable `underwriter_id` with preserved `underwriter_email` snapshot.
- **Actual:** Historical assessments falsely claim they were executed by the Admin; commission/deduction history is destroyed.
- **Impact:** Violates insurance regulatory audit-trail integrity (IRDAI record-keeping).
- **Synopsis Req Affected:** Auditable decision trail (Domain Guide p.5).
- **Recommended Correction:** Prefer soft-termination (`is_terminated=True`) and restrict hard-delete to users with zero audits/ledger entries, or store immutable `actor_email` columns on `AssessmentAudit` / `WalletLedger`.
- **Required Regression Test:** Test asserting historical `AssessmentAudit` preserves original underwriter identity after termination.

### `FIND-12` — `query_builder.py` Hardcodes Domain Thresholds Independent of `PolicyVersion`
- **Severity:** **P2 (Moderate)** | **Confidence:** Confirmed Design Weakness
- **File & Lines:** `backend/app/services/query_builder.py:40, 78, 81, 107, 143`
- **Function / Class:** `build_targeted_queries()`
- **Problematic Code / Behaviour:** Hardcodes `pct >= 10.0`, `int(age) >= 15`, `"25 years 35 years"`, `"10000 sq ft"`, and `"10000 deductible"`. Does not accept `PolicyConfigState`.
- **Reproduction Steps:** Update `CL-4.2` `non_rcc_max_age_years` to `12` via Admin API and assess a 13-year-old Asbestos roof.
- **Expected:** Query builder adapts to active `PolicyParameters` so `CL-4.2` is actively queried.
- **Actual:** Query builder skips the roof-age limit query because `13 < 15`.
- **Impact:** Admin policy threshold tightening can cause the RAG retriever to miss the very clause that breached.
- **Synopsis Req Affected:** Dynamic guideline updates without code changes (p.3 §3).
- **Recommended Correction:** Pass `config: PolicyConfigState` into `build_targeted_queries()` and interpolate active thresholds.
- **Required Regression Test:** Test lowering `non_rcc_max_age_years` to `12` causes `build_targeted_queries()` to emit roof-age limit terms for a 13-year roof.

### `FIND-13` — Additional Verified P2 / P3 Defects (Summary)
- **`FIND-13a` (P2 — Confirmed Defect, `clients.py:565-567`):** `GET /api/clients/wallet/me` performs a **DB write (`db.commit()`) on an HTTP GET** to sync `user.wallet_balance_inr`, violating REST idempotency and risking SQLite write-lock contention.
- **`FIND-13b` (P2 — Confirmed Defect, `leads.py:123-168`):** `POST /api/admin/leads/{lead_id}/convert` does **not** reject re-converting an already `ONBOARDED` lead, allowing duplicate client creation on double-click; also `_lead_hits` in `leads.py:28` lacks a `threading.Lock`.
- **`FIND-13c` (P2 — Confirmed Defect, `vector_store.py:214-242`):** `chunk_client_text_with_metadata()` only splits oversized paragraphs in the final `if buf:` block (line 233), not inside the loop; raw character overlap (`buf[-150:]`) cuts mid-word and fractures tables.
- **`FIND-13d` (P2 — Confirmed Defect, `rule_registry.py:162-163`):** Bare `except Exception: pass` silently swallows DB or `PolicyParameters` validation errors and falls back to potentially stale in-memory `_ACTIVE_CONFIG`.
- **`FIND-13e` (P2 — Confirmed Defect, `support.py:128-131`):** Non-atomic `MAX(ticket_number) + 1` in `create_ticket()` risks `IntegrityError` under concurrent requests.
- **`FIND-13f` (P2 — Confirmed Weakness, `backend/requirements.txt`):** `langsmith` is imported directly in 3 modules (`vector_store.py:13`, `llm_client.py:15`, `risk_engine.py:12`) but omitted from `requirements.txt` (relies on transitive installation).
- **`FIND-13g` (P2 — Confirmed Weakness, `frontend/`):** Zero frontend unit/integration tests, zero ESLint config, monolithic `UnderwriterWorkbench.tsx` (1,403 lines) & `AdminPortal.tsx` (938 lines), and orphaned `frontend/src/components/ProjectsOverview.tsx` (0 imports).
- **`FIND-13h` (P3 — Confirmed Weakness, `Dockerfile.backend`):** Container installs dev packages (`pytest`, `pip-audit`) and runs as `root` user; `/health` (`main.py:141-157`) exposes internal model names and vector counts without auth.

---

## PART D — DEDICATED RAG FORENSIC REPORT

### 1. Actual Implemented Retrieval Flow (Code-Verified)
```mermaid
flowchart LR
    DB[(SQLite Step 1-4 JSON)] --> DET["Deterministic Engine<br/>(Runs FIRST; decides tier,<br/>product, breaches, deductible)"]
    DB --> QB["build_targeted_queries()<br/>(Hardcoded thresholds)"]
    QB -->|"global_rules (3-7 queries)"| G_EMB["embed_texts() -> embed_documents()<br/>BUG: uses RETRIEVAL_DOCUMENT!"]
    G_EMB --> G_CHROMA["Chroma global_indian_pc_rules<br/>(NO where filter; post-filtered)"]
    QB -->|"global_rules"| G_BM25["Pure-Python _BM25Index<br/>(rebuilt on EVERY query)"]
    G_CHROMA --> RRF["RRF (k=10.0) + order-dependent<br/>multi-query merge (hi + 0.15*lo)"]
    G_BM25 --> RRF
    QB -->|"client_docs (3-5 queries)"| C_EMB["embed_texts() -> embed_documents()<br/>BUG: uses RETRIEVAL_DOCUMENT!"]
    C_EMB --> C_CHROMA["Chroma client_documents<br/>(where={client_id}, DENSE-ONLY)"]
    RRF --> LLM["ChatNVIDIA.invoke()<br/>(Drafts executive_summary ONLY)"]
    C_CHROMA --> LLM
    DET --> LLM
    LLM --> GUARD["apply_deterministic_guards()<br/>(Overwrites 8/9 fields from DET)"]
```

### 2. Forensic Audit of Every RAG Stage
1. **Embedding Correctness (`vector_store.py:270-292, 501, 672`):**
   - Model: `models/gemini-embedding-001` via `langchain-google-genai==4.5.2` (3072-dim default; `output_dimensionality` not pinned).
   - **Confirmed Defect (`FIND-01`):** `embed_texts()` calls `embed_documents()` which sends `task_type="RETRIEVAL_DOCUMENT"`. Calling `embed_texts(queries)` at search time embeds queries as documents instead of `"RETRIEVAL_QUERY"`.
2. **Chunking Quality (`vector_store.py:88-245`):**
   - **Manual Markdown (`parse_manual_markdown`):** Clean semantic clause splitting on `## [CL-x.y]` with strict metadata validation and forbidden-term rejection. **Strong.**
   - **Admin PDF/DOCX (`parse_manual_pdf`):** Loses per-clause `category`/`irdai_product_tier`/`effective_date` metadata and falls back to naive 1,000-char paragraph bucketing without overlap.
   - **Client PDFs (`chunk_client_text_with_metadata`):** Preserves `[Page N]` markers, but mid-loop oversized paragraphs are not split (`FIND-13c`) and raw 150-char slice overlap splits words and PDF tables.
3. **Metadata & Filtering (`vector_store.py:479-528`):**
   - Tenant isolation on `client_documents` is **strictly enforced** via `where={"client_id": str(client_id)}` plus post-check at line 723. **Strong.**
   - Global filtering (`product_tier`, `as_of_date`) is applied post-retrieval to dense hits without candidate backfill, and `as_of_date` is never passed by `risk_engine.py`.
4. **BM25 & RRF Fusion (`vector_store.py:44-85, 497-595`):**
   - Tokenizer `_tokenize_bm25` preserves domain tokens (`cl-4.2`, `g-2`, `is-1893`, `bsus`, `stfi`) — **good design**.
   - `_BM25Index` is reconstructed from a full `global_collection.get()` scan on every assessment call (fine at 19 clauses, O(N) bottleneck at scale).
   - `rrf_k = 10.0` over-weights rank-1; multi-query merge `hi + 0.15 * lo` is non-commutative (order-dependent).
5. **Query Construction (`query_builder.py:19-167`):**
   - Correctly avoids raw JSON brackets and avoids injecting false-negative hazard phrases for clean offices or `None` booleans.
   - Weakened by hardcoded numeric thresholds (`FIND-12`) decoupled from `PolicyVersion`.
6. **Prompt Grounding & RAG Influence (`risk_engine.py:151-339`):**
   - **Critical architectural truth:** RAG does **not** drive any underwriting decision. Deterministic Python evaluates all 19 clauses first; RAG supplies retrieved clauses for `retrieved_evidence` and context for the LLM's `executive_summary`.

### 3. Ranked RAG Improvement Roadmap
1. **(P0)** Fix `embed_queries()` to pass `task_type="RETRIEVAL_QUERY"` (`FIND-01`).
2. **(P1)** Enable Hybrid BM25 + Dense RRF for `client_documents` (`FIND-08`).
3. **(P1)** Pass `as_of_date` from `risk_engine.py`, eliminate post-filter candidate loss, and make multi-query RRF commutative (`FIND-07`).
4. **(P2)** Inject `PolicyConfigState` into `build_targeted_queries()` (`FIND-12`) and cache `_BM25Index` by collection mutation version.
5. **(P2)** Fix mid-loop oversized paragraph splitting and word-boundary overlap in `chunk_client_text_with_metadata()` (`FIND-13c`).

---

## PART E — LANGCHAIN COMPLIANCE REPORT

| LangChain Component | Synopsis / Docs Claim | Actually Used in Code? | Exact Code Evidence |
|---|---|---|---|
| `ChatNVIDIA` (`langchain-nvidia-ai-endpoints`) | Primary + fallback LLM orchestration | **YES** | `llm_client.py:253, 261` |
| `GoogleGenerativeAIEmbeddings` (`langchain-google-genai`) | Vector embeddings | **YES** | `vector_store.py:278, 280` |
| `SystemMessage` / `HumanMessage` (`langchain-core`) | Message separation | **YES** | `llm_client.py:14, 189, 212` |
| `UsageMetadataCallbackHandler` (`langchain-core`) | Token telemetry | **DEAD CODE** | `llm_client.py:13, 193` — only inside `if not hasattr(nvidia_llm, "invoke")` branch which is never entered for `ChatNVIDIA` |
| `.with_structured_output()` | Pydantic structured output via LangChain | **DEAD CODE (prod)** | `llm_client.py:187-199` — bypassed for `ChatNVIDIA` due to NIM `nvext.guided_json` HTTP 400; production uses raw `nvidia_llm.invoke()` + manual JSON prompt + `model_validate_json()` (`lines 204-220`) |
| `langchain-chroma` / `BaseRetriever` | Vector DB retriever abstraction | **NO** | Direct `chromadb.PersistentClient` (`vector_store.py:12, 259`); `langchain-chroma` is not even in `requirements.txt` (contradicts `.agents/rules/01-architecture.md:19`) |
| LCEL (`\|`), `ChatPromptTemplate`, OutputParsers, Agents | LangChain orchestration pipeline | **NO** | All prompting, retrieval, JSON parsing, and fallback loops are custom Python |
| `langsmith.traceable` | Observability | **YES** | `vector_store.py:409, 657`, `llm_client.py:225`, `risk_engine.py:208` |

**Honest Verdict:** The repository uses LangChain **only as a thin provider SDK wrapper** (`ChatNVIDIA`, `GoogleGenerativeAIEmbeddings`, message classes) plus LangSmith decorators—not as an orchestration framework. An examiner inspecting `risk_engine.py` and `llm_client.py` will immediately notice that LCEL chains, LangChain Retrievers, and `with_structured_output()` are absent on the live production path.

---

## PART F — EVALUATION CREDIBILITY REPORT

| # | Metric | Current Reported Value (`evaluation_report.md` / `README.md`) | What Was Actually Measured | Validity Verdict |
|---|---|---|---|---|
| 1 | **Deterministic Rule Engine Accuracy** | `100%` Dev (10/10), `100%` Holdout (12/12); Breach F1 `0.824` Dev / `0.846` Holdout | Pure Python deterministic rules on 22 synthetic JSON profiles | **VALID (with small-sample caveat):** 12 holdout cases (`0` IAR, only `1` Low, `1` Moderate) is statistically narrow; `README.md` omits Breach F1 (`0.846`). |
| 2 | **Global Guideline Retrieval (`global_indian_pc_rules`)** | Live Hybrid Holdout: `P@3=0.389`, `R@3=0.556`, `MRR=0.556`; Dev: `P@3=0.567`, `R@3=0.567`, `MRR=0.683` | Real Gemini embeddings + BM25 RRF (`--live` run on 2026-12-09) | **VALID (reveals weakness):** Note avg relevant clauses = `2.08` (ceiling `P@3 ≈ 0.694`), and scores are depressed by `FIND-01` (`RETRIEVAL_DOCUMENT` query bug). |
| 3 | **Client-Document Retrieval (`client_documents`)** | Not reported | **Never evaluated** (`client_evidence_snippets=[]` at `run_evaluation.py:179`) | **UNVERIFIED / MISSING** |
| 4 | **LLM Structured-Output Schema Validity** | `100.0%` | Validating a Python-constructed `IndianRiskBrief` against itself (`run_evaluation.py:190`) | **MISLEADING:** Zero real LLM JSON responses were parsed. |
| 5 | **Evidence-Grounding Accuracy** | Not separately measured | Only checks that `retrieved_evidence` attaches excerpts | **UNVERIFIED** |
| 6 | **Unsupported-Claim / Hallucination Rate** | `0.0%` | Only checks whether hardcoded `"CL-99.9"` was stripped from a fake string (`run_evaluation.py:194`) | **MISLEADING:** Does not test real LLM hallucinations or lowercase/unmatched clause IDs (`FIND-09`). |
| 7 | **End-to-End RAG+LLM Decision Accuracy** | Claimed via `100%` Holdout Accuracy | Deterministic engine only (LLM cannot affect verdict) | **LIMITED:** Accurate for the hybrid system's final output because deterministic guards lock the verdict, but must not be framed as LLM/RAG reasoning accuracy. |
| 8 | **End-to-End Execution Latency (`<20s` SLA)** | `p95 = 1,242.5 ms` (`~1.24s`) | Deterministic engine + Gemini embeddings only (**zero LLM call**) | **MISLEADING:** Excludes NVIDIA NIM inference latency. Live runs with prior LLMs took `15s–66s`; current timeout budget allows up to `60s`. |

---

## PART G — DOMAIN-BY-DOMAIN FINDINGS (SECURITY, DB, BACKEND, FRONTEND, DEPLOYMENT)

### 1. Security & RBAC
- **Verified Strengths:** Production fail-fast (`config.py:126-148`), immediate JWT revocation on `is_terminated`/deleted user (`auth/security.py:74-79`), strict `(underwriter_id, client_id)` tenant isolation (`get_owned_client`), Admin-only client CRUD & `import-json`, 10 MB streaming upload cap (`413`), `%PDF-` magic-byte check, base64 image regex on avatar upload (`schemas/auth.py:99-109`), Support Force-Close & 3-active-ticket cap (`support.py:193-248`).
- **Confirmed Gaps:**
  - `X-Forwarded-For` spoofable login rate limiter (`auth.py:30-34`, **`FIND-05`**).
  - Un-locked `_lead_hits` dict in `leads.py:28-42` + unbounded IP map growth in both `auth.py` and `leads.py`.
  - JWT stored in `sessionStorage` (`frontend/src/api/client.ts:48, 58`) — better than `localStorage`, but still readable by any XSS payload (acceptable for mini-project; `HttpOnly` cookie is production standard).
  - Unauthenticated `/health` exposes internal model IDs and collection sizes (`main.py:141-157`).

### 2. Database & Migrations
- **Verified Strengths:** WAL mode + `PRAGMA foreign_keys=ON` + `busy_timeout=5000` (`database.py:21-28`); Alembic `0001`–`0006` verified cleanly on fresh DB (`test_alembic_fresh_db_migration` passed).
- **Confirmed Gaps:**
  - Dual schema-management paths: `seeder.py:36-77` runs `Base.metadata.create_all()` + raw `ALTER TABLE` alongside Alembic `0001`–`0006` (risk of future migration drift).
  - `delete_user()` overwrites historical `AssessmentAudit.underwriter_id` and deletes `WalletLedger` (`FIND-11`).
  - `WalletLedger` duplicate-credit guard (`clients.py:1426-1434`) uses unindexed `WalletLedger.reason.ilike(f"%File #{client.file_id}%")` instead of a unique `(user_id, client_id)` constraint.
  - Non-atomic `MAX(ticket_number) + 1` (`support.py:128-131`, `FIND-13e`).

### 3. Backend Layering & Performance
- **Monolithic Routers:** `clients.py` (**1,510 lines**) and `admin.py` (**976 lines**) mix HTTP routing, SQL queries, wallet ledger arithmetic, analytics aggregation, and `.docx` XML parsing directly in router handlers instead of service modules.
- **Write-on-GET:** `GET /api/clients/wallet/me` (`clients.py:565-567`) mutates `users.wallet_balance_inr` and commits inside a GET request (`FIND-13a`); `deduct_underwriter_wallet` (`admin.py:646, 661`) double-commits.
- **Full-Table Scans in Python:** `get_admin_profile_stats()` (`admin.py:697-702`) loads all `UnderwriterSubmission`, `Client`, and `User` rows into memory for Python loops; `list_portfolio_breaches()` (`clients.py:631-636`) loads all historical `AssessmentAudit` rows (including full `brief_json` blobs) just to pick the latest per client.
- **Duplicate Conversion Bug:** `convert_lead_to_client()` (`leads.py:123-168`) allows converting an `ONBOARDED` lead repeatedly (`FIND-13b`).

### 4. Frontend Quality & Contracts
- **Verified Strengths:** `npx tsc --noEmit` passes with `0` errors; role-based lazy bundle splitting (`App.tsx:8-11`); global `401` auto-logout handler (`AuthContext.tsx:24-27`).
- **Confirmed Gaps:**
  - **`AdminPortal.tsx:45-53` `CLAUSE_PARAM_KEYS` mismatch (`FIND-04`):** Causes `422` errors when editing parameters on `CL-2.1`, `CL-2.2`, `CL-5.1`, `CL-7.1`.
  - **Zero Frontend Tests & Zero Linter:** `frontend/package.json` has no `vitest`, `@testing-library/react`, `playwright`, or `eslint`.
  - **Monolithic Pages & Refetch Overhead:** `UnderwriterWorkbench.tsx` (1,403 lines) and `AdminPortal.tsx` (938 lines) hold large state trees; `AdminPortal.tsx` refetches all admin datasets across mutations.
  - **Dead Code:** `frontend/src/components/ProjectsOverview.tsx` (88 lines) is never imported anywhere.
  - **Illustrative Demo Numbers:** `LandingPage.tsx` uses hardcoded illustrative track-record stats (explicitly labeled illustrative in UI).

### 5. Deployment & DevOps
- **Verified Strengths:** `docker-compose.yml` mounts SQLite at `/app/db/omni_risk.db` (no longer masking `/app/data`), defines `/health/ready` healthcheck, and `.github/workflows/ci.yml` verifies fresh Alembic migration + pytest + offline eval + frontend `tsc` & `vite build`.
- **Confirmed Gaps:**
  - `langsmith` missing from `backend/requirements.txt` (`FIND-13f`).
  - `Dockerfile.backend` installs test/audit tools (`pytest`, `pip-audit`) in runtime image and runs as `root`.
  - SQLite + in-memory rate limiters + process-local `_ACTIVE_CONFIG` lock the backend to **single-worker deployment** (`uvicorn --workers 1`).

---

## PART H — PRIORITIZED REMEDIATION ROADMAP

| Priority | Item (Finding IDs) | Affected Files | Dependencies | Expected Result | Regression Test |
|---|---|---|---|---|---|
| **P0** | **1. Fix Query Embedding Task Type (`FIND-01`)** | `backend/app/services/vector_store.py` | None | Queries use `RETRIEVAL_QUERY`; higher dense `P@3`/`R@3`/`MRR`. | Assert `embed_documents(..., task_type="RETRIEVAL_QUERY")` on search. |
| **P0** | **2. Bound LLM Timeout `<16s` & Shrink Draft Schema (`FIND-03`)** | `backend/app/config.py`, `llm_client.py`, `risk_engine.py` | None | Cuts output tokens ~70%, eliminates 60s worst-case hang, meets `<20s` SLA. | Assert failover respects `<16s` wall-clock cap. |
| **P0** | **3. Separate Deterministic vs. Live E2E Eval Metrics (`FIND-02`)** | `backend/scripts/run_evaluation.py`, `README.md`, `Docs/evaluation_report.md` | #1, #2 | Honest reporting of deterministic vs. live E2E LLM latency & schema validity. | Assert report separates `det_rag_p95_ms` and `e2e_llm_p95_ms`. |
| **P1** | **4. Fix `AdminPortal.tsx` `CLAUSE_PARAM_KEYS` (`FIND-04`)** | `frontend/src/pages/AdminPortal.tsx` | None | Eliminates `422` errors when editing clauses in Admin UI; exposes all 11 configurable clauses. | Contract test matching UI keys to `CLAUSE_PARAM_MAP`. |
| **P1** | **5. Harden Login Rate Limiter (`FIND-05`)** | `backend/app/routers/auth.py`, `leads.py` | None | Stops `X-Forwarded-For` bypass, adds lock & eviction. | Assert `429` despite rotating `X-Forwarded-For` headers. |
| **P1** | **6. Fix Split-Brain Admin Clause Commit (`FIND-06`)** | `backend/app/routers/admin.py` | None | ChromaDB upsert succeeds before SQLite `PolicyVersion` commits. | Assert `PolicyVersion` unchanged when embedding fails. |
| **P1** | **7. Hybrid Client Retrieval + Global Filter/RRF Fixes (`FIND-07`, `FIND-08`)** | `backend/app/services/vector_store.py`, `risk_engine.py` | #1 | Both namespaces run Hybrid BM25+Dense; `as_of_date` active; commutative RRF. | Assert query-order invariance & exact NOC lexical recall. |
| **P1** | **8. Fix Narrative Guardrails & JSON Extractor (`FIND-09`, `FIND-10`)** | `backend/app/services/risk_engine.py`, `llm_client.py` | None | Case-insensitive citation stripping, `CL-ADM-*` coverage, safe contradiction replacement, robust JSON extraction. | Test lowercase `cl-99.9`, `CL-ADM-9.9`, and noisy `{` prefix. |
| **P1** | **9. Preserve Audit Attribution on User Termination (`FIND-11`)** | `backend/app/routers/admin.py`, `models.py` | None | Historical assessments & wallet ledgers keep original underwriter attribution. | Assert `AssessmentAudit` actor preserved after deactivation. |
| **P2** | **10. Policy-Aware Query Builder, Chunking & Router Hygiene (`FIND-12`, `FIND-13a–g`)** | `query_builder.py`, `vector_store.py`, `clients.py`, `leads.py`, `support.py`, `requirements.txt`, `frontend/` | #4, #7 | Dynamic query thresholds, no write-on-GET, double-convert guard, `langsmith` pinned, Vitest added, `ProjectsOverview.tsx` removed. | Unit tests for dynamic query builder, lead double-convert `409`, and Vitest smoke suite. |
| **P3** | **11. Container & Endpoint Polish (`FIND-13h`)** | `Dockerfile.backend`, `main.py` | None | Non-root container without `pytest`, minimal unauthenticated `/health`. | Docker build + `whoami != root` check. |

---

## PART I — FINAL VERDICT: DIRECT ANSWERS TO THE 8 EXAMINER QUESTIONS

1. **Does Omni-Risk genuinely fulfill the VTU Mini-Project Synopsis?**
   - **Substantially yes (with 3 caveats to address before viva):** It delivers normalized JSON ingestion, a modular ChromaDB vector manual covering all 4 pillars (roof age, fire safety, flood/seismic, loss thresholds), Pydantic v2 zero-drift schemas, a polished Web UI + Swagger `/docs`, and deterministic `>85%` accuracy. The 3 caveats are: (a) LangChain is used only as a provider wrapper rather than an LCEL/Retriever pipeline, (b) live E2E `<20s` latency is unbenchmarked and can exceed 20s under failover, and (c) prose-only manual edits do not alter deterministic verdicts unless structured parameters are updated.
2. **Is the `100%` holdout accuracy real or inflated?**
   - **Real for the deterministic rule engine on the 12 holdout cases, NOT an LLM/RAG accuracy score.** Holdout labels were not tampered with and case IDs are not hardcoded, but the sample is small (12 cases, 0 IAR) and breach F1 is `0.846` (not `100%`). Present it honestly as **deterministic engine accuracy (12/12)** alongside **breach F1 (0.846)**.
3. **Is the `<20s` execution SLA actually proven?**
   - **No — currently UNVERIFIED for live E2E.** The `1.24s p95` in `Docs/evaluation_report.md` excludes the LLM call. Fixing `FIND-03` (shrinking `_LLMIndianRiskDraft` to `executive_summary` only and lowering timeout to `8s`+`8s`) is required to enforce `<20s` reliably in live runs.
4. **Does the RAG pipeline actually work cleanly?**
   - **Partially.** Dual-namespace tenant isolation (`client_id`) and BM25 acronym tokenization work well, but `FIND-01` (`RETRIEVAL_DOCUMENT` used for queries) and `FIND-08` (dense-only client docs) measurably degrade retrieval quality (`Holdout P@3 = 0.389`, `R@3 = 0.556`).
5. **Can Admin policy updates truly take effect without modifying Python code?**
   - **Partially.** Structured numeric parameter updates on the 11 clauses in `CLAUSE_PARAM_MAP` work dynamically via `PolicyVersion` (verified by `test_zero_code_dynamic_policy_update_sensitivity`), but `AdminPortal.tsx` has a key mismatch (`FIND-04`) breaking 4 clauses in the UI, and free-text `.docx`/`.pdf` prose changes only update RAG context—not deterministic verdicts.
6. **Is multi-tenant isolation and RBAC production-sound?**
   - **Strong on core tenant boundaries, with 1 major security gap:** Cross-underwriter client/vector access, Admin-only client creation & JSON import, Support Force-Close, and immediate JWT revocation on termination all pass automated tests. Fix `X-Forwarded-For` rate-limit spoofing (`FIND-05`) and `delete_user` audit overwriting (`FIND-11`).
7. **Are the 50 passing tests sufficient proof of reliability?**
   - **Good backend regression baseline, zero frontend coverage.** All 50 pytest tests passed in isolation during this audit, but LLM and embedding calls are mocked in unit tests, and the React frontend has **0 automated tests**.
8. **Is the repository ready for VTU demo / viva right now?**
   - **Ready for a controlled live demo, NOT yet bulletproof against a hostile technical examiner.** Fixing the top 4 quick wins (`FIND-01` query task type, `FIND-03` LLM schema/timeout shrink, `FIND-04` `AdminPortal.tsx` param keys, and `FIND-02` honest eval labeling) takes minimal code and eliminates every major "gotcha" an examiner could exploit.
