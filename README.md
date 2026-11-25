# Omni Risk — Indian Commercial P&C Pre-Underwriting Risk Triage Copilot

India-exclusive, multi-tenant Commercial Property & Casualty (P&C) pre-underwriting risk triage copilot powered by **Dual-Namespace ChromaDB RAG**, **LangChain (`gemini-3.8-flash` + `models/gemini-embedding-001`)**, **FastAPI**, **Pydantic v2**, and **React + TypeScript (Tailwind CSS)**.

---

## Architecture Highlights

1. **JWT Auth & Multi-Tenant RBAC**:
   - `ADMIN`: Manages corporate Indian P&C underwriting manuals (`global_indian_pc_rules`), edits clauses live with zero code changes, and views user/audit metrics.
   - `UNDERWRITER`: Manages isolated Indian commercial client workspaces scoped strictly by `(underwriter_id, client_id)` in SQLite and `where={"client_id": ...}` in ChromaDB.
2. **4-Step Commercial Property Onboarding + Explicit `SKIP`**:
   - Step 1: GSTIN & Chartered Engineer (CE) Reinstatement Valuation (`01_gst_ce_valuation.pdf`)
   - Step 2: Municipal Occupancy Certificate (OC) & Structural Hazard (`02_structural_oc_hazard.pdf`)
   - Step 3: State Fire Department NOC & CEA Electrical Safety Audit (`03_state_fire_noc_audit.pdf`)
   - Step 4: 3-Year Prior Claims Ledger / Loss Run (`04_prior_claims_loss_run.pdf`)
3. **Split-Pipeline `<20s` SLA (`<10s` Synthesis)**:
   - PDF extraction (`pypdf` + `pdfplumber` + `gemini-3.8-flash` fallback) and `client_documents` vector embedding run immediately on per-step upload.
   - `POST /api/clients/{client_id}/assess` reads pre-extracted Step 1–4 JSONs from SQLite, queries both ChromaDB namespaces via natural-language hazard queries, and executes one grounded `gemini-3.8-flash` call validated against `IndianRiskBrief`.
4. **Render Ephemeral Storage Resilience**:
   - On startup, FastAPI's `lifespan` hook idempotently creates SQLite tables, seeds default `ADMIN` and `UNDERWRITER` demo accounts, ingests `data/manuals/indian_commercial_pc_manual.md`, and loads all 5 Indian MSME demo client packets.

---

## Local Setup

### 1. Configure Environment
Copy `.env.example` to `.env` and set your Google AI Studio API key:
```powershell
Copy-Item .env.example .env
```
Set `GEMINI_API_KEY` inside `.env`.

### 2. Backend Setup (Python 3.11+)
```powershell
python -m venv backend\venv
.\backend\venv\Scripts\pip.exe install -r backend\requirements.txt
.\backend\venv\Scripts\uvicorn.exe app.main:app --app-dir backend --reload --port 8000
```
- Swagger UI: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`

### 3. Frontend Setup (React + Vite + Tailwind)
```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```
- Workbench UI: `http://localhost:5173`

### 4. Demo Accounts
- **Underwriter**: `priya.underwriter@omnirisk.in` / `Priya@OmniRisk2026`
- **Admin**: `admin@omnirisk.in` / `Admin@OmniRisk2026`

---

## Verification & CLI Workflows

```powershell
# Validate 18-clause Indian P&C underwriting manual
.\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --validate-only

# Regenerate 5 synthetic Indian MSME PDF packets
.\backend\venv\Scripts\python.exe backend\scripts\generate_synthetic_pdfs.py

# Run offline + mocked RAG test suite
.\backend\venv\Scripts\pytest.exe backend\tests -v

# Ingest & verify ChromaDB sanity queries (requires GEMINI_API_KEY)
.\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --reset
.\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --verify-queries

# End-to-end 5-scenario SLA & live Admin update verification (requires running server + GEMINI_API_KEY)
.\backend\venv\Scripts\python.exe backend\scripts\verify_demo_scenarios.py
```

---

## Deployment Notes (Render + Vercel)
- **Backend (Render)**: Set `GEMINI_API_KEY`, `JWT_SECRET_KEY`, `ALLOWED_ORIGINS=https://your-app.vercel.app`. Start command: `uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port $PORT`.
- **Frontend (Vercel)**: Root directory `frontend`, build command `npm run build`, output `dist`, env var `VITE_API_BASE_URL=https://your-api.onrender.com`.
