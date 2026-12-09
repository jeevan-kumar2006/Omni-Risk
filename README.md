# Omni Risk — Indian Commercial P&C Pre-Underwriting Risk Triage Copilot

India-exclusive, multi-tenant Commercial Property & Casualty (P&C) pre-underwriting risk triage copilot powered by a **Deterministic 5-State Underwriting Engine**, **Hybrid BM25 + Dense Dual-Namespace ChromaDB RAG**, **LangChain (`gemini-3.8-flash` + Groq `openai/gpt-oss-120b` fallback + `models/gemini-embedding-001`)**, **FastAPI + Alembic**, and **React + TypeScript (Tailwind CSS)**.

---

## Architecture Highlights

1. **Deterministic Policy-Backed Underwriting Engine**:
   - All risk classification (`Low`, `Moderate`, `High`, `Decline`), IRDAI product mapping (`BSUS`, `BLUS`, `SFSP`, `IAR`), deductible floors, underinsurance checks, and mandatory declines are computed deterministically across 5 explicit states (`PASS`, `BREACH`, `UNKNOWN`, `NOT_APPLICABLE`, `INSUFFICIENT_EVIDENCE`).
   - LLMs generate grounded executive narratives inside `<untrusted_applicant_data>` isolation and are strictly prevented by multi-axis guards from downgrading risk tiers or inventing clause IDs.
2. **Dynamic Versioned Policy Governance (`PolicyVersion`)**:
   - Admins edit clauses (`CL-1.1`–`CL-7.4`) and validated numeric thresholds live in the Admin Portal (`PUT /api/admin/guidelines/{clause_id}`), creating immutable `PolicyVersion` audit snapshots without Python code changes.
3. **Hybrid BM25 + Dense Dual-Namespace RAG**:
   - Separates corporate Indian rules (`global_indian_pc_rules`) from tenant-isolated client evidence (`client_documents`, strictly filtered by `client_id`), fused with Reciprocal Rank Fusion (RRF), product-tier filtering, and embed-before-delete atomicity.
4. **4-Step Commercial Property Onboarding, JSON Import, & Persistent Binding Workflow**:
   - Supports immediate per-step PDF parsing (`pypdf` + `pdfplumber` + flagged LLM fallback), normalized JSON import (`POST /api/clients/import-json`), explicit `SKIP` tracking, versioned assessment history/diff comparison, non-destructive what-if simulation (`POST /api/clients/{id}/what-if`), and persistent `OPEN -> EVIDENCE_SUBMITTED -> VERIFIED / WAIVED` binding conditions.
5. **Security & Database Hardening**:
   - Production fail-fast guards reject default/weak `JWT_SECRET_KEY` and default demo credentials (`ENVIRONMENT=production`).
   - Sliding-window login rate limiting (`429`), strict RBAC & tenant isolation, SQLite WAL mode (`busy_timeout=5000`), and Alembic migrations (`backend/alembic/`).

---

## Local Setup

### 1. Configure Environment
Copy `.env.example` to `.env` and set your Google AI Studio API key (and optional Groq backup + LangSmith keys):
```powershell
Copy-Item .env.example .env
```

### 2. Backend Setup (Python 3.11+)
```powershell
python -m venv backend\venv
.\backend\venv\Scripts\pip.exe install -r backend\requirements.txt
.\backend\venv\Scripts\alembic.exe -c backend\alembic.ini upgrade head
.\backend\venv\Scripts\uvicorn.exe app.main:app --app-dir backend --reload --port 8000
```
- Swagger UI: `http://localhost:8000/docs`
- Liveness / Readiness: `http://localhost:8000/health/live`, `http://localhost:8000/health/ready`

### 3. Frontend Setup (React + Vite + Tailwind)
```powershell
cd frontend
npm install
npm run dev
```
- Workbench UI: `http://localhost:5173`

### 4. Demo Accounts (Development Mode When `ENABLE_DEMO_SEED=true`)
- **Underwriter**: `priya.underwriter@omnirisk.in` / `Priya@OmniRisk2026`
- **Admin**: `admin@omnirisk.in` / `Admin@OmniRisk2026`
- Note: Set `ENABLE_DEMO_SEED=false`, `VITE_ENABLE_DEMO_LOGIN=false`, `ENVIRONMENT=production`, and a strong `>=32`-char `JWT_SECRET_KEY` for production deployments.

---

## Docker Compose Deployment

```bash
docker compose up --build
```
- Backend runs on `:8000` (runs `alembic -c backend/alembic.ini upgrade head` on start and checks `/health/ready`).
- Frontend serves built production assets via Nginx on `:5173`.

---

## Verification, Benchmarking & Submission Export

```powershell
# Validate 19-clause Indian P&C underwriting manual
.\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --validate-only

# Run complete backend test suite
.\backend\venv\Scripts\pytest.exe backend\tests -v

# Run reproducible Dev & Holdout evaluation benchmark (outputs Docs/evaluation_report.md)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py

# Frontend TypeScript check & production bundle
cd frontend; npx tsc --noEmit; npm run build

# Generate clean submission ZIP (exports/omni-risk-submission.zip)
.\backend\venv\Scripts\python.exe scripts\export_submission.py
```

For full architecture, rule coverage, API reference, security audit, and evaluation details, see `Docs/architecture_and_audit.md` and `Docs/evaluation_report.md`.
