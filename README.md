# Omni Risk — Indian Commercial P&C Pre-Underwriting Risk Triage Copilot

> **VTU Mini Project (Batch A13 — Dept. of CS&E, JNNCE Shivamogga)**  
> *"Automated Property and Casualty Risk Assessment and Profile Summarization using Retrieval-Augmented Generation (RAG)"*  
> **Team:** Anagha K G (`4JN24CS009`), B S Nithya (`4JN24CS024`), Jeevan Kumar A (`4JN24CS062`), Karthik Kumar M (`4JN24CS065`)  
> **Guide:** Dr. Benakappa S M (Associate Professor, Dept. of CS&E)

Omni Risk is an India-exclusive, multi-tenant Commercial Property & Casualty (P&C) pre-underwriting risk triage platform combining a **Deterministic 5-State Underwriting Engine**, **Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**, **LangChain Structured LLM Synthesis via NVIDIA NIM (`nvidia/nemotron-3-ultra-550b-a55b` primary + `nvidia/nemotron-3.5-super-vl-120b-a12b` fallback)**, **FastAPI + Alembic**, and a **React + TypeScript (Tailwind CSS)** Public Landing Page, Underwriter Workbench, and Admin Governance Portal.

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
        ADM["Rulebook (.docx/.pdf Upload + Clause CRUD),<br/>New Client Leads Queue -> Convert & Assign,<br/>Clients & Assignments (15-Digit File ID + JSON Import),<br/>Submissions & Rechecks, Underwriters & Activity,<br/>Underwriter Wallets & Deductions,<br/>Support (Force Close), Admin Profile Analytics"]
    end

    subgraph API["Layer 1 & 2: FastAPI REST Layer + PDF Hardening"]
        AUTH["JWT Auth & RBAC (ADMIN / UNDERWRITER)<br/>Rate Limiter + Revocation Check + X-Request-ID"]
        ING["PDF Hardening (10MB / 413, %PDF-, SHA-256, OCR check)<br/>Tri-State Parser + Admin JSON Profile Importer"]
    end

    subgraph CORE["Layer 3, 4 & 5: Deterministic Engine + Hybrid RAG + Guarded LLM"]
        DET["Deterministic 5-State Underwriting Engine<br/>(PASS | BREACH | UNKNOWN | N/A | INSUFFICIENT)<br/>Roof Age, Fire Safety, Flood/Seismic, Claims, IRDAI"]
        QB["Attribute-Driven Query Builder"]
        RAG["Dual-Namespace ChromaDB (Hybrid BM25 + Dense RRF)<br/>1. global_indian_pc_rules (CL-1.1..CL-7.4)<br/>2. client_documents (strict client_id filter)"]
        LLM["LangChain Structured LLM (NVIDIA NIM)<br/>Primary: nvidia/nemotron-3-ultra-550b-a55b<br/>Fallback: nvidia/nemotron-3.5-super-vl-120b-a12b<br/>Tracing: LangSmith"]
        GUARD["Multi-Axis Guardrails & Pydantic IndianRiskBrief<br/>Injection Fencing + Ungrounded Clause Stripping<br/>Zero Schema Drift"]
    end

    subgraph STORE["Persistence & Migrations"]
        DB[("SQLite (WAL + FKs + Alembic 0001..0006)<br/>users, clients (file_id), client_step_data,<br/>document_artifacts, policy_versions,<br/>assessment_audits, binding_conditions,<br/>underwriter_submissions, wallet_ledger,<br/>support_tickets, client_leads")]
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

1. **Layer 1 — JWT Auth, Strict RBAC & Security Controls**: Role-based access (`ADMIN` vs `UNDERWRITER`), strict `(underwriter_id, client_id)` tenant isolation, immediate JWT revocation (`401`) on deleted/terminated accounts, **Admin-only client creation, JSON import, editing, deletion, and assignment** with unique **15-digit numeric `File ID`s**, sliding-window login/lead rate limiting (`429`), production fail-fast guards (`ENVIRONMENT=production`), and `X-Request-ID` tracing.
2. **Layer 2 — Hardened 4-Step PDF Onboarding & Admin JSON Import**: Supports Admin-only normalized JSON ingestion (`POST /api/clients/import-json`) and per-step Underwriter PDF upload (`pypdf` + `pdfplumber` + flagged LLM fallback) with 10 MB size cap (`413 Payload Too Large` on both step PDFs and Admin rulebook `.docx`/`.pdf` uploads), `%PDF-` magic-byte validation, SHA-256 checksums, encrypted/scanned PDF rejection (`OCR_REQUIRED`), human extraction approval, and explicit `SKIP` flags.
3. **Layer 3 — Deterministic 5-State Underwriting Engine**: Evaluates all 19 Indian P&C clauses (`CL-1.1`–`CL-7.4`) covering IRDAI product tiers (`BSUS`, `BLUS`, `SFSP`, `IAR`), 15%/10% underinsurance, roof age limits, State Fire NOC & sprinklers, CEA electrical audits, STFI floodplains, BIS IS 1893 Seismic Zones II–V, and 3-year claims thresholds using dynamic `PolicyVersion` parameters. Clears obsolete `OPEN` binding conditions on re-assessment while preserving `EVIDENCE_SUBMITTED`, `VERIFIED`, and `WAIVED` audit records.
4. **Layer 4 — Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**: Combines lexical BM25 and `models/gemini-embedding-001` dense vectors via Reciprocal Rank Fusion (`rrf_k = 10.0`), separating `global_indian_pc_rules` from tenant-isolated `client_documents` (`where={"client_id": client_id}`).
5. **Layer 5 — Guarded LangChain LLM Orchestration (NVIDIA NIM)**: Wraps applicant content inside `<untrusted_applicant_data>` with prompt-injection sanitization, runs **NVIDIA NIM (`nvidia/nemotron-3-ultra-550b-a55b` primary + `nvidia/nemotron-3.5-super-vl-120b-a12b` fallback; configurable to any NVIDIA Nemotron model via `.env`)**, strips ungrounded clause citations, and locks risk tier/product/deductible/breaches to deterministic outputs.
6. **Layer 6 — Persistent Operations, Lead Onboarding, Wallet, Support & React Workbench**:
   - **Public Landing Page & Lead Capture**: Prospective businesses submit inquiries via **Contact the Team** (`POST /api/leads`), triaged inside the Admin **New Client** queue and converted with one click into assigned 15-digit `File ID` workspaces.
   - **Underwriter Submissions, Rework Queue & Commission Wallet**: Completed 4-step assessed files can be submitted to Admin (`POST /api/clients/{id}/submit`), triggering a **`COMMISSION UPDATED` / `+₹1,000 Credited`** overlay (formal mode toggleable via `Ctrl + Shift + T`), automatic flat **`₹1,000/file`** `CREDIT` ledger persistence (duplicate-guarded), and an **Underwriter `Rework`** queue highlighting files returned by Admin (`ADMIN_RETURNED`).
   - **Admin Governance & Misuse Controls**: Admin manages the `.docx`/`.pdf` Rulebook (clause Add/Edit/Delete), Clients & Assignments, Submissions & Rechecks, Underwriters & Activity (credentials, `Junior Underwriter` designation, Flag for Termination, Terminate), Underwriter Wallets & Deductions, Support Tickets (Force Close), and Admin Profile Analytics + persistent circular avatars.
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
| **Admin Governance** | `GET/POST/PUT/DELETE /api/admin/guidelines`, `POST /api/admin/guidelines/upload` (`.docx`/`.pdf`), `GET/POST/PATCH/DELETE /api/admin/users`, `/users/{id}/activity`, `GET /api/admin/wallets`, `POST /api/admin/wallets/{id}/deduct`, `GET/PATCH /api/admin/submissions`, `GET /api/admin/profile/stats` |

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

## Verified Benchmark Results (`Docs/evaluation_report.md`)

| Metric | Offline (Pure BM25) | Live Hybrid (BM25 + `gemini-embedding-001`) | VTU Synopsis Target |
|---|---:|---:|---|
| **Untouched Holdout Accuracy (12 cases)** | **100.0% (12/12)** | **100.0% (12/12)** | `>85%` |
| **Development Split Accuracy (10 cases)** | **100.0% (10/10)** | **100.0% (10/10)** | `>85%` |
| **IRDAI Product Classification Accuracy** | **100.0%** | **100.0%** | 100% |
| **Holdout Retrieval P@3 / R@3 / MRR** | 0.333 / 0.500 / 0.542 | **0.389 / 0.556 / 0.556** | — |
| **Dev Retrieval P@3 / R@3 / MRR** | 0.367 / 0.343 / 0.603 | **0.567 / 0.567 / 0.683** | — |
| **Pydantic Schema Validity / Unsupported Claims** | **100.0% / 0.0%** | **100.0% / 0.0%** | Zero Schema Drift |
| **Holdout p95 Latency** | **12.1 ms** | **1,242.5 ms (~1.24s)** | `<20s` SLA |

---

## Local Setup & Running

### 1. Environment Configuration
```powershell
Copy-Item .env.example .env
# Set NVIDIA_API_KEY and GEMINI_API_KEY (for embeddings) plus optional LANGSMITH_API_KEY inside .env
```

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
.\backend\venv\Scripts\pytest.exe backend\tests -v   # 50 passed (full regression suite)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py          # Offline reproducible benchmark
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --live   # Live Gemini embeddings benchmark
cd frontend; npx tsc --noEmit; npm run build
.\backend\venv\Scripts\python.exe scripts\export_submission.py               # Builds exports/omni-risk-submission.zip
```
- [Docs/architecture_and_audit.md](Docs/architecture_and_audit.md) — Architecture, Rule Coverage, API & Security Audit
- [Docs/evaluation_report.md](Docs/evaluation_report.md) — Reproducible Dev & Holdout Evaluation Report
- [Docs/final_harsh_audit.md](Docs/final_harsh_audit.md) — 100% Synopsis Traceability Matrix, Before/After Benchmarks & Viva Q&A
