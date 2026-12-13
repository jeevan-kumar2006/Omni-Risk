# Omni Risk — Indian Commercial P&C Pre-Underwriting Risk Triage Copilot

> **VTU Mini Project (Batch A13 — Dept. of CS&E, JNNCE Shivamogga)**  
> *"Automated Property and Casualty Risk Assessment and Profile Summarization using Retrieval-Augmented Generation (RAG)"*  
> **Team:** Anagha K G (`4JN24CS009`), B S Nithya (`4JN24CS024`), Jeevan Kumar A (`4JN24CS062`), Karthik Kumar M (`4JN24CS065`)  
> **Guide:** Dr. Benakappa S M (Associate Professor, Dept. of CS&E)

Omni Risk is an India-exclusive, multi-tenant Commercial Property & Casualty (P&C) pre-underwriting risk triage platform combining a **Deterministic 5-State Underwriting Engine**, **Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**, **LangChain Structured LLM Synthesis (`nvidia/nemotron-3-ultra-550b-a55b` + `nvidia/nemotron-3.5-super-vl-120b-a12b` fallback via NVIDIA NIM)**, **FastAPI + Alembic**, and a **React + TypeScript (Tailwind CSS)** Underwriter Workbench & Admin Governance Portal.

---

## End-to-End System Architecture

```mermaid
flowchart TB
    subgraph UI["Layer 6: React + TypeScript Frontend (Vite + Tailwind)"]
        UW["Underwriter Workbench<br/>4-Step Onboarding, JSON Import, What-If,<br/>History/Compare, Binding Conditions"]
        AP["Admin Guideline Portal<br/>Live Clause Editor, Policy Versions,<br/>Manual Upload, User & Vector Ops"]
    end

    subgraph API["Layer 1 & 2: FastAPI REST Layer + Ingestion Hardening"]
        AUTH["JWT Auth & RBAC (ADMIN / UNDERWRITER)<br/>Rate Limiter + Tenant Isolation + X-Request-ID"]
        ING["PDF Hardening (10MB, %PDF-, SHA-256, OCR check)<br/>Tri-State Parser + Normalized JSON Importer"]
    end

    subgraph CORE["Layer 3, 4 & 5: Deterministic Engine + Hybrid RAG + Guarded LLM"]
        DET["Deterministic 5-State Underwriting Engine<br/>(PASS | BREACH | UNKNOWN | N/A | INSUFFICIENT)<br/>Roof Age, Fire Safety, Flood/Seismic, Claims, IRDAI"]
        QB["Attribute-Driven Query Builder"]
        RAG["Dual-Namespace ChromaDB (Hybrid BM25 + Dense RRF)<br/>1. global_indian_pc_rules (CL-1.1..CL-7.4)<br/>2. client_documents (strict client_id filter)"]
        LLM["LangChain Structured LLM<br/>Primary: nvidia/nemotron-3-ultra-550b-a55b<br/>Fallback: nvidia/nemotron-3.5-super-vl-120b-a12b<br/>Tracing: LangSmith"]
        GUARD["Multi-Axis Guardrails & Pydantic IndianRiskBrief<br/>Injection Fencing + Ungrounded Clause Stripping<br/>Zero Schema Drift"]
    end

    subgraph STORE["Persistence & Migrations"]
        DB[("SQLite (WAL + Alembic)<br/>Users, Clients, Steps, Artifacts,<br/>PolicyVersion, AssessmentAudit,<br/>BindingCondition")]
    end

    UW --> AUTH
    AP --> AUTH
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
    AP -->|Zero-Code Policy Update| DB
    AP -->|Re-Index Clause| RAG
```

---

## 6 Architectural Layers

1. **Layer 1 — JWT Auth, RBAC & Security Controls**: Role-based access (`ADMIN` vs `UNDERWRITER`), strict `(underwriter_id, client_id)` tenant isolation, sliding-window login rate limiting (`429`), production fail-fast guards (`ENVIRONMENT=production`), and `X-Request-ID` tracing.
2. **Layer 2 — Hardened 4-Step PDF Onboarding & Normalized JSON Import**: Supports both direct JSON ingestion (`POST /api/clients/import-json`) and per-step PDF upload (`pypdf` + `pdfplumber` + flagged LLM fallback) with 10 MB size cap, `%PDF-` magic-byte validation, SHA-256 checksums, encrypted/scanned PDF rejection (`OCR_REQUIRED`), human extraction approval, and explicit `SKIP` flags.
3. **Layer 3 — Deterministic 5-State Underwriting Engine**: Evaluates all 19 Indian P&C clauses (`CL-1.1`–`CL-7.4`) covering IRDAI product tiers (`BSUS`, `BLUS`, `SFSP`, `IAR`), 15%/10% underinsurance, roof age limits, State Fire NOC & sprinklers, CEA electrical audits, STFI floodplains, BIS IS 1893 Seismic Zones II–V, and 3-year claims thresholds using dynamic `PolicyVersion` parameters.
4. **Layer 4 — Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**: Combines lexical BM25 and `models/gemini-embedding-001` dense vectors via Reciprocal Rank Fusion (`rrf_k = 10.0`), separating `global_indian_pc_rules` from tenant-isolated `client_documents` (`where={"client_id": client_id}`).
5. **Layer 5 — Guarded LangChain LLM Orchestration**: Wraps applicant content inside `<untrusted_applicant_data>` with prompt-injection sanitization, runs `nvidia/nemotron-3-ultra-550b-a55b` via NVIDIA NIM with automatic fallback to `nvidia/nemotron-3.5-super-vl-120b-a12b`, strips ungrounded clause citations, and locks risk tier/product/deductible/breaches to deterministic outputs.
6. **Layer 6 — Persistent Audit Store & React Workbench**: Versioned `AssessmentAudit` snapshots, side-by-side comparison, non-destructive What-If simulation, backend-enforced `BindingCondition` workflow (`OPEN → EVIDENCE_SUBMITTED → VERIFIED / WAIVED`), JSON/Markdown/Print report exports, and live Admin rulebook governance.

---

## Key REST API Endpoints (`http://localhost:8000/docs`)

| Category | Endpoints |
|---|---|
| **Auth & Health** | `POST /api/auth/login`, `GET /api/auth/me`, `GET /health`, `GET /health/live`, `GET /health/ready` |
| **Clients & Ingestion** | `GET/POST /api/clients`, `POST /api/clients/import-json`, `POST /api/clients/{id}/steps/{1..4}/upload`, `/skip`, `/review`, `PATCH /steps/{n}` |
| **Assessment & Workflow** | `POST /api/clients/{id}/assess`, `POST /api/clients/{id}/what-if`, `GET /api/clients/{id}/assessments`, `GET /api/clients/{id}/assessments/compare`, `GET/PATCH /api/clients/{id}/conditions` |
| **Admin Governance** | `GET/PUT/DELETE /api/admin/guidelines`, `POST /api/admin/guidelines/upload`, `GET/POST /api/admin/policy-versions`, `POST /api/admin/reconcile-vectors`, `GET/POST /api/admin/users` |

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
- Workbench UI: `http://127.0.0.1:5173`

### 4. Docker Compose
```bash
docker compose up --build
```

### 5. Development Demo Credentials (`ENABLE_DEMO_SEED=true`)
- **Underwriter:** `priya.underwriter@omnirisk.in` / `Priya@OmniRisk2026`
- **Admin:** `admin@omnirisk.in` / `Admin@OmniRisk2026`
- *Production Note:* Set `ENVIRONMENT=production`, `ENABLE_DEMO_SEED=false`, `VITE_ENABLE_DEMO_LOGIN=false`, and a strong `>=32`-character `JWT_SECRET_KEY`.

---

## Testing, Benchmarking & Documentation
```powershell
.\backend\venv\Scripts\pytest.exe backend\tests -v
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py          # Offline reproducible benchmark
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --live   # Live Gemini embeddings benchmark
cd frontend; npx tsc --noEmit; npm run build
.\backend\venv\Scripts\python.exe scripts\export_submission.py               # Builds exports/omni-risk-submission.zip
```
- [Docs/architecture_and_audit.md](Docs/architecture_and_audit.md) — Architecture, Rule Coverage, API & Security Audit
- [Docs/evaluation_report.md](Docs/evaluation_report.md) — Reproducible Dev & Holdout Evaluation Report
- [Docs/final_harsh_audit.md](Docs/final_harsh_audit.md) — 100% Synopsis Traceability Matrix, Before/After Benchmarks & Viva Q&A