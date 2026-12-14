# OMNI-RISK — FINAL REMEDIATION AUDIT REPORT

- **Date:** 2026-12-14
- **Baseline Commit:** `d5f43ad` (`main`)
- **Remediation Branch:** `remediation/phase-1`
- **Authoritative Sources:** `Docs/Mini-Project-ps-synopsis.pdf`, `Docs/Omni Risk — Project & Domain Guide.pdf`, `Docs/COMPREHENSIVE_TECHNICAL_AUDIT.md`, `Docs/REMEDIATION_BASELINE.md`
- **Live External API Execution:** **NOT EXECUTED** (zero paid/live external LLM or Gemini embedding calls made without explicit authorization).

---

## 1. Findings Resolution Matrix (`FIND-01` – `FIND-13h`)

| Finding ID | Severity | Status | Changed Files | Implementation & Verification Summary |
|---|---|---|---|---|
| **`FIND-01`** | P0 | **Fixed** | `backend/app/services/vector_store.py`, `backend/tests/test_phase1a_rag.py` | Added `embed_queries()` using `task_type="RETRIEVAL_QUERY"` for search while keeping `embed_texts()` on `RETRIEVAL_DOCUMENT` for ingestion. Verified by `test_document_vs_query_embedding_task_types_and_batching`. |
| **`FIND-02`** | P0 | **Partially Fixed** *(Harness Fixed; Live E2E Run Pending Auth)* | `backend/scripts/run_evaluation.py`, `data/eval/holdout_cases.json`, `backend/tests/test_phase4_eval_sla.py` | Rewrote evaluation harness to invoke real `run_client_risk_assessment()`, separate all 10 evaluation layers, expand holdout to 16 disjoint cases (including incomplete Malnad `HOLD-14`), and never substitute mock output on live failure. Offline-mock verified; `--mode live-e2e` pending authorization. |
| **`FIND-03`** | P0 | **Partially Fixed** *(Code Enforced; Live E2E Timing Pending Auth)* | `backend/app/config.py`, `backend/app/services/llm_client.py`, `backend/app/services/risk_engine.py`, `backend/app/routers/clients.py`, `backend/tests/test_phase4_eval_sla.py` | Replaced independent `2 × 30s` timeouts with one shared `ASSESSMENT_SLA_BUDGET_SECONDS=18.0` wall-clock deadline (`60%` primary / remaining fallback), compact `_LLMNarrativeDraft`, and `HTTP 504` on expiry. Verified in unit/API tests; live NIM latency pending authorized run. |
| **`FIND-04`** | P1 | **Fixed** | `backend/app/services/underwriting/rule_registry.py`, `backend/app/routers/admin.py`, `frontend/src/api/client.ts`, `frontend/src/types/omniRisk.ts`, `frontend/src/pages/AdminPortal.tsx`, `backend/tests/test_phase1b_admin_policy.py` | Added `/api/admin/guidelines/param-schema` and synced `AdminPortal.tsx` 1:1 with `CLAUSE_PARAM_MAP`. All 19 clauses validated end-to-end with zero `422` contract mismatches. |
| **`FIND-05`** | P1 | **Fixed** | `backend/app/config.py`, `backend/app/routers/auth.py`, `backend/tests/test_phase1c_security_audit.py` | Keyed login rate limiting on `request.client.host` by default (`TRUST_PROXY_HEADERS=false`), added bounded bucket eviction and account-enumeration protection. Verified spoofed `X-Forwarded-For` cannot bypass `429`. |
| **`FIND-06`** | P1 | **Fixed** | `backend/app/services/policy_lifecycle.py`, `backend/app/models.py`, `backend/app/routers/admin.py`, `backend/app/services/seeder.py`, `backend/alembic/versions/0008_policy_version_staging.py`, `backend/tests/test_phase2_policy_consistency.py` | Established SQLite as authoritative source of truth with staged `STAGING -> INDEXED -> ACTIVE` lifecycle, explicit rollback, divergence reconciliation, idempotency keys, and an in-process write lock. Failure-injection tests verify zero split-brain activation. |
| **`FIND-07`** | P1 | **Fixed** | `backend/app/services/vector_store.py`, `backend/app/services/risk_engine.py`, `backend/tests/test_phase1a_rag.py` | Passed `as_of_date`, active policy version, and product eligibility filters into `query_global_rules()` with bounded candidate backfill and order-invariant commutative RRF. |
| **`FIND-08`** | P1 | **Fixed** | `backend/app/services/vector_store.py`, `backend/tests/test_phase1a_rag.py` | Upgraded `query_client_documents()` to genuine Hybrid BM25 + Dense RRF strictly scoped by `client_id` (not emergency-only fallback). Verified tenant isolation and exact-identifier recall. |
| **`FIND-09`** | P1 | **Fixed** | `backend/app/services/risk_engine.py`, `backend/tests/test_phase3_llm_reliability.py` | Replaced case-sensitive citation stripping with case-insensitive `CL-[A-Z0-9-]+(?:\.[A-Z0-9-]+)+` sanitization; replaced contradictory LLM summaries with deterministic reconciled narratives instead of prepending warnings over false `"Low Risk"` prose. |
| **`FIND-10`** | P1 | **Fixed** | `backend/app/services/llm_client.py`, `backend/app/services/pdf_parser.py`, `backend/tests/test_phase3_llm_reliability.py` | Replaced naive first-`{` scanning with fenced-JSON + `json.JSONDecoder().raw_decode()` scanning + strict Pydantic v2 validation across valid, fenced, noisy, truncated, missing-field, and invalid-enum outputs. |
| **`FIND-11`** | P1 | **Fixed** | `backend/app/models.py`, `backend/app/routers/admin.py`, `backend/app/routers/clients.py`, `backend/app/services/risk_engine.py`, `backend/alembic/versions/0007_audit_actor_attribution.py`, `backend/tests/test_phase1c_security_audit.py` | Added immutable `actor_email_snapshot`, `actor_name_snapshot`, and `actor_role_snapshot` on `assessment_audits` so historical audit attribution survives user deletion cleanly. |
| **`FIND-12`** | P2 | **Fixed** | `backend/app/services/query_builder.py`, `backend/app/services/risk_engine.py`, `backend/tests/test_phase1a_rag.py` | Removed hardcoded underwriting thresholds from `query_builder.py`; queries now read active thresholds dynamically from `PolicyConfigState` / `rule_registry.py`. |
| **`FIND-13a`–`13h`** | P2/P3 | **Open (Deferred Backlog)** | — | Out of scope of Phases 1–4 remediation: `clients.py` GET wallet sync write (`13a`), `leads.py` double-convert `409` (`13b`), `vector_store.py` mid-loop chunk split (`13c`), `rule_registry.py` silent bootstrap catch (`13d`), `support.py` concurrent ticket number retry (`13e`), explicit `langsmith` pin in `requirements.txt` (`13f`), orphaned `ProjectsOverview.tsx` & frontend unit test runner (`13g`), non-root `USER` in `Dockerfile.backend` (`13h`). |

---

## 2. Tests Executed & Results

| Check | Command | Baseline (`d5f43ad`) | Final (`remediation/phase-1`) | Status |
|---|---|---:|---:|---|
| **Backend Full Suite** | `pytest backend/tests -v -p no:cacheprovider` | 50 passed, 0 failed | **75 passed, 0 failed** (6 Starlette deprecation warnings, `67.48s`) | **PASS** |
| **Phase 1A–4 Targeted Suites** | `test_phase1a_rag.py`, `test_phase1b_admin_policy.py`, `test_phase1c_security_audit.py`, `test_phase2_policy_consistency.py`, `test_phase3_llm_reliability.py`, `test_phase4_eval_sla.py` | N/A | **25 new tests, 25 passed, 0 failed** | **PASS** |
| **Frontend TypeScript Check** | `cd frontend && npx tsc --noEmit` | 0 errors | **0 errors** | **PASS** |
| **Frontend Production Build** | `cd frontend && npm run build` | Passed | **Built in 17.75s** (`0` errors) | **PASS** |
| **Frontend Unit Tests / ESLint** | Checked `frontend/package.json` | Not configured | **Not configured** (`dev`, `build`, `preview` scripts only) | **N/A (Not Configured)** |
| **Alembic Fresh DB Upgrade** | `alembic -c backend/alembic.ini upgrade head` on empty SQLite | `0006_client_leads` | **`0008_policy_version_staging (head)`** (`RC=0`) | **PASS** |
| **Offline-Mock 10-Layer Eval** | `python backend/scripts/run_evaluation.py --mode offline-mock` | Simulated brief only (12 holdout) | **Real pipeline, 16 disjoint holdout cases, 0 errors** | **PASS (`MOCK_LLM`)** |
| **Live E2E LLM Evaluation** | `python backend/scripts/run_evaluation.py --mode live-e2e` | Not executed | **Not executed (pending explicit API authorization)** | **PENDING** |

---

## 3. Before vs. After Metrics

| Metric | Baseline (`d5f43ad`) | Final (`remediation/phase-1`) | Notes |
|---|---|---|---|
| **Backend Automated Tests** | `50 passed` | **`75 passed` (+25)** | Covers RAG, Admin policy schema, security/rate-limiting, staged consistency, LLM guardrails, SLA deadlines |
| **Holdout Dataset Size & Overlap** | 12 cases (unverified disjointness) | **16 cases, 0 dev/holdout overlaps** | Verified disjoint across `case_id`, `name`, and `gstin`; Malnad (`HOLD-14`) preserved incomplete |
| **Holdout Deterministic Accuracy** | `100.0% (12/12)` | **`93.75% (15/16)`** | Genuine untouched labels; `HOLD-15` diverged; exceeds `>85%` VTU synopsis target |
| **Holdout Breach Detection F1** | `0.846` | **`0.8824`** | Improved on expanded 16-case holdout |
| **Holdout Offline Guideline Retrieval (`P@3 / R@3 / MRR`)** | `0.333 / 0.500 / 0.542` | **`0.4792 / 0.6146 / 0.6615`** | Improved via Phase 1A filtering, backfill, and commutative RRF (`offline-mock`) |
| **Client-Document Tenant-Isolated Hit Rate** | Not measured | **`100.0%`** | Hybrid BM25 + Dense RRF strictly scoped by `client_id` |
| **Unsupported-Claim / Contradiction Leakage** | `0.0%` (simulated) | **`0.0%` (real pipeline + `MOCK_LLM`)** | Blocks lowercase/prefixed hallucinations (`cl-99.9`, `CL-ADM-9.9`) & replaces contradicted narratives |
| **E2E SLA Budget / Timeout Handling** | `60s` (`2 × 30s`), no shared deadline | **`18.0s` shared deadline -> `HTTP 504`** | Local `offline-mock` latency: `p50=40.53ms`, `p95=53.69ms`, `p99=58.00ms`; live NIM timing pending |

---

## 4. Security & Reliability Assessment

- **Verified Controls:**
  - Strict RBAC (`ADMIN` vs `UNDERWRITER`): Admin-only client CRUD, JSON import (`403` for underwriters), rulebook `.docx`/`.pdf` upload (`413` over 10 MB, `422` for `.md`), policy activation/rollback, user management, wallet deductions, and support ticket Force Close (`403` on non-admin reopen + 3-active-ticket cap).
  - Rate Limiting & Anti-Enumeration: Login rate limiting keyed on `request.client.host` (ignores spoofed `X-Forwarded-For` unless `TRUST_PROXY_HEADERS=true`), bounded memory eviction, and uniform login failure responses.
  - Multi-Tenant Isolation: SQLite queries scoped by `underwriter_id`; ChromaDB `client_documents` strictly filtered by `client_id`.
  - Prompt Injection & Output Grounding: Untrusted document/applicant data wrapped in `<untrusted_applicant_data>` with delimiter/injection neutralization; deterministic engine remains sole authority over risk tier, product, deductible, and breaches.
  - Database & Vector-Store Integrity: Alembic `0001..0008` upgrades cleanly on fresh DBs; staged policy activation prevents SQLite/ChromaDB split-brain; historical actor attribution is immutable on user deletion.
  - Container Config: `docker-compose.yml` mounts SQLite at `/app/db/omni_risk.db` (does not mask `/app/data` seed manuals/PDFs).
- **Remaining Security & Reliability Considerations:**
  - In-memory `threading.Lock` rate limiters and policy-write locks require single-process deployment (use Redis + PostgreSQL for multi-replica scaling).
  - `Dockerfile.backend` runs as `root` (`FIND-13h`, deferred P3).
  - `/health` exposes basic service metadata; `/health/ready` checks DB/Chroma readiness.

---

## 5. VTU Synopsis Compliance Matrix

| Synopsis Requirement (`Docs/Mini-Project-ps-synopsis.pdf`) | Status | Evidence |
|---|---|---|
| Normalized JSON applicant risk profile ingestion | **Verified** | `POST /api/clients/import-json` (Admin-only) + `test_ingestion.py` |
| Modular vector database with Indian Commercial P&C guidelines | **Verified** | Dual-namespace ChromaDB (`global_indian_pc_rules` + `client_documents`), `test_phase1a_rag.py` |
| Dynamic retrieval across 4 pillars (roof age, fire safety, flood zones, loss thresholds) | **Verified** | `query_builder.py` + `vector_store.py` + `indian_commercial_pc_manual.md` |
| LangChain orchestration grounding LLM in retrieved guidelines | **Partially Verified** | Uses LangChain `ChatNVIDIA`, `GoogleGenerativeAIEmbeddings`, `SystemMessage`/`HumanMessage`, `UsageMetadataCallbackHandler`, LangSmith `@traceable` orchestrated in explicit Python functions (not LCEL chains); live NIM E2E run pending authorization |
| Pydantic-validated structured output (`IndianRiskBrief`) | **Verified** | `backend/app/schemas/risk_brief.py` + `test_phase3_llm_reliability.py` (`100%` schema validity) |
| `>85%` decision accuracy across diverse commercial scenarios | **Verified** | **93.75% (`15/16`)** on disjoint holdout, **100.0% (`10/10`)** on dev (`data/eval/holdout_cases.json`) |
| Complete end-to-end execution `<20s` | **Partially Verified** | Shared `18.0s` deadline + `HTTP 504` enforced in code (`test_phase4_eval_sla.py`); live NVIDIA NIM + Gemini E2E latency **not yet measured** (pending authorized `--mode live-e2e` run) |
| Guideline updates without modifying source code | **Verified** | Dynamic `PolicyParameters` registry + staged activation (`test_phase1b_admin_policy.py`, `test_phase2_policy_consistency.py`) |

---

## 6. Deployment Readiness, Migrations & Environment Variables

### Database Migrations Required
- `0007_audit_actor_attribution.py` — Adds immutable `actor_email_snapshot`, `actor_name_snapshot`, `actor_role_snapshot` columns to `assessment_audits`.
- `0008_policy_version_staging.py` — Adds staged activation (`status`, `vector_status`, `clauses_json`, `idempotency_key`, `activated_at`, `rolled_back_from_id`) to `policy_versions`.
- Run: `alembic -c backend/alembic.ini upgrade head`.

### Environment Variables Added / Updated (`.env.example`)
- `ASSESSMENT_SLA_BUDGET_SECONDS=18.0` (new; shared wall-clock budget for assessment requests).
- `TRUST_PROXY_HEADERS=false` (new; set `true` only behind a trusted reverse proxy such as Render/Nginx).

### Manual Deployment Steps
1. Configure `.env` with strong `JWT_SECRET_KEY` (`>=32` chars), `ENVIRONMENT=production`, `ENABLE_DEMO_SEED=false`, `VITE_ENABLE_DEMO_LOGIN=false`, valid `NVIDIA_API_KEY`, and `GEMINI_API_KEY`.
2. Run `alembic -c backend/alembic.ini upgrade head`.
3. If upgrading an existing ChromaDB collection from pre-Phase 1A embeddings, re-index once (`POST /api/admin/policy-versions/reconcile` or `ingest_guidelines.py --reset`) so active policy metadata tags match `0008_policy_version_staging`.
4. Before claiming live `<20s` SLA in viva/production sign-off, execute an authorized `python backend/scripts/run_evaluation.py --mode live-e2e` run and archive the output.

### Deployment Readiness Verdict
**Ready for Single-Instance Demo / Staging Deployment** (with all 75 backend tests, Alembic `0001..0008`, and frontend production build passing). **Pending Live E2E Benchmark Sign-Off** before claiming live `<20s` NVIDIA NIM latency compliance.
