# Omni-Risk — Architecture, Compliance Traceability, API & Security Audit

---

## 1. Authoritative Requirements Traceability Matrix

- **Authoritative Sources Checked**:
  1. `Docs/Mini-Project-ps-synopsis.pdf`: **Present and verified** (Visvesvaraya Technological University, Belagavi — Mini Project Synopsis, **Batch No. A13**: Anagha K G `4JN24CS009`, B S Nithya `4JN24CS024`, Jeevan Kumar A `4JN24CS062`, Karthik Kumar M `4JN24CS065`; Guide: **Dr. Benakappa S M**, Dept. of CS&E, JNNCE Shivamogga, October 2026). Binding commitments:
     - **Single-Agent LangChain + RAG Architecture** ingesting structured Commercial P&C JSON risk profiles without manual intervention and without personal data.
     - **4 Core Underwriting Guideline Pillars** indexed in a modular Vector Database: (1) roof age limits, (2) fire safety standards, (3) flood zone restrictions, and (4) loss thresholds.
     - **Zero-Code Policy Updates**: Updating reference guideline documents immediately alters underwriting outcomes without modifying application source code.
     - **Pydantic Zero Schema Drift**: Deterministic, type-safe structured risk summaries containing overall risk tier, key risk indicators, guideline breaches, conditional binding requirements, and concise executive summary.
     - **Performance & Accuracy SLAs**: **`<20s`** end-to-end execution speed and **`>85%` decision accuracy** across diverse commercial P&C scenarios.
     - **Delivery**: Streamlined Web UI + RESTful API.
  2. `Docs/Omni Risk — Project & Domain Guide.pdf`: Present and verified. Establishes 6-layer multi-tenant architecture, India-exclusive P&C domain rules (BSUS/BLUS/SFSP/IAR, GSTIN, State Fire NOC, BIS IS 1893, STFI/RSMD, NBC Part 4), split-pipeline `<20s` SLA (`<10s` synthesis), 4-step PDF onboarding + `SKIP`, and live Admin rule updates.
  3. `data/manuals/indian_commercial_pc_manual.md`: Authoritative 19-clause Indian Commercial P&C rule manual (`CL-1.1` through `CL-7.4`).

| Requirement (Synopsis + Domain Guide) | Implementation Location | Verification Tests | Status |
|---|---|---|---|
| Structured JSON Profile Ingestion (Admin Governance) | `POST /api/clients/import-json` (Admin-only, `clients.py`, `pdf_parser.py`, `schemas/steps.py`) | `test_ingestion.py`, `test_p0_p1_hardening.py` | **IMPLEMENTED & VERIFIED** |
| 4-Step PDF Onboarding, Hardening & Explicit `SKIP` | `clients.py`, `pdf_parser.py` (`extract_pdf_with_metadata`) | `test_ingestion.py`, `test_backend.py` | **IMPLEMENTED & VERIFIED** |
| 4 Core Pillars (Roof Age `CL-4.1`/`4.2`, Fire Safety `CL-3.1`–`3.3`, Flood/Seismic `CL-5.1`/`5.2`, Loss `CL-6.1`/`6.2`) | `backend/app/services/underwriting/` (`8` modules) | `test_underwriting.py`, `run_evaluation.py` | **IMPLEMENTED & VERIFIED** |
| `>85%` Decision Accuracy Across Diverse Scenarios (Synopsis KPI) | `backend/app/services/underwriting/`, `data/eval/holdout_cases.json` | `run_evaluation.py` (`100.0%` Dev, `100.0%` Holdout) | **IMPLEMENTED & VERIFIED** |
| `<20s` Execution Speed SLA (Synopsis + Guide KPI) | Split-pipeline SQLite JSON + Hybrid RAG + 30s LLM timeout | `run_evaluation.py`, `verify_demo_scenarios.py` | **IMPLEMENTED & VERIFIED** |
| Zero-Code Policy Updates (Vector KB + Versioned Parameters) | `rule_registry.py`, `admin.py`, `PolicyVersion` ORM | `test_underwriting.py`, `test_api_db.py` | **IMPLEMENTED & VERIFIED** |
| Modular Vector DB & Hybrid BM25 + Dense Dual-Namespace RAG | `vector_store.py`, `query_builder.py` | `test_rag.py`, `run_evaluation.py` | **IMPLEMENTED & VERIFIED** |
| Pydantic Zero Schema Drift & Hallucination Guardrails | `llm_client.py`, `risk_engine.py`, `risk_brief.py` | `test_llm_guardrails.py`, `test_adversarial.py` | **IMPLEMENTED & VERIFIED** |
| Persistent Assessments, Conditions, & What-If | `models.py`, `alembic/` (`0001`–`0006`), `clients.py` | `test_api_db.py`, `test_p0_p1_hardening.py` | **IMPLEMENTED & VERIFIED** |
| Production Security Controls & Tenant Isolation | `config.py`, `auth.py`, `security.py`, `admin.py`, `support.py` | `test_security.py`, `test_backend.py`, `test_admin_governance.py`, `test_p0_p1_hardening.py` | **IMPLEMENTED & VERIFIED** |
| Public Lead Capture & Admin Governance Workflow | `leads.py`, `AdminNewClientsPage.tsx`, `WalletIncentivesPage.tsx`, `ReworkQueuePage.tsx` | `test_leads.py`, `test_submissions_export_avatar.py`, `test_support.py` | **IMPLEMENTED & VERIFIED** |
| Streamlined Web UI & RESTful API (`/docs`) | `frontend/src/`, `backend/app/main.py` | `npx tsc --noEmit`, `npm run build` (`50` pytest pass) | **IMPLEMENTED & VERIFIED** |

---

## 2. Final 6-Layer Architecture & Data Flow

```text
Applicant Input (4-Step PDF Upload | Normalized JSON Import | Skip / Manual Entry)
   │
   ▼
Layer 1 & 2: FastAPI Validation, Magic-Byte/Size/Checksum PDF Hardening, Tri-State Parser
   ├──► SQLite (WAL Mode, Alembic Managed): ClientStepData + DocumentArtifact + extraction_metadata
   └──► ChromaDB `client_documents`: Chunked + page-indexed text isolated by `client_id`
   │
   ▼ (Split-Pipeline Risk Assessment — Zero PDF Re-Parsing)
Layer 3: Deterministic Underwriting Engine (`backend/app/services/underwriting/`)
   ├── Loads active `PolicyVersion` parameters (`CL-1.1`..`CL-7.4`)
   └── Computes PASS / BREACH / UNKNOWN / NOT_APPLICABLE / INSUFFICIENT_EVIDENCE, Tier Floor, Deductible
   │
   ▼
Layer 4: Attribute-Driven Hybrid Query Builder + Dual-Namespace ChromaDB (BM25 + Dense RRF)
   ├── Queries `global_indian_pc_rules` (product_tier & effective_date filtered)
   └── Queries `client_documents` (`where={"client_id": client_id}`)
   │
   ▼
Layer 5: Grounded LLM Synthesis + Multi-Axis Guardrails (`llm_client.py` + `risk_engine.py`)
   ├── Wraps untrusted applicant JSON/snippets inside `<untrusted_applicant_data>` with directive filtering
   ├── Calls `nvidia/nemotron-3-ultra-550b-a55b` (timeout=30s) -> fallback `nvidia/nemotron-3.5-super-vl-120b-a12b` (NVIDIA NIM) -> LangSmith traced
   └── Strips ungrounded `CL-x.y` citations; locks tier/product/deductible/breaches to deterministic engine
   │
   ▼
Layer 6: Versioned `AssessmentAudit` + Persistent `BindingCondition` + React Underwriter Workbench
```

---

## 3. Underwriting Rule Coverage Matrix (`indian_commercial_pc_manual.md`)

| Clause ID | Domain Rule | Rule Module | Tier / Impact |
|---|---|---|---|
| `CL-1.1` | IRDAI Product Tiers (`BSUS`, `BLUS`, `SFSP`, `IAR`) & Base Deductibles | `exposure_rules.py` | Maps RV + deductible floor |
| `CL-1.2` | Underinsurance Tolerance (`15%` BSUS/BLUS, `10%` SFSP/IAR) | `exposure_rules.py` | Breach -> `High` + CE revision |
| `CL-1.3` | 15-char GSTIN State Code & 6-digit PIN Verification | `exposure_rules.py` | Invalid KYC -> Breach (`High`) |
| `CL-2.1` | NBC 2016 Part 4 Occupancy Group Grading (`E`, `F`, `G-1..3`, `H`, `J`) | `occupancy_rules.py` | Sets baseline floor (`Low`/`Moderate`/`High`) |
| `CL-2.2` | Group J Hazardous Chemical Godown Restrictions | `occupancy_rules.py` | No sprinkler / invalid NOC / High STFI -> `Decline` |
| `CL-2.3` | Agro-Processing, Rice Mills & Cold Storage Controls | `occupancy_rules.py` | Adds spontaneous combustion / PUF endorsements |
| `CL-3.1` | State Fire Department NOC Validity | `fire_rules.py` | `EXPIRED` / `MISSING` -> min `High` |
| `CL-3.2` | Automatic Sprinklers (`>10,000 sq.ft.` Groups G-2/G-3/H/J) | `fire_rules.py` | Missing w/ multi-claims or bad NOC -> `High` |
| `CL-3.3` | CEA Electrical Safety Audit (`> Rs 5 Cr` industrial or elec claims) | `fire_rules.py` | Breach elevates risk tier by one level |
| `CL-4.1` | Roof Construction Material Grading (RCC vs Metal Sheet / Asbestos) | `building_rules.py` | +10% STFI loading for 15–25yr Non-RCC in Mod/High STFI |
| `CL-4.2` | Industrial Non-RCC Roof Age Limits (`<=25` std, `26–35` High, `>35` Decline) | `building_rules.py` | Dynamic `non_rcc_max_age_years` parameter |
| `CL-5.1` | STFI Proximity & Floodplain Decline/Loadings | `exposure_rules.py` | High STFI + Group G-3/J or no sprinkler -> `Decline` |
| `CL-5.2` | BIS IS 1893 Seismic Zones (II – V) | `exposure_rules.py` | Zone IV/V ductile detailing + EQ excess |
| `CL-6.1` | 3-Year Prior Claims Frequency & Severity | `claims_rules.py` | `>=3` claims or `> Rs 1 Cr` -> `Decline`; `>1` no sprinkler -> `High` |
| `CL-6.2` | RSMD & Electrical Short-Circuit Peril Warranties | `claims_rules.py` | Security / CEA thermography endorsements |
| `CL-7.1`..`7.4` | Governance for Skipped Steps 1–4 (`UNVERIFIED` / `SKIPPED` / `MISSING`) | Across modules | Prevents `Low`, enforces `>= Rs 10,000` floor on Step 4 skip |

---

## 4. REST API Summary

- **Auth**: `POST /api/auth/login` (sliding-window rate limited), `GET /api/auth/me`, `PATCH /api/auth/me/avatar`
- **Public Leads & Admin Queue**: `POST /api/leads` (public, rate limited), `GET /api/admin/leads`, `PATCH /api/admin/leads/{id}`, `POST /api/admin/leads/{id}/convert`
- **Clients & Onboarding**: `GET /api/clients` (`?q=` 15-digit File ID search + `X-Total-Count`), Admin-only `POST/PATCH/DELETE /api/clients` & `POST /api/clients/import-json`, `GET /api/clients/{id}`, `POST /steps/{n}/upload`, `POST /steps/{n}/review`, `POST /steps/{n}/skip`, `PATCH /steps/{n}`
- **Assessment, History, What-If & Conditions**:
  - `POST /api/clients/{id}/assess` (auto-clears stale `OPEN` conditions while preserving `EVIDENCE_SUBMITTED`/`VERIFIED`/`WAIVED`)
  - `POST /api/clients/{id}/what-if` (non-destructive simulation)
  - `GET /api/clients/{id}/assessments` & `GET /api/clients/{id}/assessments/compare?baseline_id=...&candidate_id=...`
  - `GET /api/clients/{id}/conditions` & `PATCH /api/clients/{id}/conditions/{cond_id}` (`OPEN -> EVIDENCE_SUBMITTED -> VERIFIED / WAIVED`)
  - `GET /api/clients/{id}/export-pdf` (ReportLab report with non-signature disclaimer)
- **Submissions, Rework & Flat `₹1,000` Wallet**: `POST /api/clients/{id}/submit` (+`₹1,000` credit), `GET /api/clients/submissions/me`, `GET /api/clients/rework`, `GET /api/clients/wallet/me`, `GET /api/clients/analytics/summary`
- **Support Escalations**: `GET/POST /api/support/tickets` (Underwriter-only create, 3-active-ticket cap enforced on create & reopen), `POST /api/support/tickets/{id}/reply`, `PATCH /api/support/tickets/{id}` (Admin Force Close blocks non-Admin reopen `403`)
- **Admin Governance**: `GET/POST/PUT/DELETE /api/admin/guidelines`, `POST /api/admin/guidelines/upload` (`.docx`/`.pdf` only, 10 MB / `413` enforced), `GET/POST/PATCH/DELETE /api/admin/users`, `GET /api/admin/users/{id}/activity`, `GET /api/admin/wallets`, `POST /api/admin/wallets/{id}/deduct`, `GET/PATCH /api/admin/submissions/{id}`, `GET /api/admin/profile/stats`
- **Observability**: `GET /health`, `GET /health/live`, `GET /health/ready` (`X-Request-ID` on all responses)

---

## 5. Security Audit & Dependency Scan Results

1. **Authentication & Secret Management**:
   - Production fail-fast guard (`Settings.validate_security_config()`) blocks startup when `ENVIRONMENT=production` uses the development `JWT_SECRET_KEY` (`<32` chars or known placeholder) or leaves `ENABLE_DEMO_SEED=true` with default demo passwords.
   - Demo quick-login buttons are omitted from frontend production bundles unless `VITE_ENABLE_DEMO_LOGIN=true` with explicit dev env vars.
   - JWT tokens moved from `localStorage` to `sessionStorage` with automatic `401` logout handling. *Residual XSS Consideration*: `sessionStorage` still remains readable by same-origin scripts if an XSS vulnerability were introduced; production deployments behind HTTPS should enforce a strict Content-Security-Policy (CSP) or migrate to `HttpOnly; SameSite=Lax` cookies.
2. **Brute-Force, Injection, & Upload Protection**:
   - IP-based sliding-window login rate limiter (`429 Too Many Requests`).
   - 10 MB PDF size cap, `%PDF-` magic-byte check, password-encrypted & scanned image-only PDF detection, sanitized filenames.
   - Untrusted document text fenced inside `<untrusted_applicant_data>` with directive sanitization.
3. **Dependency Audit Results (Observed)**:
   - `npm audit` (`frontend/`): **`0` known vulnerabilities**.
   - `pip-audit --local` (`backend/venv`): Reported `5` known advisories on `chromadb 1.5.9` (`PYSEC-2026-311` x2, `PYSEC-2026-3813`, `PYSEC-2026-3814`, `PYSEC-2026-3815`) with **no published upstream fix version** at scan time (`Fix Versions` empty). All other Python packages had `0` reported vulnerabilities.

---

## 6. Database Evaluation (SQLite WAL vs PostgreSQL)

- Local and single-node deployments use **SQLite in WAL mode (`busy_timeout=5000`)** managed via **Alembic** (`backend/alembic.ini`).
- Both `backend/app/database.py` and `backend/alembic/env.py` support `postgresql+psycopg://` `DATABASE_URL` directly via SQLAlchemy 2.0 + Alembic batch-compatible migrations, enabling horizontal scaling when concurrent write load outgrows single-instance SQLite without code changes.

---

## 7. Known Limitations

1. **Scanned/Image-Only PDFs**: Scanned PDFs lacking an embedded text layer are explicitly detected and rejected (`HTTP 422 OCR_REQUIRED`) rather than silently succeeding with empty attributes; OCR (e.g., Tesseract / Vision OCR) is not enabled in the default runtime to keep deployment lightweight.
2. **Single-Process Login Rate Limiter**: The in-memory sliding-window rate limiter protects single-instance deployments; multi-worker horizontal scaling should back this with Redis.
3. **Demo Scenario Integrity**: `malnad_spice_cold_storage` intentionally preserves skipped Steps 3 & 4 (`fire_noc_status="MISSING"`, `claims_history="UNVERIFIED"`) to demonstrate explicit missing-data handling.
4. **Upstream Dependency Advisories**: `chromadb 1.5.9` carries 5 PYSEC advisories (`PYSEC-2026-311` x2, `PYSEC-2026-3813`, `PYSEC-2026-3814`, `PYSEC-2026-3815`) with no upstream fix release available at scan time.
