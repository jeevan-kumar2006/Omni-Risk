---
description: Execute end-to-end API tests across all 5 Indian client scenarios (including skipped steps and live Admin rule updates) and verify <10s synthesis latency and Pydantic schema compliance.
---

# `/demo-verify` — End-to-End Multi-Tenant & SLA Verification Workflow

Follow these steps to verify all 5 Indian MSME scenarios, multi-tenant RBAC isolation, skipped-document governance, live Admin rule updates, Pydantic v2 `IndianRiskBrief` compliance, and `<10s` synthesis latency.

## Prerequisites
- Backend FastAPI server running (`uvicorn app.main:app --port 8000`) with `GEMINI_API_KEY` configured.
- Startup lifespan seeder has initialized `./omni_risk.db` and `./chroma_data`.

## Steps

1. **Verify Ephemeral Startup Seeding & Auth RBAC**
   - Login as `admin@omnirisk.in` (`ADMIN`) and `priya.underwriter@omnirisk.in` (`UNDERWRITER`) via `POST /api/auth/login`.
   - Confirm `UNDERWRITER` receives `403 Forbidden` when calling `POST /api/admin/guidelines/upload`.
   - Confirm cross-tenant isolation: a second underwriter account cannot access or assess `priya`'s `client_id` (`403`/`404`).

2. **Run All 5 Indian MSME Scenarios (`POST /api/clients/{id}/assess`)**
   - Run the automated verification suite:
     ```powershell
     .\backend\venv\Scripts\python.exe backend\scripts\verify_demo_scenarios.py
     ```
   - Assert for every scenario:
     - HTTP `200 OK` and valid `IndianRiskBrief` Pydantic v2 schema.
     - `execution_time_ms < 10000` (strictly `< 20000` SLA ceiling).
     - Every `guideline_breaches[].clause_id` exists in `retrieved_evidence[].clause_id`.
   - Scenario assertions:
     1. **Bengaluru IT Park Office** -> `recommended_irdai_product == "BSUS"`, `overall_risk_tier == "Low"`, `0` critical breaches.
     2. **Mysuru Rice Mill** -> `recommended_irdai_product == "BLUS"`, `overall_risk_tier == "Moderate"`.
     3. **Peenya Garment Unit** -> `recommended_irdai_product == "BLUS"`, `overall_risk_tier == "High"`, flags `CL-4.2` (28-yr roof), `CL-3.1` (expired Fire NOC), `CL-1.2` (20% underinsurance), and prior claims without sprinklers.
     4. **Ankleshwar Chemical Godown** -> `recommended_irdai_product == "SFSP"`, `overall_risk_tier == "Decline"`.
     5. **Malnad Spice Cold Storage (Skipped Docs)** -> `recommended_irdai_product == "BLUS"`, `overall_risk_tier == "High"`, `skipped_documents` lists Steps 3 & 4, `applicable_deductible_inr >= 10000`, mandatory Fire NOC binding condition present.

3. **Verify Live What-If JSON Edit & Zero-Code Admin Rule Update**
   - Update Bengaluru IT Park `building_age_years` from `6` to `30` (and `roof_construction` to `"Asbestos"`) via `PATCH /api/clients/{id}/steps/2` -> Re-run `/assess` -> Confirm risk tier escalates immediately in `<10s`.
   - As `ADMIN`, update a guideline clause via `PUT /api/admin/guidelines/CL-4.2` (e.g., lower max roof age from `25` to `15` years) -> Re-run Mysuru Rice Mill (18-yr Metal Sheet roof) -> Confirm `CL-4.2` breach now triggers without modifying application code.
   - Restore `CL-4.2` and Bengaluru IT Park back to baseline demo state.

4. **Check OpenAPI Docs & Frontend Build**
   - Confirm `GET /docs` returns HTTP `200` with complete FastAPI Swagger UI.
   - Confirm `frontend` TypeScript build (`npm run build`) completes with zero errors.
