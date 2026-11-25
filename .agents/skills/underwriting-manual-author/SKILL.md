---
name: underwriting-manual-author
description: Author, structure, tag, and chunk the Indian Commercial P&C Underwriting Manual (indian_commercial_pc_manual.md) for deterministic clause-level RAG ingestion into ChromaDB global_indian_pc_rules.
---

# Underwriting Manual Authoring & Chunking Skill

Use this skill whenever creating, editing, or validating `data/manuals/indian_commercial_pc_manual.md` (or admin-uploaded Markdown/PDF manual updates) for ingestion into the ChromaDB `global_indian_pc_rules` namespace.

---

## 1. Required Clause Format & Metadata Schema

Every rule clause in `indian_commercial_pc_manual.md` MUST be authored as a self-contained, semantically atomic Markdown section delimited by a level-2 heading (`##`) and an explicit metadata block so the chunker splits **strictly by clause** (never mid-rule by arbitrary character count).

### Canonical Clause Template

```markdown
## [CL-4.2] Roof Age & Construction Limits for Industrial & Textile Occupancies
- **clause_id**: CL-4.2
- **category**: Building & Structural Hazard
- **irdai_product_tier**: ALL (BSUS, BLUS, SFSP, IAR)
- **effective_date**: 2025-04-01

### Rule Statement
For NBC Group G-2 industrial occupancies—including textile mills, garment manufacturing units, and rice mills—buildings with Asbestos or Metal Sheet roofs exceeding **25 years** of age present elevated windstorm (STFI) and collapse hazards.

### Quantitative Thresholds & Triggers
- **Standard Acceptance**: RCC roof `<= 35 years` or Asbestos/Metal Sheet roof `<= 25 years`.
- **Conditional Approval (High Risk)**: Asbestos/Metal Sheet roof `> 25 years` and `<= 35 years` requires an independent **Structural Stability & Roof Audit Certificate** from a licensed Chartered Engineer prior to binding.
- **Decline Trigger**: Asbestos/Metal Sheet roof `> 35 years` without documented complete roof replacement.

### Mandatory Endorsements / Binding Conditions
- Mandate Structural Stability & Roof Audit Certificate before policy activation.
- Apply +10% STFI peril loading for non-RCC roofs older than 20 years.
```

---

## 2. Mandatory Metadata Fields (ChromaDB `global_indian_pc_rules`)

Every chunk inserted into `global_indian_pc_rules` MUST include these exact flat metadata keys (ChromaDB requires primitive string/int/bool values):

| Key | Type | Example | Validation Rule |
|---|---|---|---|
| `clause_id` | `str` | `"CL-4.2"` | Unique uppercase ID matching `^CL-\d+\.\d+$` |
| `category` | `str` | `"Fire & Life Safety"` | One of: `IRDAI Product & Valuation`, `Building & Structural Hazard`, `Fire & Life Safety`, `STFI & Seismic Perils`, `Claims & Loss History`, `Missing & Skipped Documents`, `Hazardous & Declined Occupancies` |
| `irdai_product_tier` | `str` | `"BLUS"` or `"ALL"` | One of: `BSUS`, `BLUS`, `SFSP`, `IAR`, `ALL` |
| `effective_date` | `str` | `"2025-04-01"` | ISO-8601 date (`YYYY-MM-DD`) |
| `source_document` | `str` | `"indian_commercial_pc_manual.md"` | Exact filename or admin upload title |
| `title` | `str` | `"Roof Age & Construction Limits..."` | Heading text without `[CL-x.y]` prefix |

---

## 3. Required Manual Coverage (Minimum 16 Clauses)

The baseline `indian_commercial_pc_manual.md` MUST cover every domain scenario in Omni Risk:

1. **Section 1 — IRDAI Product Eligibility & Valuation (`CL-1.1` to `CL-1.3`)**
   - `CL-1.1`: BSUS (`<= ₹5 Cr`), BLUS (`₹5–50 Cr`), SFSP (`> ₹50 Cr`), IAR (`>= ₹100 Cr`) product mapping & base deductibles (`₹5,000` BSUS, `5% / min ₹10,000` BLUS, `5% / min ₹50,000` SFSP/IAR).
   - `CL-1.2`: IRDAI 15% Underinsurance Rule (BSUS/BLUS waiver up to 15%; `>15%` triggers breach & mandatory Reinstatement Value Survey).
   - `CL-1.3`: Statutory GSTIN (15-char) & Indian PIN Code verification requirement.
2. **Section 2 — Occupancy Classification & Hazardous Declines (`CL-2.1` to `CL-2.3`)**
   - `CL-2.1`: NBC Part 4 Occupancy Groups (`Group E` Low baseline, `Group F/G-1/G-2/H` Moderate baseline, `Group G-3/J` High/Decline baseline).
   - `CL-2.2`: Hazardous Chemical Godowns / NBC Group J — automatic **Decline** if lacking automatic sprinkler protection or located in a High STFI Flood Zone.
   - `CL-2.3`: Cold Storage & Agro-Processing (Rice Mills, Spice Cold Storage) — spontaneous combustion, ammonia/refrigerant leakage, and electrical load housekeeping rules.
3. **Section 3 — Fire Protection & Electrical Safety (`CL-3.1` to `CL-3.3`)**
   - `CL-3.1`: State Fire Department NOC validity — expired or missing Fire NOC prohibits `Low` rating, escalates to `High (Conditional)` or `Decline`, and mandates renewed Fire NOC prior to binding.
   - `CL-3.2`: Automatic Sprinkler & Hydrant Ring mandates by NBC Group and floor area (`> 10,000 sq. ft.` industrial/storage units).
   - `CL-3.3`: CEA Electrical Safety & Thermography Audit requirement for industrial occupancies with Sum Insured `> ₹5 Cr`.
4. **Section 4 — Building Construction, Roof Age & Structural Stability (`CL-4.1` to `CL-4.2`)**
   - `CL-4.1`: RCC vs. Asbestos / Metal Sheet roof risk grading & windstorm vulnerability.
   - `CL-4.2`: Roof age limit (`25 years` for textile/garment/industrial non-RCC roofs -> Structural Audit mandatory; `> 35 years` Decline).
5. **Section 5 — STFI Flood Proximity & BIS Seismic Zones (`CL-5.1` to `CL-5.2`)**
   - `CL-5.1`: STFI (Storm, Tempest, Flood, Inundation) proximity tiers — stormwater drain proximity (`Moderate/High` + STFI loading `+15%` to `+25%`), active riverine/coastal floodplain (`<500m`) + hazardous occupancy -> **Decline**.
   - `CL-5.2`: BIS IS 1893 Seismic Zones II–V — Zone II/III standard; Zone IV/V mandatory Earthquake (Fire & Shock) endorsement & ductile detailing verification.
6. **Section 6 — Prior Claims History & Deductibles (`CL-6.1` to `CL-6.2`)**
   - `CL-6.1`: 3-Year Loss Threshold (`CL-7.1` cross-ref alias supported) — `> 1` fire/water claim in 3 years OR cumulative loss `> ₹25 Lakhs` without automatic sprinklers triggers **High Risk (Conditional Approval)** requiring sprinkler installation + elevated excess.
   - `CL-6.2`: RSMD (Riot, Strike & Malicious Damage) and repeat electrical short-circuit claims — mandatory CEA audit and 10% excess / min `₹25,000`.
7. **Section 7 — Skipped / Missing Document Governance (`CL-7.1` to `CL-7.4`)**
   - `CL-7.1`: Skipped Step 1 CE Valuation (`valuation_status: "UNVERIFIED"`) -> Mandate Chartered Engineer Reinstatement Value Survey within 30 days / prior to binding.
   - `CL-7.2`: Skipped Step 2 Structural/OC Docs (`structural_docs: "SKIPPED"`) -> Mandate Independent Structural Stability & Roof Audit Certificate.
   - `CL-7.3`: Skipped Step 3 State Fire NOC (`fire_noc_status: "MISSING"`) -> Automatic Risk Escalation (`High`) + Mandatory State Fire NOC binding condition.
   - `CL-7.4`: Skipped Step 4 Claims Ledger (`claims_history: "UNVERIFIED"`) -> Conservative loss-loading warning (+15%) + standard `5% excess / minimum ₹10,000` deductible.

---

## 4. Chunking & Admin Re-Ingestion Protocol

1. **Parsing Markdown**: Split strictly on `^## \[CL-[\d.]+\]` regex boundaries. Extract `clause_id`, `category`, `irdai_product_tier`, `effective_date`, and `title` into metadata.
2. **Parsing Admin-Uploaded PDFs**: Extract text with `pypdf`/`pdfplumber`; if `[CL-x.y]` markers are present, split on them; otherwise use semantic header splitting and assign sequential `CL-ADM-x.y` IDs with admin-supplied metadata.
3. **Upsert by `clause_id`**: Use deterministic document IDs (`f"{source_document}::{clause_id}"`) so editing a clause in the Admin Portal replaces the previous vector cleanly without leaving stale duplicates.
4. **Zero-Code Verification**: After any Admin update, run a retrieval check for the modified `clause_id` and re-run a client assessment to confirm the new limit immediately reflects in `IndianRiskBrief`.
