# Omni Risk — Indian Commercial P&C Pre-Underwriting Risk Triage Copilot

> **VTU Mini Project (Batch A13 — Dept. of CS&E, JNNCE Shivamogga)**  
> *"Automated Property and Casualty Risk Assessment and Profile Summarization using Retrieval-Augmented Generation (RAG)"*  
> **Team:** Anagha K G (`4JN24CS009`), B S Nithya (`4JN24CS024`), Jeevan Kumar A (`4JN24CS062`), Karthik Kumar M (`4JN24CS065`)  
> **Guide:** Dr. Benakappa S M (Associate Professor, Dept. of CS&E)

Omni Risk is an India-exclusive, multi-tenant Commercial Property & Casualty (P&C) pre-underwriting risk triage platform combining a **Deterministic 5-State Underwriting Engine**, **Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**, **LangChain Structured LLM Synthesis via NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`, with optional explicit fallback via `NVIDIA_FALLBACK_MODELS`)**, **FastAPI + Alembic**, and a **React + TypeScript (Tailwind CSS)** Public Landing Page, Underwriter Workbench, and Admin Governance Portal.

---

## End-to-End System Architecture

```mermaid
flowchart TB
    subgraph PUBLIC["Public Entry (React + Vite)"]
        LP["LandingPage + Contact the Team Form<br/>(Public Lead Capture -> POST /api/leads)"]
        LOGIN["Light-Surface Sign-In<br/>(JWT RBAC + Restricted Access)"]
    end

    subgraph UW_UI["Underwriter Workbench (Lazy Bundle)"]
        UW["Clients (15-Digit File ID Search)<br/>4-Step PDF/Skip Onboarding, Risk Triage,<br/>Submit (+₹1,000 Flat Credit + Stamp Overlay),<br/>Rework Queue, Support (3-Cap), Wallet,<br/>Analytics (Rule Eval & Breaches), Guidelines, Profile"]
    end

    subgraph ADM_UI["Admin Governance Portal (Lazy Bundle)"]
        ADM["Rulebook (.docx/.pdf Upload + Clause CRUD),<br/>New Client Leads Queue -> Convert & Assign,<br/>Clients & Assignments (15-Digit File ID + JSON Import),<br/>Submissions & Rechecks (Rework Deductions),<br/>Underwriters & Activity, Underwriter Wallets (Read-Only Ledger),<br/>Support (Force Close), Admin Profile Analytics"]
    end

    subgraph API["Layer 1 & 2: FastAPI REST Layer + PDF Hardening"]
        AUTH["JWT Auth & RBAC (ADMIN / UNDERWRITER)<br/>Rate Limiter + Revocation Check + X-Request-ID"]
        ING["PDF Hardening (10MB / 413, %PDF-, SHA-256, OCR check)<br/>Tri-State Parser + Admin JSON Profile Importer"]
    end

    subgraph CORE["Layer 3, 4 & 5: Deterministic Engine + Hybrid RAG + Guarded LLM"]
        DET["Deterministic 5-State Underwriting Engine<br/>(PASS | BREACH | UNKNOWN | N/A | INSUFFICIENT)<br/>Roof Age, Fire Safety, Flood/Seismic, Claims, IRDAI"]
        QB["Attribute-Driven Query Builder"]
        RAG["Dual-Namespace ChromaDB (Hybrid BM25 + Dense RRF)<br/>1. global_indian_pc_rules (CL-1.1..CL-7.4)<br/>2. client_documents (strict client_id filter)"]
        LLM["LangChain Structured LLM (NVIDIA NIM)<br/>Primary: nvidia/nemotron-3.5-lightning-30b-a3b<br/>Fallback: Optional (NVIDIA_FALLBACK_MODELS)<br/>Tracing: LangSmith"]
        GUARD["Multi-Axis Guardrails & Pydantic IndianRiskBrief<br/>Injection Fencing + Ungrounded Clause Stripping<br/>Zero Schema Drift"]
    end

    subgraph STORE["Persistence & Migrations"]
        DB[("SQLite (WAL + FKs + Alembic 0001..0008)<br/>users, clients (file_id), client_step_data,<br/>document_artifacts, policy_versions (staged),<br/>assessment_audits (immutable actor snapshot),<br/>binding_conditions, underwriter_submissions,<br/>wallet_ledger, support_tickets, client_leads")]
    end

    LP -->|POST /api/leads| AUTH
    LP --> LOGIN
    LOGIN --> AUTH
    UW --> AUTH
    ADM --> AUTH
    AUTH --> ING
    ING --> DB
    ING --> RAG

    UW -->|POST /assess or /what-if| DET
    DB -->|Active PolicyVersion + Step JSONs| DET
    DET --> QB
    QB --> RAG
    DET --> LLM
    RAG --> LLM
    LLM --> GUARD
    GUARD --> DB
    GUARD --> UW
    ADM -->|Convert Lead / Import JSON / Assign| DB
    ADM -->|Upload .docx/.pdf & Clause CRUD| RAG
```

---

## 6 Architectural Layers

1. **Layer 1 — JWT Auth, Strict RBAC & Security Controls**: Role-based access (`ADMIN` vs `UNDERWRITER`), strict `(underwriter_id, client_id)` tenant isolation, immediate JWT revocation (`401`) on deleted/terminated accounts, **Admin-only client creation, JSON import, editing, deletion, and assignment** with unique **15-digit numeric `File ID`s**, thread-safe sliding-window login/lead rate limiting (`429`) keyed on `request.client.host` (with opt-in `TRUST_PROXY_HEADERS=true` + `trusted_proxy_ips_set` for reverse proxies) + bounded `5,000`-bucket eviction + account enumeration protection, `150 KB` avatar payload cap (`413`), immutable historical actor attribution (`actor_email_snapshot`, `actor_name_snapshot`, `actor_role_snapshot`) on `assessment_audits`, production fail-fast guards (`ENVIRONMENT=production`, blocking weak `JWT_SECRET_KEY` and wildcard `*` in `ALLOWED_ORIGINS`, plus non-production weak-secret startup warnings), and `X-Request-ID` tracing.
2. **Layer 2 — Hardened 4-Step PDF Onboarding & Admin JSON Import**: Supports Admin-only normalized JSON ingestion (`POST /api/clients/import-json`) and per-step Underwriter PDF upload (`pypdf` + `pdfplumber` + flagged LLM fallback) with 10 MB size cap (`413 Payload Too Large` on both step PDFs and Admin rulebook `.docx`/`.pdf` uploads), `%PDF-` magic-byte validation, SHA-256 checksums, encrypted/scanned PDF rejection (`OCR_REQUIRED`), human extraction approval, and explicit `SKIP` flags.
3. **Layer 3 — Deterministic 5-State Underwriting Engine & Staged Policy Lifecycle**: Evaluates all 19 Indian P&C clauses (`CL-1.1`–`CL-7.4`) covering IRDAI product tiers (`BSUS`, `BLUS`, `SFSP`, `IAR`), 15%/10% underinsurance, roof age limits, State Fire NOC & sprinklers, CEA electrical audits, STFI floodplains, BIS IS 1893 Seismic Zones II–V, and 3-year claims thresholds using dynamic `PolicyVersion` parameters. SQLite is the authoritative source of truth; Admin policy edits use a staged lifecycle (`STAGING` -> ChromaDB vector indexing -> `ACTIVE`, with explicit rollback `/api/admin/policy-versions/{id}/rollback`, divergence reconciliation `/api/admin/policy-versions/reconcile`, and an in-process write lock) so partial failures never silently activate split-brain state. Clears obsolete `OPEN` binding conditions on re-assessment while preserving `EVIDENCE_SUBMITTED`, `VERIFIED`, and `WAIVED` audit records.
4. **Layer 4 — Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**: Uses explicit Gemini task types (`RETRIEVAL_DOCUMENT` on ingestion via `embed_texts`, `RETRIEVAL_QUERY` on search via `embed_queries`) with `models/gemini-embedding-001` and order-invariant Reciprocal Rank Fusion (`rrf_k = 10.0`) on **both** `global_indian_pc_rules` (with product, active policy version, and `as_of_date` effective-date filtering + bounded candidate backfill) and tenant-isolated `client_documents` (`where={"client_id": client_id}`). Query construction reads active thresholds dynamically from the authoritative policy registry (`query_builder.py`).
5. **Layer 5 — Guarded LLM Orchestration (LangChain Integrations + Explicit Python Pipeline)**: Uses LangChain model, embedding, message, and callback primitives (`ChatNVIDIA`, `GoogleGenerativeAIEmbeddings`, `SystemMessage`/`HumanMessage`, `UsageMetadataCallbackHandler`, LangSmith `@traceable`) orchestrated in explicit Python functions (not LCEL `|` pipe chains) for strict deterministic authority and shared `<20s` wall-clock SLA deadline enforcement (`ASSESSMENT_SLA_BUDGET_SECONDS=18.0`, returning `HTTP 504` on expiry). Wraps applicant content inside `<untrusted_applicant_data>` with prompt-injection sanitization, runs **NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b` via `https://integrate.api.nvidia.com/v1`, with optional explicit fallback via `NVIDIA_FALLBACK_MODELS` — empty by default so primary failures surface explicitly without silent fallback)**, validates JSON via fenced/balanced `JSONDecoder().raw_decode` + Pydantic v2, strips case-insensitive ungrounded clause citations (`CL-*`), and replaces contradictory narratives with deterministic summaries.
6. **Layer 6 — Persistent Operations, Lead Onboarding, Wallet, Support & React Workbench**:
   - **Public Landing Page & Lead Capture**: Prospective businesses submit inquiries via **Contact the Team** (`POST /api/leads`), triaged inside the Admin **New Client** queue and converted with one click into assigned 15-digit `File ID` workspaces.
   - **Underwriter Submissions, Rework Queue & Commission Wallet**: Completed 4-step assessed files can be submitted to Admin (`POST /api/clients/{id}/submit`), triggering a **`COMMISSION UPDATED` / `+₹1,000 Credited`** overlay (formal mode toggleable via `Ctrl + Shift + T`), automatic flat **`₹1,000/file`** `CREDIT` ledger persistence (duplicate-guarded), and an **Underwriter `Rework`** queue highlighting files returned by Admin (`ADMIN_RETURNED`).
   - **Admin Governance & Misuse Controls**: Admin manages the `.docx`/`.pdf` Rulebook (clause Add/Edit/Delete), Clients & Assignments, Submissions & Rechecks (with a Return-for-Rework modal supporting optional non-negative commission deductions capped at available balance), Underwriters & Activity (credentials, `Junior Underwriter` designation, Flag for Termination, Terminate), Underwriter Wallets (read-only commission ledger with live balances clamped at `₹0`; standalone deductions disabled), Support Tickets (Force Close), and Admin Profile Analytics + persistent circular avatars (compressed and capped at `150 KB` / `413`).
   - **Support Escalations**: Underwriters can maintain up to **3 active support tickets** (`ACTIVE: X/3`), close open tickets individually, and cannot reopen tickets Force-Closed by an Admin (`403`).

---

## Key REST API Endpoints (`http://localhost:8000/docs`)

| Category | Endpoints |
|---|---|
| **Auth & Health** | `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me/avatar`, `GET /health`, `GET /health/live`, `GET /health/ready` |
| **Public Leads & Admin Queue** | `POST /api/leads` (public), `GET /api/admin/leads`, `PATCH /api/admin/leads/{id}`, `POST /api/admin/leads/{id}/convert` |
| **Clients & Ingestion** | `GET /api/clients?q=<file_id>` (scoped), `POST/PATCH/DELETE /api/clients` (Admin), `POST /api/clients/import-json` (Admin), `POST /api/clients/{id}/steps/{1..4}/upload`, `/skip`, `/review`, `PATCH /steps/{n}` |
| **Assessment, Workflow & Reports** | `POST /api/clients/{id}/assess`, `POST /api/clients/{id}/what-if`, `GET /api/clients/{id}/assessments`, `/compare`, `GET/PATCH /api/clients/{id}/conditions`, `GET /api/clients/{id}/export-pdf` |
| **Submissions, Rework & Wallet** | `POST /api/clients/{id}/submit`, `GET /api/clients/submissions/me`, `GET /api/clients/rework`, `GET /api/clients/wallet/me`, `GET /api/clients/analytics/summary` |
| **Support Tickets** | `GET/POST /api/support/tickets` (3-active cap, Underwriter-only create), `POST /api/support/tickets/{id}/reply`, `PATCH /api/support/tickets/{id}` (Admin Force Close) |
| **Admin Governance** | `GET/POST/PUT/DELETE /api/admin/guidelines`, `POST /api/admin/guidelines/upload` (`.docx`/`.pdf`), `GET/POST/PATCH/DELETE /api/admin/users`, `/users/{id}/activity`, `GET /api/admin/wallets` (`>= ₹0` clamped), `POST /api/admin/wallets/{id}/deduct` (rework-only via `ADMIN_RETURNED` `submission_id`), `GET/PATCH /api/admin/submissions` (rework deduction support), `GET /api/admin/profile/stats` |

---

## 5 Seeded Indian MSME Demo Scenarios

| Scenario | IRDAI Tier | Expected Risk Tier | Key Underwriting Drivers |
|---|---|---|---|
| **Bengaluru IT Park Office** (`bengaluru_it_park`) | `BSUS` | **Low** | Group E, 6-yr RCC roof, valid KSFES Fire NOC, sprinklers operational, 0 claims |
| **Mysuru Rice Mill** (`mysuru_rice_mill`) | `BLUS` | **Moderate** | Group G-2, 18-yr Metal Sheet roof, Moderate STFI, 1 electrical claim (`₹8.5L`) |
| **Peenya Garment Unit** (`peenya_garment_unit`) | `BLUS` | **High (Conditional)** | Expired Fire NOC, 28-yr Asbestos roof (`CL-4.2`), no sprinklers, 2 claims, 20% underinsurance |
| **Ankleshwar Chemical Godown** (`ankleshwar_chemical_godown`) | `SFSP` | **Decline** | NBC Group J chemical godown, High STFI floodplain, no sprinklers, 38-yr Asbestos roof, 3 claims |
| **Malnad Spice Cold Storage** (`malnad_spice_cold_storage`) | `BLUS` | **High (Incomplete)** | Intentionally skips Steps 3 & 4 (`fire_noc_status=MISSING`, `claims_history=UNVERIFIED`, `insufficient_evidence=True`) |

---

## 10-Layer Evaluation Methodology & Verified Results

`backend/scripts/run_evaluation.py` invokes the real `run_client_risk_assessment()` pipeline on isolated SQLite + ChromaDB instances, strictly separating offline-mock runs (`--mode offline-mock`), live retrieval runs (`--mode live-retrieval-mock-llm`), and full live LLM runs (`--mode live-e2e`, which never substitutes mock output on failure).

| Evaluation Layer | Holdout Split (`n = 16`, Disjoint) | Dev Split (`n = 10`) | Mode / Status |
|---|---:|---:|---|
| **Deterministic Risk Tier Accuracy** | **93.75% (15/16)** | **100.0% (10/10)** | Verified (`>85%` synopsis target) |
| **Deterministic Breach F1** | **0.8824** | **0.8235** | Verified |
| **Guideline Retrieval P@3 / R@3 / MRR** | **0.4792 / 0.6146 / 0.6615** | **0.4333 / 0.3883 / 0.6667** | `offline-mock` (BM25 + offline hash) |
| **Client-Document Tenant-Isolated Hit Rate** | **100.0%** | **100.0%** | Verified |
| **Pydantic Validity / Citation Correctness / Unsupported Claims** | **100.0% / 100.0% / 0.0%** | **100.0% / 100.0% / 0.0%** | `MOCK_LLM` through Phase 3 guardrails |
| **Local Pipeline Latency (p50 / p95 / p99)** | **40.53ms / 53.69ms / 58.00ms** | **p95 107.60ms** | Local pipeline overhead only (`MOCK_LLM`) |
| **Live E2E LLM Latency (`<20s` SLA)** | **Pending Authorized Live Run** | **Pending Authorized Live Run** | Shared `18.0s` deadline + `HTTP 504` enforced in code |

### Known Limitations
- **Live E2E LLM Benchmark Pending:** `--mode live-e2e` against NVIDIA NIM + Gemini embeddings requires explicit API authorization and has not yet been measured on the 16-case holdout split; local `offline-mock` latency (`~54ms` p95) does not include upstream network/inference time.
- **Single-Process Locking & Rate Limiting:** Login/lead rate limiters and policy-write locks are in-memory (`threading.Lock`), suitable for single-instance deployment (SQLite + local ChromaDB). Multi-replica production deployment would require PostgreSQL, Redis rate limiting, and a shared vector service.
- **Frontend Automated Tests:** Frontend verification currently covers TypeScript strict typechecking (`tsc -b`) and Vite production bundling (`npm run build`); no standalone frontend unit-test runner (`vitest`) or ESLint script is configured.

---

## Local Setup & Running

### 1. Environment Configuration (NVIDIA NIM + Gemini Embeddings)
```powershell
Copy-Item .env.example .env
```
Configure the following variables inside `.env`:
- **LLM Provider:** NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)
- **Primary Model:** Nemotron 3.5 Lightning 30B A3B (`NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b`)
- **API Key:** `NVIDIA_API_KEY=<your_nvidia_nim_key>`
- **Optional Fallback:** Leave `NVIDIA_FALLBACK_MODELS=` empty to fail explicitly on primary errors without silent fallback, or supply a comma-separated list of NIM model IDs if desired.
- **Reasoning Toggle:** `NVIDIA_ENABLE_THINKING=false` (disabled by default for predictable JSON output and lower latency).
- **Vector Embeddings (Separate):** `GEMINI_API_KEY=<your_google_ai_studio_key>` and `GEMINI_EMBEDDING_MODEL=models/gemini-embedding-001` (used strictly for ChromaDB embeddings; never replaced by `NVIDIA_API_KEY`).

> **Restart Required After Editing `.env`:** `Settings` is cached via `@lru_cache`. Stop the running `uvicorn` process (`Ctrl+C`) and restart it (`uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000`) so updated `.env` values take effect.

#### Render Deployment Environment Variables
In your Render Web Service (**Environment → Environment Variables**), configure:
- `NVIDIA_API_KEY` = `<your_nvidia_nim_key>`
- `NVIDIA_MODEL` = `nvidia/nemotron-3.5-lightning-30b-a3b`
- `NVIDIA_FALLBACK_MODELS` = *(leave empty, or set comma-separated NIM fallback model IDs)*
- `NVIDIA_BASE_URL` = `https://integrate.api.nvidia.com/v1`
- `NVIDIA_ENABLE_THINKING` = `false`
- `ASSESSMENT_SLA_BUDGET_SECONDS` = `18.0`
- `GEMINI_API_KEY` = `<your_google_ai_studio_key>`
- `GEMINI_EMBEDDING_MODEL` = `models/gemini-embedding-001`
- `ENVIRONMENT` = `production`, `ENABLE_DEMO_SEED` = `false`, `TRUST_PROXY_HEADERS` = `true`, `JWT_SECRET_KEY` = `<32+-char-random-secret>`, `ALLOWED_ORIGINS` = `https://<your-vercel-domain>` *(explicit origins only; wildcard `*` is blocked in production)*
Save changes in Render to trigger an automatic service redeploy.

### 2. Backend (Python 3.11+)
```powershell
python -m venv backend\venv
.\backend\venv\Scripts\pip.exe install -r backend\requirements.txt
.\backend\venv\Scripts\alembic.exe -c backend\alembic.ini upgrade head
.\backend\venv\Scripts\uvicorn.exe app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```
- Swagger UI: `http://127.0.0.1:8000/docs` | Readiness: `http://127.0.0.1:8000/health/ready`

### 3. Frontend (Node 22+)
```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```
- Workbench & Landing UI: `http://127.0.0.1:5173`

### 4. Docker Compose
```bash
docker compose up --build
```
*(SQLite persists inside `/app/db/omni_risk.db` so `/app/data/manuals` and `/app/data/synthetic_clients` seed cleanly on first boot.)*

### 5. Development Demo Credentials (`ENABLE_DEMO_SEED=true`)
- **Underwriter (`Junior Underwriter`):** `priya.underwriter@omnirisk.in` / `Priya@OmniRisk2026`
- **Admin:** `admin@omnirisk.in` / `Admin@OmniRisk2026`
- *Production Note:* Set `ENVIRONMENT=production`, `ENABLE_DEMO_SEED=false`, `VITE_ENABLE_DEMO_LOGIN=false`, and a strong `>=32`-character `JWT_SECRET_KEY`.

---

## Testing, Benchmarking & Documentation
```powershell
.\backend\venv\Scripts\pytest.exe backend\tests -v -p no:cacheprovider              # 75 passed (full regression suite)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode offline-mock
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode live-retrieval-mock-llm
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode live-e2e  # Requires explicit API authorization
cd frontend; npx tsc --noEmit; npm run build
.\backend\venv\Scripts\python.exe scripts\export_submission.py                       # Builds exports/omni-risk-submission.zip
```
- [Docs/NEMOTRON_LIGHTNING_CONFIGURATION_REPORT.md](Docs/NEMOTRON_LIGHTNING_CONFIGURATION_REPORT.md) — NVIDIA Nemotron 3.5 Lightning 30B A3B Configuration & Fallback Audit
- [Docs/architecture_and_audit.md](Docs/architecture_and_audit.md) — Architecture, Compliance Traceability, API & Security Audit
- [Docs/evaluation_report.md](Docs/evaluation_report.md) — Reproducible Evaluation & Benchmark Report
