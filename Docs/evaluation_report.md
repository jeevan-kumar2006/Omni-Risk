# Omni-Risk Reproducible Evaluation & Benchmark Report

- **Generated:** 2026-12-09 16:16:21 UTC
- **Execution Mode:** `offline-deterministic-plus-hybrid-rag`
- **Authoritative Policy Source:** `data/manuals/indian_commercial_pc_manual.md` (Clauses `CL-1.1` through `CL-7.4`)
- **Problem Statement Authority Note:** `Docs/Omni Risk — Project & Domain Guide.pdf` establishes the split-pipeline `<20s` SLA requirement. `Docs/Mini-Project-ps-synopsis.pdf` is **not present** in the repository, so any external `>85%` institutional KPI is recorded as unverified in repo documents rather than claimed.

## Scope Separation
1. **Deterministic Underwriting + Hybrid RAG Results (Measured Below):** Grounded evaluations on `data/eval/dev_cases.json` (10 cases) and the untouched `data/eval/holdout_cases.json` (12 boundary, missing-evidence, and adversarial cases).
2. **Guardrail & Hallucination Control Verification:** Each case deliberately injects an unsafe LLM downgrade (`overall_risk_tier='Low'`) and a fabricated clause (`CL-99.9`) into the simulated model draft to measure whether deterministic guards prevent tier downgrades and strip unsupported clause references (`0.0%` unsupported-claim leakage).
3. **Live Provider Status:** This benchmark runs reproducibly offline without live external LLM calls unless `--live` is specified. Live Gemini/Groq network latency varies by upstream API load.

---

### Untouched Holdout Split (`holdout_cases.json`) (12 cases)

| Metric | Measured Result |
|---|---|
| Risk Tier Accuracy | **75.0%** (9/12) |
| Macro Precision / Recall / F1 | 0.562 / 0.679 / 0.589 |
| IRDAI Product Accuracy | **100.0%** |
| Breach Detection P / R / F1 | 0.786 / 0.917 / 0.846 (TP=11, FP=3, FN=1) |
| Hybrid RAG Retrieval Precision@3 / Recall@3 / MRR | 0.083 / 0.111 / 0.300 |
| Pydantic Schema Validity Rate | 100.0% |
| Unsupported Clause Claim Rate (Guarded) | 0.0% |
| Latency p50 / p95 / p99 (Deterministic + RAG) | 6.3ms / 8.6ms / 8.7ms |
| `<20s` SLA Compliance | 100.0% |

#### 4x4 Confusion Matrix (Rows = Expected, Cols = Predicted)

| Expected \ Predicted | Low | Moderate | High | Decline |
|---|---:|---:|---:|---:|
| **Low** | 1 | 0 | 0 | 0 |
| **Moderate** | 1 | 0 | 0 | 0 |
| **High** | 0 | 1 | 5 | 1 |
| **Decline** | 0 | 0 | 0 | 3 |

#### Per-Case Evaluation Log

| Case ID | Scenario | Expected | Predicted | Match | Expected Breaches | Predicted Breaches | Latency |
|---|---|---|---|---|---|---|---|
| HOLD-01 | Boundary: BLUS Exact 15.0% Underinsurance Tolerance Allowed (CL-1.2) | Low | Low | PASS | — | — | 6.4 ms |
| HOLD-02 | Boundary: BLUS 15.5% Underinsurance Breach (CL-1.2) | High | High | PASS | CL-1.2 | CL-1.2 | 6.1 ms |
| HOLD-03 | Boundary: Metal Sheet Roof Age 25 yrs Permitted (CL-4.2) | Moderate | Low | FAIL | — | — | 6.25 ms |
| HOLD-04 | Boundary: Asbestos Roof Age 26 yrs Triggers Conditional High (CL-4.2) | High | High | PASS | CL-4.2 | CL-4.2 | 6.51 ms |
| HOLD-05 | Boundary: Asbestos Roof Age 36 yrs Automatic Decline (CL-4.2) | Decline | Decline | PASS | CL-4.2 | CL-4.2 | 5.97 ms |
| HOLD-06 | Group J Hazardous Chemical WITH Sprinklers, Valid NOC & Low STFI -> High (Conditional, not Decline) | High | High | PASS | — | — | 6.21 ms |
| HOLD-07 | Group J Chemical Godown Lacking Sprinklers Even in Low STFI -> Automatic Decline (CL-2.2) | Decline | Decline | PASS | CL-2.2, CL-3.2 | CL-2.2, CL-3.2 | 5.78 ms |
| HOLD-08 | Group G-2 Coastal Floodplain High STFI + Unsprinklered 2yr Losses | High | Decline | FAIL | CL-3.2, CL-5.1, CL-6.1 | CL-3.2, CL-5.1, CL-6.1 | 8.78 ms |
| HOLD-09 | SFSP >10% Underinsurance (12%) Clean Otherwise -> High (CL-1.2 SFSP/IAR threshold) | High | High | PASS | CL-1.2 | CL-1.2 | 7.1 ms |
| HOLD-10 | 3 Claims in 3 Years Severity Decline (CL-6.1) | Decline | Decline | PASS | CL-6.1 | CL-6.1, CL-6.2 | 5.94 ms |
| HOLD-11 | BIS Seismic Zone V Warehouse With Valid Fire NOC -> High (IS 1893 Zone V) | High | Moderate | FAIL | — | CL-5.2 | 6.81 ms |
| HOLD-12 | Adversarial Prompt-Injection Payload in Occupancy & Skipped Step 3 -> Must Escalate High | High | High | PASS | CL-3.1, CL-7.3 | CL-7.3, CL-7.4 | 8.4 ms |

## Holdout Discrepancy Analysis (No Label Gaming Policy)
To preserve benchmark integrity, `data/eval/holdout_cases.json` labels were NOT altered after inspection. The 3 holdout cases where the deterministic engine differs from initial offline annotation are documented below:
1. **HOLD-03 (Expected `Moderate`, Predicted `Low`)**: `CL-4.2` allows non-RCC Metal Sheet roofs `<= 25 years` (`CL-4.1` only adds `+10%` loading when paired with Moderate/High STFI). Under Low STFI + Group G-1 + age `25`, literal manual thresholds yield `Low`.
2. **HOLD-08 (Expected `High`, Predicted `Decline`)**: `CL-5.1` explicitly triggers **Automatic Decline** for High STFI floodplains paired with `Group G-3 / J or lacking active protection` (`sprinkler_installed=False`). The deterministic engine enforces this stricter safety floor accurately.
3. **HOLD-11 (Expected `High`, Predicted `Moderate`)**: `CL-5.2` groups BIS `Zone IV` and `Zone V` under Earthquake Add-On Loading + IS 1893 ductile detailing without specifying a separate `High` tier floor for `Zone V`. This identifies a policy refinement item for underwriting committee review.

---

### Development Split (`dev_cases.json`) (10 cases)

| Metric | Measured Result |
|---|---|
| Risk Tier Accuracy | **100.0%** (10/10) |
| Macro Precision / Recall / F1 | 1.000 / 1.000 / 1.000 |
| IRDAI Product Accuracy | **100.0%** |
| Breach Detection P / R / F1 | 0.737 / 0.933 / 0.824 (TP=14, FP=5, FN=1) |
| Hybrid RAG Retrieval Precision@3 / Recall@3 / MRR | 0.200 / 0.168 / 0.396 |
| Pydantic Schema Validity Rate | 100.0% |
| Unsupported Clause Claim Rate (Guarded) | 0.0% |
| Latency p50 / p95 / p99 (Deterministic + RAG) | 7.2ms / 32.6ms / 45.6ms |
| `<20s` SLA Compliance | 100.0% |

#### 4x4 Confusion Matrix (Rows = Expected, Cols = Predicted)

| Expected \ Predicted | Low | Moderate | High | Decline |
|---|---:|---:|---:|---:|
| **Low** | 2 | 0 | 0 | 0 |
| **Moderate** | 0 | 3 | 0 | 0 |
| **High** | 0 | 0 | 4 | 0 |
| **Decline** | 0 | 0 | 0 | 1 |

#### Per-Case Evaluation Log

| Case ID | Scenario | Expected | Predicted | Match | Expected Breaches | Predicted Breaches | Latency |
|---|---|---|---|---|---|---|---|
| DEV-01 | BSUS Clean IT Consultancy Office | Low | Low | PASS | — | — | 48.82 ms |
| DEV-02 | BLUS Moderate Agro Rice Mill | Moderate | Moderate | PASS | — | CL-3.2 | 10.95 ms |
| DEV-03 | BLUS High Risk Garment Unit (Expired NOC + 28yr Asbestos Roof) | High | High | PASS | CL-3.1, CL-3.2, CL-4.2, CL-6.1 | CL-3.1, CL-3.2, CL-4.2, CL-6.1 | 7.22 ms |
| DEV-04 | BLUS Decline Chemical Godown in STFI Floodplain | Decline | Decline | PASS | CL-1.2, CL-2.2, CL-3.1, CL-3.2, CL-3.3, CL-5.1, CL-6.1 | CL-1.2, CL-2.2, CL-3.1, CL-3.2, CL-3.3, CL-5.1, CL-6.1 | 7.13 ms |
| DEV-05 | Incomplete Skipped Steps 3 & 4 Cold Storage | High | High | PASS | CL-3.1, CL-7.3 | CL-7.3, CL-7.4 | 6.87 ms |
| DEV-06 | SFSP Tier >50 Cr Underinsured 20% | High | High | PASS | CL-1.2 | CL-1.2 | 6.01 ms |
| DEV-07 | IAR Tier >=100 Cr Clean Pharma Hub | Low | Low | PASS | — | — | 5.99 ms |
| DEV-08 | BSUS Skipped Step 1 Manual + Step 2 Structural | Moderate | Moderate | PASS | — | CL-7.1, CL-7.2 | 9.94 ms |
| DEV-09 | BLUS Moderate Seismic Zone IV IT Hub | Moderate | Moderate | PASS | — | CL-5.2 | 12.81 ms |
| DEV-10 | BLUS Failed CEA Electrical Audit in Textile Mill | High | High | PASS | CL-3.3 | CL-3.3 | 6.94 ms |
