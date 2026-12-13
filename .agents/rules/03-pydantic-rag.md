# 03 — Pydantic v2 Schemas & Dual-Namespace RAG Rules (Omni Risk)

> **Scope**: Strict Pydantic v2 data contracts for 4-step document extraction, explicit `SKIP` state handling, hybrid RAG query construction, and deterministic `IndianRiskBrief` output validation.

---

## 1. Strict Pydantic v2 Extraction Schemas (Steps 1–4)

Every onboarding step persists a validated Pydantic v2 JSON payload to SQLite. All field names below are **canonical** and MUST be used consistently across FastAPI, SQLAlchemy JSON columns, LangChain prompts, and TypeScript interfaces.

### Step 1 — Business Identity & Reinstatement Valuation (`Step1BusinessValuation`)
```python
class Step1BusinessValuation(BaseModel):
    gstin: str = Field(..., pattern=r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
    legal_entity_name: str
    pincode: str = Field(..., pattern=r"^[1-9][0-9]{5}$")
    occupancy_type: str  # e.g., "Garment Manufacturing Unit", "IT Park Office", "Rice Mill"
    reinstatement_value_inr: float = Field(..., gt=0)
    sum_insured_inr: float = Field(..., gt=0)
    valuation_status: Literal["VERIFIED", "UNVERIFIED"] = "VERIFIED"
    source_document: Optional[str] = None
```
- **Skip / Manual Fallback Behavior**: If the Chartered Engineer (CE) Valuation PDF is skipped, the underwriter supplies manual fallback values for `gstin`, `legal_entity_name`, `pincode`, `occupancy_type`, `reinstatement_value_inr`, and `sum_insured_inr`, and the backend MUST automatically set `valuation_status = "UNVERIFIED"`.
- **Derived Check**: Compute `underinsurance_pct = max(0.0, (reinstatement_value_inr - sum_insured_inr) / reinstatement_value_inr * 100)`.

### Step 2 — Building Construction & Geographic Hazard (`Step2BuildingHazard`)
```python
class Step2BuildingHazard(BaseModel):
    building_age_years: Optional[int] = Field(None, ge=0, le=150)
    roof_construction: Optional[Literal["RCC", "Asbestos", "Metal Sheet"]] = None
    floor_area_sqft: Optional[float] = Field(None, gt=0)
    bis_seismic_zone: Optional[Literal["Zone II", "Zone III", "Zone IV", "Zone V"]] = None
    stfi_flood_proximity: Optional[str] = None  # e.g., "Low (>5km)", "Moderate (Near Stormwater Drain)", "High (Riverine Floodplain <500m)"
    structural_docs: Literal["VERIFIED", "SKIPPED"] = "VERIFIED"
    source_document: Optional[str] = None
```
- **Skip Behavior**: If Step 2 is explicitly skipped, persist `structural_docs = "SKIPPED"` (null/manual optional fields). During assessment, this MUST trigger:
  - Recording `"Step 2: Structural & Building Hazard Report (OC)"` in `skipped_documents`.
  - Adding a mandatory conditional binding requirement for an **Independent Structural Stability & Roof Audit Certificate**.

### Step 3 — Fire Protection & Electrical Safety (`Step3FireSafety`)
```python
class Step3FireSafety(BaseModel):
    fire_noc_number: Optional[str] = None
    fire_noc_expiry_date: Optional[date] = None
    nbc_group: Optional[str] = None  # e.g., "Group E", "Group G-2", "Group H", "Group J"
    sprinkler_installed: Optional[bool] = None
    hydrant_status: Optional[str] = None  # e.g., "Operational Pressurized Ring", "Partial / Manual Extinguishers Only", "Not Installed"
    cea_electrical_audit_valid: Optional[bool] = None
    fire_noc_status: Literal["VALID", "EXPIRED", "MISSING"] = "VALID"
    source_document: Optional[str] = None
```
- **Expiry Check**: When parsed, if `fire_noc_expiry_date < date.today()`, deterministically set `fire_noc_status = "EXPIRED"`.
- **Skip Behavior**: If Step 3 is explicitly skipped, persist `fire_noc_status = "MISSING"`. During assessment, this MUST trigger:
  - Recording `"Step 3: State Fire Department NOC & Safety Audit"` in `skipped_documents`.
  - **Risk Escalation**: Cannot be rated `"Low"` (minimum `"High"` unless declined for other hazards).
  - Adding a mandatory binding condition: *"Submit valid State Fire Department NOC prior to policy activation."*

### Step 4 — Prior Claims Ledger (`Step4ClaimsLedger`)
```python
class Step4ClaimsLedger(BaseModel):
    prior_claims_count_3yr: Optional[int] = Field(None, ge=0)
    total_loss_inr: Optional[float] = Field(None, ge=0)
    peril_categories: list[str] = Field(default_factory=list)  # e.g., ["Fire - Electrical Short-Circuit", "STFI - Monsoon Inundation"]
    claims_history: Literal["VERIFIED", "UNVERIFIED"] = "VERIFIED"
    source_document: Optional[str] = None
```
- **Skip Behavior**: If Step 4 is explicitly skipped, persist `claims_history = "UNVERIFIED"`. During assessment, this MUST trigger:
  - Recording `"Step 4: 3-Year Prior Claims Ledger (Loss Run)"` in `skipped_documents`.
  - Conservative **loss-loading warning** in `mandatory_endorsements` / `conditional_binding_requirements`.
  - Default **standard `5%` excess / minimum `₹10,000` deductible** (`applicable_deductible_inr >= 10000`) unless a higher deductible is warranted by risk tier/product.

---

## 2. Hybrid Attribute & Document Query Builder Rules

- **NO Raw JSON Embedding**: NEVER pass `json.dumps(client_profile)` directly as a vector search query. Raw JSON braces, keys, and punctuation degrade cosine similarity in `models/gemini-embedding-001`.
- **Targeted Semantic Query Generation**: Build a list of 4–7 focused natural-language queries derived from the client's structured attributes and skip flags:
  1. **Product & Valuation Query**: e.g., `"IRDAI product threshold BSUS BLUS SFSP IAR sum insured ₹12 Crore underinsurance 15 percent"`
  2. **Occupancy & Building/Roof Query**: e.g., `"roof age limit 28 years Asbestos Metal Sheet occupancy Garment Manufacturing Unit NBC Group G-2"`
  3. **Fire NOC & Protection Query**: e.g., `"State Fire NOC expired missing automatic sprinkler hydrant requirement CEA electrical safety audit"`
  4. **STFI & Seismic Hazard Query**: e.g., `"STFI flood proximity stormwater drain floodplain BIS Seismic Zone II III IV V loading decline"`
  5. **Claims & Loss Ratio Query**: e.g., `"prior claims 3 years fire water damage loss threshold sprinkler escalation deductible"`
  6. **Skipped-Document Governance Query** (when any step is skipped): e.g., `"missing skipped underwriting documents unverified valuation missing Fire NOC unverified loss run binding conditions"`
- **Dual-Namespace Retrieval**:
  - Query `global_indian_pc_rules` (`k=3` per targeted query), deduplicate by `clause_id`, retain top `8–12` highest-relevance unique clauses.
  - Query `client_documents` strictly with `filter={"client_id": str(client_id)}` (`k=2` per key hazard query) to retrieve verbatim evidence snippets with `source_document` filenames for cross-verification and UI display.

---

## 3. Deterministic Output Schema (`IndianRiskBrief`)

The LangChain single-agent call MUST use `llm.with_structured_output(IndianRiskBrief)` (with `nvidia/nemotron-3-ultra-550b-a55b` and `nvidia/nemotron-3.5-super-vl-120b-a12b` fallback, `temperature=0.0` for determinism) and pass strict Pydantic v2 validation before returning to the client.

```python
class GuidelineBreach(BaseModel):
    clause_id: str  # Exact clause_id from retrieved global_indian_pc_rules (e.g., "CL-4.2")
    policy_limit: str  # Exact threshold from the retrieved clause (e.g., "Max roof age 25 years for textile/garment units")
    client_actual_value: str  # Actual value or skip status from client profile (e.g., "28 years (Asbestos/Metal Sheet)")
    source_document: str  # Client PDF filename or "Skipped / Manual Entry"
    severity: Literal["Warning", "Major", "Critical"]

class RetrievedClauseEvidence(BaseModel):
    clause_id: str
    category: str
    irdai_product_tier: str
    excerpt: str
    source_document: str

class IndianRiskBrief(BaseModel):
    recommended_irdai_product: Literal["BSUS", "BLUS", "SFSP", "IAR"]
    overall_risk_tier: Literal["Low", "Moderate", "High", "Decline"]
    skipped_documents: list[str] = Field(default_factory=list)
    key_risk_indicators: list[str] = Field(default_factory=list)
    guideline_breaches: list[GuidelineBreach] = Field(default_factory=list)
    mandatory_endorsements: list[str] = Field(default_factory=list)
    conditional_binding_requirements: list[str] = Field(default_factory=list)
    applicable_deductible_inr: int = Field(..., ge=5000)
    executive_summary: str
    retrieved_evidence: list[RetrievedClauseEvidence] = Field(default_factory=list)
    execution_time_ms: Optional[int] = None
```

### Deterministic Guardrails (Post-LLM Validation Layer)
In addition to LLM structured output, apply deterministic Python post-checks so critical regulatory invariants can never be hallucinated away:
1. **Product Tier Guard**: Verify `recommended_irdai_product` aligns with `reinstatement_value_inr` / `sum_insured_inr` (`≤5Cr -> BSUS`, `5–50Cr -> BLUS`, `>50Cr & <100Cr -> SFSP`, `≥100Cr -> IAR`).
2. **Skipped-Document Guard**: Ensure every skipped step is deterministically present in `skipped_documents` and its corresponding mandatory binding condition / conservative deductible (`>= 10000` when Step 4 skipped) is enforced.
3. **Citation Grounding Guard**: Every `clause_id` in `guideline_breaches` MUST exist in the set of retrieved `clause_id`s from `global_indian_pc_rules` for that assessment run. Strip or flag any ungrounded citation.
4. **Evidence Attachment**: Populate `retrieved_evidence` directly from the ChromaDB retrieval result objects (not LLM paraphrase) so the UI **Retrieved Policy Evidence Panel** displays 100% verbatim rulebook text.
