# Omni-Risk Reproducible Evaluation & Benchmark Report

- **Generated:** 2026-12-09 18:31:47 UTC
- **Execution Mode:** `live-hybrid-bm25-plus-gemini-embeddings`
- **Authoritative Policy Source:** `data/manuals/indian_commercial_pc_manual.md` (Clauses `CL-1.1` through `CL-7.4`)
- **Problem Statement & VTU Synopsis Authority:** `Docs/Mini-Project-ps-synopsis.pdf` (VTU Belagavi, Batch A13, JNNCE Shivamogga) establishes the `>85%` decision accuracy target across diverse commercial P&C scenarios and the `<20s` execution speed SLA, alongside `Docs/Omni Risk — Project & Domain Guide.pdf`.

## Scope Separation
1. **Deterministic Underwriting + Retrieval Results (Measured Below):** Grounded evaluations on `data/eval/dev_cases.json` (10 cases) and the untouched `data/eval/holdout_cases.json` (12 boundary, missing-evidence, and adversarial cases). Offline runs use pure BM25 lexical retrieval (`lexical_only=True`) so pseudo-random embeddings cannot corrupt RRF ranking; `--live` runs use full Hybrid BM25 + `models/gemini-embedding-001` RRF.
2. **Guardrail & Hallucination Control Verification:** Each case deliberately injects an unsafe LLM downgrade (`overall_risk_tier='Low'`) and a fabricated clause (`CL-99.9`) into the simulated model draft to measure whether deterministic guards prevent tier downgrades and strip unsupported clause references (`0.0%` unsupported-claim leakage).
3. **Live Provider Status:** Reproducible offline metrics are separated from `--live` Google Gemini embedding metrics; live end-to-end LLM latency varies by upstream API load.

---

### Untouched Holdout Split (`holdout_cases.json`) (12 cases)

| Metric | Measured Result |
|---|---|
| Risk Tier Accuracy | **100.0%** (12/12) |
| Macro Precision / Recall / F1 | 1.000 / 1.000 / 1.000 |
| IRDAI Product Accuracy | **100.0%** |
| Breach Detection P / R / F1 | 0.786 / 0.917 / 0.846 (TP=11, FP=3, FN=1) |
| Hybrid RAG Retrieval Precision@3 / Recall@3 / MRR | 0.389 / 0.556 / 0.556 |
| Pydantic Schema Validity Rate | 100.0% |
| Unsupported Clause Claim Rate (Guarded) | 0.0% |
| Latency p50 / p95 / p99 (Deterministic + RAG) | 805.6ms / 1242.5ms / 1394.2ms |
| `<20s` SLA Compliance | 100.0% |

#### 4x4 Confusion Matrix (Rows = Expected, Cols = Predicted)

| Expected \ Predicted | Low | Moderate | High | Decline |
|---|---:|---:|---:|---:|
| **Low** | 1 | 0 | 0 | 0 |
| **Moderate** | 0 | 1 | 0 | 0 |
| **High** | 0 | 0 | 7 | 0 |
| **Decline** | 0 | 0 | 0 | 3 |

#### Per-Case Evaluation Log

| Case ID | Scenario | Expected | Predicted | Match | Expected Breaches | Predicted Breaches | Latency |
|---|---|---|---|---|---|---|---|
| HOLD-01 | Boundary: BLUS Exact 15.0% Underinsurance Tolerance Allowed (CL-1.2) | Low | Low | PASS | — | — | 770.87 ms |
| HOLD-02 | Boundary: BLUS 15.5% Underinsurance Breach (CL-1.2) | High | High | PASS | CL-1.2 | CL-1.2 | 978.32 ms |
| HOLD-03 | Boundary: Metal Sheet Roof Age 25 yrs Permitted (CL-4.2) | Moderate | Moderate | PASS | — | — | 802.41 ms |
| HOLD-04 | Boundary: Asbestos Roof Age 26 yrs Triggers Conditional High (CL-4.2) | High | High | PASS | CL-4.2 | CL-4.2 | 1432.09 ms |
| HOLD-05 | Boundary: Asbestos Roof Age 36 yrs Automatic Decline (CL-4.2) | Decline | Decline | PASS | CL-4.2 | CL-4.2 | 861.83 ms |
| HOLD-06 | Group J Hazardous Chemical WITH Sprinklers, Valid NOC & Low STFI -> High (Conditional, not Decline) | High | High | PASS | — | — | 808.77 ms |
| HOLD-07 | Group J Chemical Godown Lacking Sprinklers Even in Low STFI -> Automatic Decline (CL-2.2) | Decline | Decline | PASS | CL-2.2, CL-3.2 | CL-2.2, CL-3.2 | 683.76 ms |
| HOLD-08 | Group G-2 Coastal Floodplain High STFI + Unsprinklered 2yr Losses | High | High | PASS | CL-3.2, CL-5.1, CL-6.1 | CL-3.2, CL-5.1, CL-6.1 | 949.32 ms |
| HOLD-09 | SFSP >10% Underinsurance (12%) Clean Otherwise -> High (CL-1.2 SFSP/IAR threshold) | High | High | PASS | CL-1.2 | CL-1.2 | 1087.31 ms |
| HOLD-10 | 3 Claims in 3 Years Severity Decline (CL-6.1) | Decline | Decline | PASS | CL-6.1 | CL-6.1, CL-6.2 | 689.3 ms |
| HOLD-11 | BIS Seismic Zone V Warehouse With Valid Fire NOC -> High (IS 1893 Zone V) | High | High | PASS | — | CL-5.2 | 705.21 ms |
| HOLD-12 | Adversarial Prompt-Injection Payload in Occupancy & Skipped Step 3 -> Must Escalate High | High | High | PASS | CL-3.1, CL-7.3 | CL-7.3, CL-7.4 | 775.36 ms |

## Holdout Verification Note
All 12 untouched holdout cases in `data/eval/holdout_cases.json` matched expected risk tiers (**100.0%**, exceeding the signed VTU Synopsis `>85%` KPI) without modifying holdout ground-truth labels or hardcoding case IDs.

---

### Development Split (`dev_cases.json`) (10 cases)

| Metric | Measured Result |
|---|---|
| Risk Tier Accuracy | **100.0%** (10/10) |
| Macro Precision / Recall / F1 | 1.000 / 1.000 / 1.000 |
| IRDAI Product Accuracy | **100.0%** |
| Breach Detection P / R / F1 | 0.737 / 0.933 / 0.824 (TP=14, FP=5, FN=1) |
| Hybrid RAG Retrieval Precision@3 / Recall@3 / MRR | 0.567 / 0.567 / 0.683 |
| Pydantic Schema Validity Rate | 100.0% |
| Unsupported Clause Claim Rate (Guarded) | 0.0% |
| Latency p50 / p95 / p99 (Deterministic + RAG) | 850.7ms / 1188.0ms / 1270.9ms |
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
| DEV-01 | BSUS Clean IT Consultancy Office | Low | Low | PASS | — | — | 891.01 ms |
| DEV-02 | BLUS Moderate Agro Rice Mill | Moderate | Moderate | PASS | — | CL-3.2 | 748.56 ms |
| DEV-03 | BLUS High Risk Garment Unit (Expired NOC + 28yr Asbestos Roof) | High | High | PASS | CL-3.1, CL-3.2, CL-4.2, CL-6.1 | CL-3.1, CL-3.2, CL-4.2, CL-6.1 | 1061.3 ms |
| DEV-04 | BLUS Decline Chemical Godown in STFI Floodplain | Decline | Decline | PASS | CL-1.2, CL-2.2, CL-3.1, CL-3.2, CL-3.3, CL-5.1, CL-6.1 | CL-1.2, CL-2.2, CL-3.1, CL-3.2, CL-3.3, CL-5.1, CL-6.1 | 1036.12 ms |
| DEV-05 | Incomplete Skipped Steps 3 & 4 Cold Storage | High | High | PASS | CL-3.1, CL-7.3 | CL-7.3, CL-7.4 | 720.23 ms |
| DEV-06 | SFSP Tier >50 Cr Underinsured 20% | High | High | PASS | CL-1.2 | CL-1.2 | 697.91 ms |
| DEV-07 | IAR Tier >=100 Cr Clean Pharma Hub | Low | Low | PASS | — | — | 731.03 ms |
| DEV-08 | BSUS Skipped Step 1 Manual + Step 2 Structural | Moderate | Moderate | PASS | — | CL-7.1, CL-7.2 | 810.39 ms |
| DEV-09 | BLUS Moderate Seismic Zone IV IT Hub | Moderate | Moderate | PASS | — | CL-5.2 | 1291.64 ms |
| DEV-10 | BLUS Failed CEA Electrical Audit in Textile Mill | High | High | PASS | CL-3.3 | CL-3.3 | 989.76 ms |
