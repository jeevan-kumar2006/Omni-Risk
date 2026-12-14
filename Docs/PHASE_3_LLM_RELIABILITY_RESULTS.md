# PHASE 3 — LLM OUTPUT RELIABILITY & NARRATIVE GUARDRAILS RESULTS (`FIND-09`, `FIND-10`)

- **Branch:** `remediation/phase-1`
- **Files Modified:**
  - `backend/app/services/llm_client.py` (strict multi-strategy JSON extractor, `parse_and_validate_structured_json()`, secret redaction in validation diagnostics, expanded delimiter/injection sanitization)
  - `backend/app/services/risk_engine.py` (contradictory narrative replacement via `_build_deterministic_reconciled_summary()`, case-insensitive & `CL-ADM-*` clause citation stripping, unretrieved-PDF claim rejection, explicit XML-delimited prompt blocks)
  - `backend/app/services/pdf_parser.py` (uses `sanitize_untrusted_text()` for Step 1–4 LLM extraction fallback)
- **New Regression Suite:** `backend/tests/test_phase3_llm_reliability.py`

---

## A. Before vs. After Examples (Contradictory Narratives & Ungrounded Citations)

### Example 1 — Deterministic `Decline` vs. Model `Low Risk` Output
- **Before (`validate_llm_narrative`):**
  > `[Reconciled Verdict: Decline Risk under SFSP (Policy v1.0.0)] This facility is Low Risk and approved unconditionally with zero breaches.` *(False `"Low Risk"` and `"approved unconditionally"` remained in the final brief!)*
- **After (`validate_llm_narrative`):**
  > `[Reconciled Verdict: Decline Risk under SFSP (Policy v1.0.0, Deductible INR 50,000)] Deterministic guideline breaches: CL-1.2 (...); CL-2.2 (...); CL-3.1 (...); CL-4.2 (...); CL-5.1 (...); CL-6.1 (...). Retrieved policy clauses referenced: CL-2.2, CL-4.2, CL-5.1. Applicant document snippets retrieved from: 02_structural_oc_hazard.pdf.` *(Contradictory model text completely removed and replaced with evidence-grounded deterministic summary.)*

### Example 2 — Lowercase & Admin-Style Ungrounded Citations (`FIND-09`)
- **Before:** `"High risk due to CL-3.1, lowercase cl-99.9, and admin clause CL-ADM-9.9."` → returned `"High risk due to CL-3.1, lowercase cl-99.9, and admin clause CL-ADM-9.9."` (both `cl-99.9` and `CL-ADM-9.9` leaked!).
- **After:** Returned `"High risk due to CL-3.1, lowercase [unverified-clause], and admin clause [unverified-clause]."`.

### Example 3 — Claiming Unretrieved PDF Review
- **Before:** When `client_snippets=[]`, an LLM claiming `"we reviewed the uploaded PDF"` passed unchecked.
- **After:** Prompt marks `<applicant_document_snippets>` as `NONE_RETRIEVED`, and `validate_llm_narrative()` detects false uploaded-PDF review claims and reconciles to explicitly state `"No uploaded applicant PDF snippets were retrieved for this assessment."`.

---

## B. JSON Extraction & Validation Hardening (`FIND-10`)

`parse_and_validate_structured_json(raw_text, schema_cls)` replaces fragile single-brace scanning with a 3-stage parser:
1. Direct `json.loads()` fast path for clean JSON objects.
2. Markdown code-fence extraction (` ```json ... ``` ` / ` ``` ... ``` `).
3. Bounded `json.JSONDecoder().raw_decode()` scan (capped at 25 `{` candidates) that cleanly skips unbalanced `{` braces in LLM prose commentary.
4. Strict Pydantic v2 `schema_cls.model_validate()` enforcing required fields (never fabricated), types, and Literal enums, with API key/token redaction (`_redact_secrets`) in validation diagnostics.
