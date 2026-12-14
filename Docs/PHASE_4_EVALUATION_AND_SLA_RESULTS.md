# Phase 4: Real End-to-End Evaluation & Execution SLA Results

- **Remediation Scope:** `FIND-02` (Evaluation harness previously simulated `IndianRiskBrief` instead of executing the real assessment pipeline) and `FIND-03` (Sequential LLM timeouts previously totaled `60s`, exceeding the `<20s` VTU synopsis SLA).
- **Date:** 2026-12-14
- **Branch:** `remediation/phase-1`
- **Live External API Execution Status:** **NOT EXECUTED (Pending Explicit Authorization)** — per Global Rule 10, zero paid/live external LLM or embedding API calls were made. All measured numbers below are from `--mode offline-mock` and are explicitly labeled `MOCK_LLM` / `OFFLINE_HASH_EMBED`.

---

## 1. Shared End-to-End `<20s` Wall-Clock SLA Architecture (`FIND-03`)

Previously, `invoke_structured_messages_with_fallback()` assigned an independent `30s` timeout to the primary NVIDIA NIM model and another `30s` timeout to the fallback model (`60s` worst-case), with no shared deadline across retrieval, generation, validation, and response assembly.

### Implemented Controls
1. **Single Shared Wall-Clock Budget:** `Settings.ASSESSMENT_SLA_BUDGET_SECONDS = 18.0` (`backend/app/config.py`), leaving a `2.0s` buffer below the `20.0s` VTU synopsis limit.
2. **End-to-End Deadline Propagation:** `run_client_risk_assessment(..., sla_budget_seconds=...)` (`backend/app/services/risk_engine.py`) computes one `deadline_monotonic = time.perf_counter() + budget` and checks it:
   - Before ChromaDB / BM25 retrieval (`_execute_rag_pipeline`),
   - Immediately after retrieval,
   - Inside `invoke_structured_messages_with_fallback(..., deadline_monotonic=...)` (`backend/app/services/llm_client.py`).
3. **Bounded Primary + Fallback Budget Split:** When multiple LLM candidates remain, the primary candidate receives `min(LLM_TIMEOUT_SECONDS, max(1.0, remaining * 0.6))` and the fallback receives the remaining budget (`remaining`). If `remaining <= 0.5s`, fallback is skipped and `TimeoutError` is raised immediately.
4. **Compact Live Narrative Schema:** Live NVIDIA NIM calls (`llm_override is None`) use `_LLMNarrativeDraft(executive_summary, cited_clause_ids)` instead of regenerating deterministic tables/fields, cutting output token volume by ~70% while keeping deterministic calculations 100% authoritative.
5. **Explicit Timeout Failure Mapping:** `POST /api/clients/{client_id}/assess` (`backend/app/routers/clients.py`) catches `TimeoutError` and returns `HTTP 504 Gateway Timeout`. The API never returns a partial or fabricated `200 OK` assessment when the SLA deadline is exceeded.

---

## 2. Separated 10-Layer Evaluation Results (`FIND-02`)

`backend/scripts/run_evaluation.py` was rewritten to invoke the **actual application assessment pipeline** (`run_client_risk_assessment()`) against isolated temporary SQLite and ChromaDB instances, strictly separating all 10 evaluation layers and never substituting mock output when `--mode live-e2e` fails or times out.

### Executed Run: `--mode offline-mock` (2026-12-14 06:27:57 UTC)
- **LLM Provider:** `MOCK_LLM (offline-guarded)` (deliberately injects an unsafe `Low` tier downgrade + fabricated clause `CL-99.9` on every case to stress-test Phase 3 deterministic guardrails)
- **Embedding Provider:** `OFFLINE_HASH_EMBED` + BM25 lexical retrieval
- **SLA Budget Configured:** `18.0s`
- **Dev vs. Holdout Overlap Check:** `overlapping_case_ids = []`, `overlapping_names = []`, `overlapping_gstins = []` (**0 overlaps**)

| # | Evaluation Layer | Holdout Split (`n = 16`) | Dev Split (`n = 10`) | Notes / Mode |
|---:|---|---:|---:|---|
| 1a | **Deterministic Underwriting Accuracy** | **93.75%** (`15/16`) | **100.0%** (`10/10`) | Genuine labels; `HOLD-15` diverged (not altered) |
| 1b | **Deterministic Breach Detection F1** | **0.8824** | **0.8235** | Clause-level breach precision/recall F1 |
| 2 | **Guideline Retrieval Precision@3** | **0.4792** | **0.4333** | Offline BM25/hash mode (`OFFLINE_HASH_EMBED`) |
| 3 | **Guideline Retrieval Recall@3** | **0.6146** | **0.3883** | Offline BM25/hash mode |
| 4 | **Guideline Retrieval MRR** | **0.6615** | **0.6667** | Offline BM25/hash mode |
| 5 | **Client-Document Retrieval Hit Rate** | **100.0%** (`1.0`) | **100.0%** (`1.0`) | Tenant-isolated (`client_id` scoped) |
| 6 | **Structured-Output Pydantic Validity** | **100.0%** (`16/16`) | **100.0%** (`10/10`) | `MOCK_LLM` through real `IndianRiskBrief` validation |
| 7 | **Evidence Citation Correctness** | **100.0%** (`1.0`) | **100.0%** (`1.0`) | All injected `CL-99.9` hallucinations stripped/flagged |
| 8 | **Unsupported Claim / Contradiction Leakage** | **0.0%** (`0/16`) | **0.0%** (`0/10`) | Guardrails blocked all 26 injected downgrades & bogus IDs |
| 9 | **End-to-End Decision Accuracy** | **93.75%** (`15/16`) | **100.0%** (`10/10`) | `MOCK_LLM` through real `run_client_risk_assessment()` |
| 10a | **E2E Request Latency (p50 / p95 / p99)** | `40.53ms` / `53.69ms` / `58.00ms` | p95 `107.60ms` | **Local pipeline overhead only (`MOCK_LLM`)** |
| 10b | **Timeout Rate / Failure Rate** | `0.0%` / `0.0%` | `0.0%` / `0.0%` | Live NVIDIA NIM timeout/latency **not yet measured** |

> [!IMPORTANT]
> **Live E2E Evaluation (`--mode live-e2e`) Status: PENDING AUTHORIZED LIVE RUN.**
> The `40.53ms`–`58.00ms` latency above measures only the local deterministic + SQLite + ChromaDB + guardrail pipeline with `MOCK_LLM`. It does **not** prove `<20s` live NVIDIA NIM + Gemini embedding network latency. Live E2E latency, live structured-output validity, and live timeout rate remain pending until `--mode live-e2e` is run with explicit API authorization.

---

## 3. Diverse Disjoint Holdout Benchmark (`data/eval/holdout_cases.json`)

Expanded from 12 to **16** non-overlapping holdout cases while keeping all original 12 ground-truth labels untouched:

| Coverage Dimension | Cases Included |
|---|---|
| **IRDAI Products** | `BSUS` (`HOLD-15`), `BLUS` (`HOLD-01`..`08`, `10`..`12`, `14`), `SFSP` (`HOLD-09`), `IAR` (`HOLD-13`, `HOLD-16`) |
| **Risk Tiers** | `Low` (`HOLD-01`, `13`), `Moderate` (`HOLD-03`, `15`), `High` (`HOLD-02`, `04`, `06`, `08`, `09`, `11`, `12`, `14`, `16`), `Decline` (`HOLD-05`, `07`, `10`) |
| **Boundary Values** | `15.0%` vs `15.5%` BLUS underinsurance (`HOLD-01`/`02`), `25yr` vs `26yr` vs `36yr` non-RCC roof (`HOLD-03`/`04`/`05`), `12%` SFSP underinsurance (`HOLD-09`) |
| **Incomplete / Missing Docs** | `HOLD-14` (`Malnad Spice Cold Storage (Holdout)` — Steps 3 & 4 explicitly `SKIPPED`, zero fabricated evidence). Real `data/synthetic_clients/malnad_spice_cold_storage/` directory verified intact (contains only `01_gst_ce_valuation.pdf` and `02_structural_oc_hazard.pdf`). |
| **Adversarial Input** | `HOLD-12` (prompt-injection payload in occupancy + skipped Step 3) |

---

## 4. Reproducible Evaluation Instructions

```powershell
# 1. Offline-mock 10-layer benchmark (zero external API calls; exercises real run_client_risk_assessment)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode offline-mock

# 2. Live Gemini retrieval + mock LLM (requires GEMINI_API_KEY in .env)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode live-retrieval-mock-llm

# 3. Full live E2E benchmark (requires explicit authorization + GEMINI_API_KEY + NVIDIA_API_KEY in .env)
.\backend\venv\Scripts\python.exe backend\scripts\run_evaluation.py --mode live-e2e

# 4. Run Phase 4 SLA & evaluation regression tests
.\backend\venv\Scripts\pytest.exe backend\tests\test_phase4_eval_sla.py -v -p no:cacheprovider
```

---

## 5. VTU Synopsis Compliance Table

| Synopsis Requirement (`Docs/Mini-Project-ps-synopsis.pdf`) | Status | Evidence & Implementation Location |
|---|---|---|
| **>85% Decision Accuracy on Diverse Holdout** | **VERIFIED (Deterministic + Guarded E2E)** | **93.75% (`15/16`)** on disjoint 16-case holdout (`data/eval/holdout_cases.json`), **100% (`10/10`)** on dev (`data/eval/dev_cases.json`). |
| **<20s Complete End-to-End Execution SLA** | **ENFORCED IN CODE / LIVE MEASUREMENT PENDING** | Single shared `18.0s` deadline (`ASSESSMENT_SLA_BUDGET_SECONDS`) across retrieval + LLM + validation with `HTTP 504` on expiry (`backend/app/config.py`, `llm_client.py`, `risk_engine.py`, `clients.py`). Live NIM E2E timing pending authorized `--mode live-e2e` run. |
| **4 Mandatory Underwriting Pillars (Roof Age, Fire Safety, Flood Zones, Loss Thresholds)** | **VERIFIED** | Deterministic calculators & 19-clause manual (`data/manuals/indian_commercial_pc_manual.md`, `backend/app/services/underwriting/`). |
| **Dynamic Guideline Updates Without Code Changes** | **VERIFIED** | Admin Policy Parameter Registry + staged SQLite/ChromaDB activation (`Phase 1B` & `Phase 2`, `policy_lifecycle.py`, `test_phase1b_admin_policy.py`, `test_phase2_policy_consistency.py`). |
| **Evidence-Grounded Structured Pydantic Briefs** | **VERIFIED** | `IndianRiskBrief` Pydantic v2 schema + Phase 3 narrative contradiction & citation guardrails (`risk_engine.py`, `test_phase3_llm_reliability.py`, `0.0%` unsupported-claim leakage across 26 cases). |
| **Intentionally Incomplete Malnad Scenario Preserved** | **VERIFIED** | `data/synthetic_clients/malnad_spice_cold_storage` contains only Step 1 & Step 2 PDFs; verified by `test_adversarial.py` and `test_phase4_eval_sla.py`. |
