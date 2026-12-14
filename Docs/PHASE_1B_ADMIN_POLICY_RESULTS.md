# PHASE 1B — ADMIN POLICY CONFIGURATION CONSISTENCY RESULTS

- **Scope:** `FIND-04` (Admin UI ↔ Backend Parameter Schema Mismatch) & UI parameter alignment (`FIND-12` UI side).
- **Files Modified:**
  - `backend/app/routers/admin.py` (`GET /api/admin/guidelines/param-schema`, `PolicyParamDescriptorOut`, `PolicyParamSchemaOut`)
  - `frontend/src/types/omniRisk.ts` (`PolicyParamDescriptor`, `PolicyParamSchemaResponse`)
  - `frontend/src/api/client.ts` (`getGuidelineParamSchema`)
  - `frontend/src/pages/AdminPortal.tsx` (fixed `CLAUSE_PARAM_KEYS`, consumes live `/api/admin/guidelines/param-schema`, shows active values & bounds, validates types client-side & surfaces 422 errors cleanly)
- **New Regression Suite:** `backend/tests/test_phase1b_admin_policy.py`

---

## A. Root Cause & Fix Summary

Previously, `frontend/src/pages/AdminPortal.tsx` hardcoded stale parameter keys for `CL-2.1`, `CL-2.2`, `CL-5.1`, and `CL-7.1` (`expired_noc_max_days`, `sprinkler_mandatory_area_sqft`, `high_loss_ratio_count_3yr`, `skipped_docs_risk_floor`) that **did not exist** in backend `PolicyParameters` / `CLAUSE_PARAM_MAP` (`backend/app/services/underwriting/rule_registry.py`), producing guaranteed `422 Unprocessable Entity` failures when Admins saved edits on those clauses, while hiding 7 genuinely configurable clauses (`CL-3.2`, `CL-3.3`, `CL-4.1`, `CL-5.2`, `CL-6.1`, `CL-6.2`, `CL-7.4`).

**Resolution:**
1. Exposed `GET /api/admin/guidelines/param-schema` (Admin-only, `require_admin`) introspecting `CLAUSE_PARAM_MAP` and `PolicyParameters.model_fields` as the single authoritative schema source (including `type`, `current_value`, `default_value`, `gt`, `ge`, `lt`, `le`).
2. Synced `AdminPortal.tsx`'s `CLAUSE_PARAM_KEYS` 1:1 with `CLAUSE_PARAM_MAP` and wired `paramSchema` fetching in `loadData()`, displaying live active values, bounds, and saving via `PUT /api/admin/guidelines/{clause_id}` with automatic refresh of `PolicyVersion` and `paramSchema`.
3. Enforced a Python contract test (`test_frontend_admin_portal_keys_match_backend_clause_param_map`) parsing `AdminPortal.tsx` against `CLAUSE_PARAM_MAP` so future key drift fails CI immediately.

---

## B. Authoritative Configurable Clause Table (11 Clauses, 22 Parameters)

| Clause ID | Backend Parameter Key | Type | Validation Bounds & Cross-Rules | Exposed in Admin UI? |
|---|---|---|---|---|
| `CL-1.1` | `bsus_max_inr` | `float` | `> 0`; `bsus_max_inr < blus_max_inr <= iar_min_inr` | **Yes** |
| `CL-1.1` | `blus_max_inr` | `float` | `> 0`; `bsus_max_inr < blus_max_inr <= iar_min_inr` | **Yes** |
| `CL-1.1` | `iar_min_inr` | `float` | `> 0`; `blus_max_inr <= iar_min_inr` | **Yes** |
| `CL-1.1` | `bsus_deductible_inr` | `int` | `>= 1000` | **Yes** |
| `CL-1.1` | `blus_deductible_inr` | `int` | `>= 1000` | **Yes** |
| `CL-1.1` | `sfsp_deductible_inr` | `int` | `>= 5000` | **Yes** |
| `CL-1.1` | `iar_deductible_inr` | `int` | `>= 5000` | **Yes** |
| `CL-1.2` | `bsus_blus_underinsurance_tolerance_pct` | `float` | `> 0`, `<= 50.0` | **Yes** |
| `CL-1.2` | `sfsp_iar_underinsurance_tolerance_pct` | `float` | `> 0`, `<= 50.0` | **Yes** |
| `CL-3.2` | `sprinkler_area_threshold_sqft` | `float` | `> 0` | **Yes** *(Newly Exposed)* |
| `CL-3.3` | `cea_audit_sum_insured_threshold_inr` | `float` | `> 0` | **Yes** *(Newly Exposed)* |
| `CL-4.1` | `rcc_max_age_years` | `int` | `>= 5`, `<= 100` | **Yes** *(Newly Exposed)* |
| `CL-4.1` | `non_rcc_loading_min_age_years` | `int` | `>= 1`, `<= 50`; `<= non_rcc_max_age_years` | **Yes** *(Newly Exposed)* |
| `CL-4.2` | `rcc_max_age_years` | `int` | `>= 5`, `<= 100` | **Yes** |
| `CL-4.2` | `non_rcc_max_age_years` | `int` | `>= 5`, `<= 80`; `>= non_rcc_loading_min_age_years`, `<= non_rcc_decline_age_years` | **Yes** |
| `CL-4.2` | `non_rcc_decline_age_years` | `int` | `>= 10`, `<= 100`; `>= non_rcc_max_age_years` | **Yes** *(Newly Exposed)* |
| `CL-5.1` | `moderate_stfi_deductible_inr` | `int` | `>= 5000` | **Yes** *(Fixed Key)* |
| `CL-5.1` | `high_stfi_deductible_inr` | `int` | `>= 5000` | **Yes** *(Fixed Key)* |
| `CL-5.2` | `seismic_high_deductible_inr` | `int` | `>= 5000` | **Yes** *(Newly Exposed)* |
| `CL-5.2` | `seismic_structural_check_age_years` | `int` | `>= 5`, `<= 80` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `minor_claim_max_loss_inr` | `float` | `>= 0` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `high_risk_claims_count_threshold` | `int` | `>= 0`, `<= 20`; `< decline_claims_count_threshold` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `high_risk_loss_threshold_inr` | `float` | `>= 0` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `decline_claims_count_threshold` | `int` | `>= 1`, `<= 50`; `> high_risk_claims_count_threshold` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `decline_loss_threshold_inr` | `float` | `>= 0` | **Yes** *(Newly Exposed)* |
| `CL-6.1` | `claims_elevated_deductible_inr` | `int` | `>= 5000` | **Yes** *(Newly Exposed)* |
| `CL-6.2` | `rsmd_deductible_inr` | `int` | `>= 5000` | **Yes** *(Newly Exposed)* |
| `CL-7.4` | `unverified_claims_min_deductible_inr` | `int` | `>= 5000` | **Yes** *(Newly Exposed)* |

*(Removed invalid UI mappings: `CL-2.1`, `CL-2.2`, `CL-7.1`, and erroneous keys previously on `CL-5.1`.)*
