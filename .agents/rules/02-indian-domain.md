# 02 — Indian Commercial P&C Domain Rules (Omni Risk)

> **Scope**: Strict India-exclusive Commercial Property & Casualty (P&C) insurance localization rules. Every prompt, schema, manual clause, synthetic PDF, UI label, and API response MUST comply with this specification.

---

## 1. Strict Localization Mandate (India-Only)

- **Currency & Formatting**:
  - All monetary values MUST be stored numerically in **Indian Rupees (`INR`, `₹`)** and formatted in UI/narratives using the Indian numbering system: **Lakhs (`₹45 Lakhs` = `4,500,000`)** and **Crores (`₹12 Cr` = `120,000,000`)**.
  - Never display `$`, `USD`, `Million`, or `Billion`.
- **Forbidden Foreign Terminology**:
  - **STRICTLY FORBIDDEN**: ISO forms (e.g., `CP 00 10`, `ISO Class 1–6`), US FEMA flood zones (`Zone AE`, `Zone X`), NFPA-only mandates (unless explicitly cross-referenced as supplementary to NBC Part 4 / TAC), US ZIP codes, EIN/TIN, OSHA, or USD deductibles.
  - All examples, addresses, pincodes (6-digit Indian PIN codes), and statutory authorities MUST be authentically Indian (e.g., Peenya Industrial Area Bengaluru `560058`, Shivamogga `577201`, Mysuru `570016`, Ankleshwar GIDC Gujarat `393002`, Whitefield Bengaluru `560066`).

---

## 2. IRDAI Standardized Commercial Property Products

Product recommendation MUST strictly follow IRDAI sum-insured tiers based on Total Value at Risk / Reinstatement Value (Building + Plant & Machinery + Stock):

| Product Code | Full IRDAI Product Name | Sum Insured Threshold (INR) | Key Regulatory Characteristics |
|---|---|---|---|
| **`BSUS`** | **Bharat Sookshma Udyam Suraksha** | `≤ ₹5 Crore` (`≤ 50,000,000`) | Standardized micro-enterprise fire & allied perils cover; 15% underinsurance waiver; fixed deductible (`₹5,000` per claim). |
| **`BLUS`** | **Bharat Laghu Udyam Suraksha** | `> ₹5 Crore` to `≤ ₹50 Crore` (`50,000,001` – `500,000,000`) | Standardized SME fire & allied perils cover; 15% underinsurance waiver; standard deductible (`₹10,000` or `5%` of claim amount, whichever is higher). |
| **`SFSP`** | **Standard Fire & Special Perils Policy** | `> ₹50 Crore` (`> 500,000,000`) | Non-standardized / corporate fire cover for large risks (`> ₹50 Cr` to `< ₹100 Cr`, or where IAR is not opted); strict average clause; add-on endorsements for STFI/Earthquake/RSMD as applicable. |
| **`IAR`** | **Industrial All Risks Policy** | `≥ ₹100 Crore` (`≥ 1,000,000,000`) | Comprehensive material damage + machinery breakdown + business interruption package for large industrial complexes (`≥ ₹100 Cr`). |

> **Underinsurance Rule (IRDAI 15% Tolerance)**:
> Calculate `underinsurance_ratio = (reinstatement_value_inr - sum_insured_inr) / reinstatement_value_inr`.
> - Under **BSUS / BLUS**, IRDAI waives underinsurance up to **15%**. If `sum_insured_inr < 0.85 * reinstatement_value_inr` (underinsurance `> 15%`), flag a **Guideline Breach** and require a **Reinstatement Value Survey / Sum Insured Revision** before binding.
> - Under **SFSP / IAR**, any material underinsurance triggers the **Pro-Rata Condition of Average** and requires valuation alignment.

---

## 3. Statutory & Tax Identifiers

- **GSTIN Validation (15-Character Indian Format)**:
  - Regex: `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$`
  - First 2 digits = valid Indian State Code (e.g., `29` Karnataka, `24` Gujarat, `27` Maharashtra, `33` Tamil Nadu).
  - Invalid or missing GSTIN must be flagged in Step 1 validation.
- **Indian PIN Code**:
  - Regex: `^[1-9][0-9]{5}$` (6 digits, cannot start with `0`).
- **Statutory Clearances**:
  - **State Fire Department NOC** (e.g., Karnataka State Fire & Emergency Services — KSFES, Gujarat Fire Prevention Services): Must be active (`fire_noc_expiry_date >= current_date`) and match the occupancy group. Expired or missing Fire NOC is a mandatory escalation trigger.
  - **CEA Electrical Safety Audit**: Central Electricity Authority (Measures Relating to Safety and Electric Supply) Regulations — mandatory annual/biennial thermography & electrical safety audit for industrial units (`> ₹5 Cr` or high-hazard occupancies).
  - **Occupancy Certificate (OC) / Factory License**: Issued by local municipal corporation (e.g., BBMP, KIADB, GIDC) and Directorate of Factories & Boilers.

---

## 4. Indian Technical & Hazard Classification Frameworks

### A. National Building Code of India (NBC 2016, Part 4 — Fire & Life Safety)
Occupancies MUST be classified into authentic NBC Part 4 groups:
- **Group E (Business)**: IT parks, corporate offices, BPOs, banks (Low hazard baseline).
- **Group F (Mercantile)**: Retail shops, showrooms, commercial complexes.
- **Group G (Industrial)**:
  - `G-1`: Low hazard industrial (e.g., light engineering, electronics assembly).
  - `G-2`: Moderate hazard industrial (e.g., rice mills, garment manufacturing, textile weaving, auto components).
  - `G-3`: High hazard industrial (e.g., chemical processing, fireworks, solvent extraction).
- **Group H (Storage)**: Warehouses, godowns, cold storages (e.g., spice cold storage, textile godowns).
- **Group J (Hazardous)**: Storage/handling of flammable liquids, toxic chemicals, LPG, or explosive materials.

### B. BIS IS 1893 Seismic Zones (II – V)
- **Zone II** (Low Damage Risk): e.g., Bengaluru, Mysuru, Hyderabad.
- **Zone III** (Moderate Damage Risk): e.g., Ankleshwar/Bharuch, Mumbai, Chennai, Shivamogga (borderline II/III — specify per district).
- **Zone IV** (High Damage Risk): e.g., Delhi NCR, parts of Maharashtra & J&K.
- **Zone V** (Very High Damage Risk): e.g., Assam/Northeast, Kutch (Bhuj), Himachal/Uttarakhand seismic belt.
- Zones IV and V require mandatory Earthquake (Fire & Shock) add-on loading and structural compliance with IS 1893 ductile detailing.

### C. Indian Commercial Peril Categories
All claims ledgers, hazard flags, and endorsements MUST use authentic Indian peril terminology:
- **STFI**: Storm, Tempest, Flood, and Inundation (monsoon flooding, stormwater drain overflow, riverine/coastal inundation).
- **RSMD**: Riot, Strike, and Malicious Damage.
- **Fire & Allied Perils**: Electrical short-circuit, spontaneous combustion (e.g., cotton/rice husk/spices), boiler/machinery explosion, lightning.
- **Earthquake (EQ)**: Seismic shock and fire following earthquake.

---

## 5. Standard Indian Underwriting Conditions & Deductibles

When issuing **Moderate** or **High (Conditional Approval)** verdicts, use realistic Indian underwriting conditions and endorsements:
- **Deductibles**:
  - Standard BSUS: `₹5,000` per claim.
  - Standard BLUS / Default Unverified Claims Excess: `5% of claim amount subject to minimum ₹10,000` (or elevated `10% / min ₹25,000` for High Risk / STFI flood zones).
  - Large Corporate (SFSP / IAR): `5% of claim amount subject to minimum ₹50,000` (or `₹1,00,000` for AOG/STFI perils).
- **Realistic Indian Binding Conditions**:
  - *"Submit renewed and valid State Fire Department NOC prior to policy activation."*
  - *"Commission Chartered Engineer (CE) Reinstatement Value Survey and revise Sum Insured to eliminate >15% underinsurance."*
  - *"Submit independent Structural Stability & Roof Audit Certificate (required for asbestos/metal roofs > 25 years)."*
  - *"Install and commission TAC / NBC Part 4 compliant automatic sprinkler system and pressurized hydrant ring."*
  - *"Submit latest CEA-compliant Electrical Safety & Thermography Audit report."*
  - *"Apply STFI Flood Zone loading (+15% to +25%) and elevated AOG/STFI excess."*
  - *"Submit certified 3-year Loss Run / No-Claim Declaration from prior insurer; apply conservative 15% loss-loading pending verification."*
