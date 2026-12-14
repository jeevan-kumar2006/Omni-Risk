# 01 — Architecture & Runtime Stack Rules (Omni Risk)

> **Scope**: Mandatory architectural invariants, multi-tenancy isolation, split-pipeline `<20s` SLA, Render ephemeral-storage resilience, and runtime stack lock for **Omni Risk** (Indian Commercial P&C Pre-Underwriting Risk Triage Copilot).

---

## 1. Runtime Stack Lock

All implementation phases MUST strictly adhere to the following locked runtime stack. Do NOT substitute frameworks, databases, or LLM/embedding providers without explicit user approval.

| Layer | Locked Technology | Notes |
|---|---|---|
| **Backend Runtime** | Python `3.11+` (`venv` + `requirements.txt`) | Standard virtual environment; no Poetry/Pipenv lockfile drift. |
| **Web Framework** | FastAPI + Uvicorn | OpenAPI / Swagger UI exposed at `/docs` for integration verification. |
| **Relational Store** | SQLite + SQLAlchemy (`./omni_risk.db`) | Persists users, clients, 4-step extracted JSON payloads, document metadata, and assessment audit logs. |
| **Vector Store** | ChromaDB persistent client (`./chroma_data`) | Dual-namespace separation (`global_indian_pc_rules` and `client_documents`). |
| **PDF Parsing** | `pypdf` + `pdfplumber` | Dual parser: `pypdf` for fast linear text extraction; `pdfplumber` fallback for tables, ledgers, and multi-column forms. |
| **PDF Generation (Seed Data)** | `reportlab` or `fpdf2` | Used strictly for synthetic Indian MSME client document packets and optional manual export. |
| **LLM Orchestration** | LangChain (`langchain`, `langchain-nvidia-ai-endpoints`, `langchain-google-genai`, `langchain-chroma`) | Single-agent grounded orchestration; no multi-agent loops on the hot assessment path. |
| **Runtime LLM** | `nvidia/nemotron-3.5-lightning-30b-a3b` (optional explicit fallback via `NVIDIA_FALLBACK_MODELS`) via `langchain-nvidia-ai-endpoints` | Authenticated via `NVIDIA_API_KEY` (NVIDIA NIM API). |
| **Embedding Model** | `models/gemini-embedding-001` via `langchain-google-genai` (Google AI Studio API) | Authenticated via `GEMINI_API_KEY`. Used consistently across both ChromaDB namespaces. |
| **Validation Layer** | Pydantic v2 (`pydantic>=2.0`) | Deterministic extraction schemas (Steps 1–4) and `IndianRiskBrief` output enforcement. |
| **Authentication** | JWT (`PyJWT` or `python-jose`) + `passlib[bcrypt]` | Stateless Bearer token auth with strict role & tenant guards. |
| **Frontend Workbench** | React + TypeScript (`Vite` + `Tailwind CSS`) | Underwriter Workbench (4-Step Wizard + Live Evidence Panel + Risk Scorecard) & Admin Guideline Portal. |

---

## 2. Six-Layer Multi-Tenant Architecture

Every backend module and frontend view maps cleanly onto this 6-layer architecture:

1. **Layer 1 — JWT Auth & RBAC (`ADMIN` & `UNDERWRITER`)**
   - **`ADMIN`**: Manages global Indian P&C underwriting manuals (upload, clause edit, re-ingest into `global_indian_pc_rules`), manages user accounts, and views global audit metrics.
   - **`UNDERWRITER`**: Manages multiple isolated Indian commercial clients. Every client record, uploaded PDF, extracted step payload, vector chunk, and risk assessment MUST be strictly scoped by `(underwriter_id, client_id)`.
   - **Tenant Isolation Invariant**: An `UNDERWRITER` MUST receive `403 Forbidden` or `404 Not Found` if attempting to read, mutate, upload to, or assess a `client_id` owned by another `underwriter_id`.

2. **Layer 2 — 4-Step Commercial Property Onboarding & Per-Step PDF Parsing**
   - Clients are onboarded via a 4-step workflow:
     - **Step 1**: Business Identity, GST & Reinstatement Valuation
     - **Step 2**: Building Construction, Age & Geographic Hazard (OC / Structural Report)
     - **Step 3**: Fire Protection & Electrical Safety (State Fire NOC / CEA Audit)
     - **Step 4**: 3-Year Prior Claims Ledger (Loss Run)
   - **Immediate Per-Step Parsing**: Uploading a PDF in Step `N` immediately parses text/tables (`pypdf` + `pdfplumber`), extracts structured fields into the step's Pydantic v2 schema, persists the JSON to SQLite, and chunks + embeds the raw document text into ChromaDB `client_documents` with `{client_id, underwriter_id, step_number, document_type, source_document}` metadata.
   - **Explicit `SKIP` Support**: Any step (or optional document within a step) may be explicitly marked `SKIPPED` (with optional manual attribute overrides in Step 1 or live JSON editor). Skipped steps persist explicit status flags (`valuation_status: "UNVERIFIED"`, `structural_docs: "SKIPPED"`, `fire_noc_status: "MISSING"`, `claims_history: "UNVERIFIED"`) so downstream assessment deterministically applies conservative underwriting conditions.

3. **Layer 3 — Dual-Namespace ChromaDB Knowledge Base (`./chroma_data`)**
   - **`global_indian_pc_rules`**: Shared read-only collection for underwriters, writable only by `ADMIN`. Contains semantically chunked Indian Commercial P&C Underwriting Manual clauses tagged with `clause_id`, `category`, `irdai_product_tier`, `effective_date`, and `source_document`.
   - **`client_documents`**: Multi-tenant collection storing chunked evidence from uploaded client PDFs. **Every query against `client_documents` MUST pass an explicit `where={"client_id": str(client_id)}` filter** (and verify `underwriter_id` ownership in SQLite before querying). Cross-client leakage is strictly forbidden.

4. **Layer 4 — Hybrid Attribute & Document Query Builder**
   - Translates the client's persisted Step 1–4 JSON attributes + skipped-step flags into targeted semantic search queries (e.g., `"roof age limit garment textile asbestos roof"`, `"STFI flood proximity inundation restriction"`, `"expired State Fire NOC sprinkler requirement NBC Group G"`).
   - Never embeds raw JSON syntax (`{`, `}`, quotes, colons) directly into vector queries.
   - Deduplicates retrieved `global_indian_pc_rules` chunks by `clause_id` and merges targeted evidence snippets from `client_documents`.

5. **Layer 5 — LangChain Single-Agent Cross-Verification Layer**
   - Executes a single grounded `nvidia/nemotron-3.5-lightning-30b-a3b` invocation (with optional explicit fallback via `NVIDIA_FALLBACK_MODELS`) combining:
     - `[Normalized Client Profile JSON (Steps 1–4 + Skip Flags)]`
     - `[Retrieved Global Indian P&C Guideline Clauses (with clause_id)]`
     - `[Retrieved Client Document Evidence Snippets (with source_document)]`
   - Instructs the model to cross-verify numerical and categorical attributes strictly against retrieved clauses without inventing external rules or foreign insurance standards.

6. **Layer 6 — Deterministic Output & Presentation Layer**
   - Validates LLM output via Pydantic v2 `IndianRiskBrief` schema (using structured output binding + strict post-validation).
   - Serves results via FastAPI REST endpoints (`/docs` Swagger UI) and renders them in the React + TypeScript Underwriter Workbench with Decision Verdict Banner, live execution timer, Guideline Breaches table, Conditional Binding Checklist, Live JSON Inspector (for real-time "what-if" re-assessment), and Retrieved Policy Evidence Panel.

---

## 3. Split-Pipeline `<20s` SLA Enforcement

To guarantee end-to-end risk assessment latency well under the **20-second SLA** (targeting **`<10s`** for synthesis):

- **Ingestion / Parsing Phase (Steps 1–4 Upload Time)**:
  - Runs immediately when a PDF is uploaded for Step 1, 2, 3, or 4.
  - Performs `pypdf`/`pdfplumber` extraction, structured field extraction, SQLite JSON persistence, and ChromaDB `client_documents` embedding.
  - **NEVER** defer PDF parsing or embedding to the `/assess` endpoint.
- **Risk Assessment Phase (`POST /api/clients/{client_id}/assess`)**:
  - Reads pre-extracted Step 1–4 JSON directly from SQLite (zero PDF I/O).
  - Runs targeted queries against `global_indian_pc_rules` and `client_documents` (filtered by `client_id`).
  - Executes **one** `nvidia/nemotron-3.5-lightning-30b-a3b` structured-output cross-verification call (with optional explicit NVIDIA NIM fallback).
  - Records exact wall-clock `execution_time_ms` in both the response payload and SQLite audit log.
  - **Live JSON Inspector Re-Run**: Editing attributes (e.g., changing `building_age_years` from `10` to `35`) updates the persisted Step JSON in SQLite and triggers the fast `<10s` assessment path immediately.

---

## 4. Ephemeral Hosting Resilience (Render)

Because Render's free/standard web service filesystem resets on container spin-down or redeploy:

- **FastAPI Startup Lifespan Hook (`@asynccontextmanager async def lifespan(app: FastAPI)`)**:
  - On application boot, inspect both SQLite (`./omni_risk.db`) and ChromaDB (`./chroma_data`).
  - If the `users` table is empty:
    1. Seed default `ADMIN` account (`admin@omnirisk.in`) and default `UNDERWRITER` account (`priya.underwriter@omnirisk.in`) with hashed passwords (configurable via env vars with safe demo defaults).
  - If `global_indian_pc_rules` collection count is `0`:
    2. Automatically parse, chunk, and embed `data/manuals/indian_commercial_pc_manual.md` into `global_indian_pc_rules`.
  - If the `clients` table is empty:
    3. Automatically generate (if PDFs are absent) and ingest the 5 curated Indian MSME demo client workspaces (Low Risk, Moderate Risk, High Risk Conditional, Decline, and Skipped-Document Test Case) owned by the default underwriter, persisting both Step 1–4 JSONs in SQLite and chunks in `client_documents`.
- The startup seeder MUST be **idempotent** so warm restarts never duplicate users, clauses, or client workspaces.
- **Offline / Missing Key Guard**: If `NVIDIA_API_KEY` or `GEMINI_API_KEY` is missing at boot, log a clear actionable error rather than crashing silently; document `.env.example` cleanly.

---

## 5. Non-Functional & Security Guardrails

- **Human-in-the-Loop Copilot**: Omni Risk automates pre-underwriting triage and profile summarization; it never auto-binds policies, issues payouts, or replaces final underwriter sign-off.
- **Zero Hardcoded Secrets**: Load `NVIDIA_API_KEY`, `GEMINI_API_KEY`, and `JWT_SECRET_KEY` from environment variables (`.env` excluded from git).
- **CORS & API Hygiene**: Configure explicit CORS origins for local Vite dev (`http://localhost:5173`) and deployed Render frontend URLs.
- **No Unapproved Scope Creep**: Keep application code cleanly separated from domain rules (Vector DB) so Admin guideline updates take effect with zero code changes.
