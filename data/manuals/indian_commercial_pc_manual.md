# Indian Commercial Property & Casualty (P&C) Corporate Underwriting Manual

**Document Authority**: Corporate Property Underwriting & IRDAI Compliance Committee (India)
**Effective Date**: 2025-04-01
**Jurisdiction**: Republic of India Only (INR Lakhs / Crores, IRDAI Product Wordings, NBC 2016 Part 4, BIS IS 1893, CEA Electrical Safety Regulations)

---

## [CL-1.1] IRDAI Standardized Commercial Property Product Eligibility & Base Deductibles
- **clause_id**: CL-1.1
- **category**: IRDAI Product & Valuation
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
All Indian commercial property risks (Building, Plant & Machinery, Furniture/Fixtures, and Stock) must be mapped strictly to the applicable IRDAI product category based on Total Reinstatement Value / Value at Risk in Indian Rupees (INR).

### Quantitative Thresholds & Triggers
- **Bharat Sookshma Udyam Suraksha (BSUS)**: Total Value at Risk `<= ₹5 Crore` (`<= ₹5,00,00,000`). Fixed statutory deductible: **₹5,000** per claim.
- **Bharat Laghu Udyam Suraksha (BLUS)**: Total Value at Risk `> ₹5 Crore` and `<= ₹50 Crore` (`₹5,00,00,001` to `₹50,00,00,000`). Standard deductible: **5% of claim amount subject to minimum ₹10,000**.
- **Standard Fire & Special Perils Policy (SFSP)**: Total Value at Risk `> ₹50 Crore` (`> ₹50,00,00,000`) and `< ₹100 Crore` (or corporate risks not opting for IAR). Standard deductible: **5% of claim amount subject to minimum ₹50,000** (`₹1,00,000` for STFI/Act-of-God perils).
- **Industrial All Risks Policy (IAR)**: Total Value at Risk `>= ₹100 Crore` (`>= ₹1,00,00,00,000`) for large integrated industrial complexes. Standard deductible: **5% of claim amount subject to minimum ₹1,00,000**.

### Mandatory Endorsements / Binding Conditions
- Issue policy strictly on the matched IRDAI product wording (`BSUS`, `BLUS`, `SFSP`, or `IAR`).
- Apply the corresponding statutory minimum deductible in INR.

---

## [CL-1.2] IRDAI 15% Underinsurance Tolerance & Sum Insured Adequacy
- **clause_id**: CL-1.2
- **category**: IRDAI Product & Valuation
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Under IRDAI standardized property regulations (BSUS and BLUS), underinsurance up to **15%** of actual Reinstatement Value is waived without invoking the Pro-Rata Condition of Average. Underinsurance exceeding **15%** exposes both the insured and insurer to severe claim settlement disputes and audit leakage.

### Quantitative Thresholds & Triggers
- **Standard Acceptance**: `underinsurance_pct <= 15.0%`, where `underinsurance_pct = ((reinstatement_value_inr - sum_insured_inr) / reinstatement_value_inr) * 100`.
- **Guideline Breach (Major)**: `underinsurance_pct > 15.0%` (`sum_insured_inr < 0.85 * reinstatement_value_inr`).
- **SFSP / IAR Risks**: Any underinsurance `> 10%` triggers mandatory Pro-Rata Condition of Average endorsement and immediate valuation revision.

### Mandatory Endorsements / Binding Conditions
- Commission a Chartered Engineer (CE) Reinstatement Value Survey and revise Sum Insured upward to at least 90%–100% of reinstatement cost prior to policy binding.
- Attach **Agreed Value / Reinstatement Value Clause** strictly after Sum Insured revision.

---

## [CL-1.3] Statutory GSTIN, PIN Code & Occupancy Identity Verification
- **clause_id**: CL-1.3
- **category**: IRDAI Product & Valuation
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Every commercial property proposal in India must verify the applicant's 15-character Goods and Services Tax Identification Number (GSTIN), valid 6-digit Indian Postal Index Number (PIN Code), and declared industrial/commercial occupancy prior to policy issuance.

### Quantitative Thresholds & Triggers
- **GSTIN Format**: Must match valid 15-character Indian GSTIN structure (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`) with valid State Code prefix (e.g., `29` Karnataka, `24` Gujarat, `27` Maharashtra).
- **PIN Code**: Must be a valid 6-digit Indian PIN Code (`^[1-9][0-9]{5}$`).
- **Breach Trigger**: Missing, malformed, or mismatched GSTIN/PIN Code blocks standard binding until KYC remediation.

### Mandatory Endorsements / Binding Conditions
- Obtain GST Registration Certificate (Form GST REG-06) and municipal trade/factory license matching the insured risk location PIN Code.

---

## [CL-2.1] National Building Code (NBC 2016 Part 4) Occupancy Hazard Classification
- **clause_id**: CL-2.1
- **category**: Hazardous & Declined Occupancies
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Risk baseline grading must follow the National Building Code of India (NBC 2016, Part 4 — Fire and Life Safety) occupancy groups to ensure technical pricing aligns with physical fire load.

### Quantitative Thresholds & Triggers
- **Group E (Business — IT Parks, Corporate Offices, Banks)**: Low baseline hazard; standard tariff acceptance when Fire NOC and electrical compliance are valid.
- **Group F (Mercantile) & Group G-1 (Low Hazard Industrial)**: Low-to-Moderate baseline hazard.
- **Group G-2 (Moderate Hazard Industrial — Garment Manufacturing, Textiles, Rice Mills, Auto Components) & Group H (Storage / Cold Storage)**: Moderate baseline hazard; mandatory verification of roof construction, housekeeping, and fire protection.
- **Group G-3 (High Hazard Industrial) & Group J (Hazardous Chemical / Solvent Godowns)**: High/Decline baseline; automatic underwriting referral and mandatory fixed active fire suppression.

### Mandatory Endorsements / Binding Conditions
- Attach **Occupancy Warranty Endorsement** restricting storage or process changes outside the declared NBC Part 4 group without prior insurer consent.

---

## [CL-2.2] Hazardous Chemical Godowns & NBC Group J Sprinkler Mandate
- **clause_id**: CL-2.2
- **category**: Hazardous & Declined Occupancies
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Storage godowns and manufacturing units classified under **NBC Group J (Hazardous)** or **Group G-3** handling flammable solvents, petrochemicals, or explosive precursors pose catastrophic conflagration risk.

### Quantitative Thresholds & Triggers
- **Automatic Decline Trigger**: Any NBC Group J / Hazardous Chemical Godown that lacks an operational **automatic sprinkler system** (`sprinkler_installed = False`) OR has an expired/missing State Fire NOC OR sits inside a **High STFI Flood Zone** (`< 500m` from riverine/coastal floodplain) MUST be **Declined**.
- **Refer / Conditional (only if Sprinklers + Valid Fire NOC + Low STFI)**: Requires TAC-approved foam/deluge system, bunded dyke containment, and PESO/GPCB/KSPCB statutory clearances.

### Mandatory Endorsements / Binding Conditions
- Decline outright if active automatic suppression is absent; do not offer conditional binding for unsprinklered Group J chemical godowns in floodplains.

---

## [CL-2.3] Agro-Processing, Rice Mills & Cold Storage Spontaneous Combustion Controls
- **clause_id**: CL-2.3
- **category**: Hazardous & Declined Occupancies
- **irdai_product_tier**: BLUS
- **effective_date**: 2025-04-01

### Rule Statement
Indian agro-processing units (rice mills, paddy/husk storage) and refrigerated spice/agricultural cold storages face elevated spontaneous combustion, dust explosion, and electrical short-circuit hazards.

### Quantitative Thresholds & Triggers
- **Rice Mills / Grain & Husk Processing (NBC Group G-2)**: Units with partial hydrants and no automatic sprinklers are rated **Moderate Risk** (assuming valid Fire NOC and `<= 1` minor prior claim) subject to **Spontaneous Combustion Endorsement** and **Dust Extraction Maintenance Warranty**.
- **Cold Storages (NBC Group H — Spices, Dairy, Agro Produce)**: Require insulated panel fire-retardant certification (PUF/PIR Class B-s1), ammonia/refrigerant leak detection, and valid State Fire NOC.

### Mandatory Endorsements / Binding Conditions
- Include **Spontaneous Combustion & Electrical Clause** for rice mills and agro godowns.
- Mandate **Deterioration of Stock / Machinery Breakdown Exclusion** unless separately endorsed.

---

## [CL-3.1] State Fire Department NOC Validity & Escalation Mandate
- **clause_id**: CL-3.1
- **category**: Fire & Life Safety
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
A current, unexpired **No Objection Certificate (NOC)** from the jurisdictional State Fire & Emergency Services (such as Karnataka State Fire & Emergency Services — KSFES, or Gujarat Fire Prevention Services) is a mandatory statutory prerequisite for standard commercial property underwriting.

### Quantitative Thresholds & Triggers
- **Valid NOC**: `fire_noc_status == "VALID"` and `fire_noc_expiry_date >= assessment_date`.
- **Expired NOC (`fire_noc_status == "EXPIRED"`)**: Critical statutory breach. Prohibits `Low` or `Moderate` risk tier; escalates minimum risk tier to **High (Conditional Approval)** or **Decline** if paired with hazardous occupancy.
- **Missing / Skipped NOC (`fire_noc_status == "MISSING"`)**: Escalates risk tier to minimum **High (Conditional Approval)**; cannot be issued a clean approval without NOC submission.

### Mandatory Endorsements / Binding Conditions
- **Submit renewed and valid State Fire Department NOC prior to policy activation.**
- Include **Fire Protection Warranty**: cover remains subject to full operational readiness of first-aid firefighting equipment.

---

## [CL-3.2] Automatic Sprinkler & Pressurized Hydrant Ring Requirements
- **clause_id**: CL-3.2
- **category**: Fire & Life Safety
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Commercial buildings exceeding **10,000 sq. ft.** built-up floor area in NBC Groups G-2, G-3, H, or J—or any industrial risk with prior fire claims—require fixed active fire suppression compliant with TAC (Tariff Advisory Committee) and NBC Part 4 standards.

### Quantitative Thresholds & Triggers
- **NBC Group E (IT Parks / Business Offices)**: Automatic sprinklers + pressurized wet riser/hydrant ring operational -> Standard Low Risk acceptance.
- **NBC Group G-2 / H (`> 10,000 sq. ft.`) without Sprinklers**:
  - With **0 or 1 minor claim** and valid Fire NOC -> **Moderate Risk** (apply `+10%` non-sprinklered tariff loading and require portable extinguisher + hydrant compliance).
  - With **> 1 fire/water claim in 3 years** OR **expired Fire NOC** -> **High Risk (Conditional)** requiring TAC-compliant automatic sprinkler installation prior to policy binding.

### Mandatory Endorsements / Binding Conditions
- Install and commission TAC / NBC Part 4 compliant automatic sprinkler system and pressurized hydrant ring prior to policy activation (when triggered by High Risk / claims threshold).
- Apply **TAC Fire Extinguishing Appliances Warranty** (minimum 15% FEA discount only if certified operational; otherwise remove discount and apply non-sprinklered loading).

---

## [CL-3.3] Central Electricity Authority (CEA) Electrical Safety & Thermography Audit
- **clause_id**: CL-3.3
- **category**: Fire & Life Safety
- **irdai_product_tier**: BLUS
- **effective_date**: 2025-04-01

### Rule Statement
Electrical short-circuits represent the leading cause of commercial fire losses across Indian MSMEs. Under CEA (Measures Relating to Safety and Electric Supply) Regulations, industrial and large storage units must maintain a valid annual electrical safety & infrared thermography audit.

### Quantitative Thresholds & Triggers
- **Required Scope**: All industrial/storage units (NBC Groups G and H/J) with Sum Insured `> ₹5 Crore` (BLUS / SFSP / IAR) or any unit with prior electrical fire claims.
- **Breach Trigger**: `cea_electrical_audit_valid == False` or expired audit triggers a **Major** breach and elevates risk tier by one level.

### Mandatory Endorsements / Binding Conditions
- Submit latest CEA-compliant Electrical Safety & Infrared Thermography Audit report with rectification certificate for any hotspots.
- Attach **Electrical Installation Clause** requiring ELCB/RCCB protection across all distribution boards.

---

## [CL-4.1] Roof Construction Material Grading (RCC vs. Asbestos / Metal Sheet)
- **clause_id**: CL-4.1
- **category**: Building & Structural Hazard
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Roof construction directly determines resilience against monsoon windstorms (STFI), fire spread, and structural collapse across Indian industrial estates.

### Quantitative Thresholds & Triggers
- **Class A Construction (RCC — Reinforced Cement Concrete)**: Lowest structural hazard; standard acceptance up to building age `35 years`.
- **Non-RCC Light Roofing (Asbestos Cement Sheet / GI Metal Sheet)**: Elevated STFI uplift and storm-damage susceptibility; requires strict roof-age monitoring (`<= 25 years` standard; `<= 20 years` preferred for coastal/storm corridors).
- **Loading Rule**: Non-RCC roofs aged `15–25 years` in Moderate/High STFI zones attract a **+10% STFI rate loading**.
- **Industrial Ageing Floor**: For NBC Groups G-1, G-2, G-3, H and J, any Asbestos or Metal Sheet roof aged `15–25 years` (within the CL-4.2 limit) carries a minimum **Moderate** risk tier irrespective of STFI proximity, subject to a Roof-Age Monitoring Warranty.

### Mandatory Endorsements / Binding Conditions
- Apply **STFI Non-RCC Roof Loading (+10%)** where building age is `15–25 years` with Metal Sheet or Asbestos roofing.

---

## [CL-4.2] Roof Age Limit for Textile, Garment & Industrial Occupancies
- **clause_id**: CL-4.2
- **category**: Building & Structural Hazard
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
For NBC Group G-2 and G-3 industrial occupancies—including textile mills, garment manufacturing units, rice mills, and warehouses—buildings with Asbestos or Metal Sheet roofs exceeding **25 years** of age pose severe structural collapse and monsoon water-ingress hazards.

### Quantitative Thresholds & Triggers
- **Standard Acceptance**: RCC roof `<= 35 years`; Asbestos or Metal Sheet roof `<= 25 years`.
- **Breach — High Risk (Conditional Approval)**: Asbestos or Metal Sheet roof **`> 25 years` and `<= 35 years`** requires an independent **Structural Stability & Roof Audit Certificate** from a licensed Chartered Engineer prior to policy activation.
- **Decline Trigger**: Asbestos or Metal Sheet roof **`> 35 years`** without documented complete roof replacement and structural certification.

### Mandatory Endorsements / Binding Conditions
- Submit independent **Structural Stability & Roof Audit Certificate** confirming load-bearing truss and sheet integrity before binding.
- Mandate waterproofing and roof-fastener reinforcement prior to next monsoon season.

---

## [CL-5.1] STFI (Storm, Tempest, Flood, Inundation) Proximity & Floodplain Rules
- **clause_id**: CL-5.1
- **category**: STFI & Seismic Perils
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Recurring urban waterlogging (Bengaluru, Chennai, Mumbai) and riverine monsoon flooding necessitate strict underwriting controls based on Storm, Tempest, Flood, and Inundation (STFI) proximity.

### Quantitative Thresholds & Triggers
- **Low STFI Proximity (`> 5 km` from waterbodies, elevated ground)**: Standard STFI cover at base tariff rates.
- **Moderate STFI Proximity (near municipal stormwater drain / secondary nallah)**: Requires **STFI Add-On Loading (+15%)**, **Stillage / Plinth Height Warranty** (stock stored `>= 1.5 feet` above ground), and elevated STFI excess (`5% / min ₹25,000`).
- **High STFI Floodplain (`< 500m` from riverine/coastal flood zone or history of monsoon inundation)**:
  - Paired with **NBC Group G-3 / J (Hazardous)** or lacking active protection -> **Automatic Decline**. "Active protection" means automatic sprinklers OR an operational pressurized hydrant system; a risk with sprinklers absent but an operational hydrant system is treated as protected.
  - Paired with low/moderate hazard occupancy and some active protection -> **High Risk (Conditional)** with `+25%` STFI loading and **10% / min ₹50,000 AOG/STFI Excess**.

### Mandatory Endorsements / Binding Conditions
- Mandate **STFI Add-On Loading (+15% to +25%)** and **Stock Stillage / Elevated Plinth Warranty**.
- Apply elevated **STFI / Act-of-God Excess** where proximity is Moderate or High.

---

## [CL-5.2] BIS IS 1893 Indian Seismic Zone Compliance (Zones II – V)
- **clause_id**: CL-5.2
- **category**: STFI & Seismic Perils
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Earthquake (Fire & Shock) exposure must be graded strictly by the Bureau of Indian Standards (BIS IS 1893 Part 1) seismic zoning map of India.

### Quantitative Thresholds & Triggers
- **BIS Zone II (Low Damage Risk — e.g., Bengaluru, Mysuru)**: Standard Earthquake endorsement permitted at Zone II base tariff.
- **BIS Zone III (Moderate Damage Risk — e.g., Shivamogga, Ankleshwar, Mumbai, Chennai)**: Standard Zone III Earthquake tariff rate; verify structural stability for buildings `> 20 years`.
- **BIS Zone IV (High Damage Risk — e.g., Delhi NCR)**: Mandatory **Earthquake (Fire & Shock) Add-On Loading**, Chartered Engineer confirmation of **IS 1893 ductile detailing**; elevated EQ deductible (`5% of claim / min ₹50,000`); minimum **Moderate** risk tier.
- **BIS Zone V (Very High Damage Risk — e.g., Kutch, Assam, Guwahati)**: All Zone IV requirements apply and the minimum risk tier is **High (Conditional Approval)**.

### Mandatory Endorsements / Binding Conditions
- Attach **Earthquake (Fire & Shock) Tariff Endorsement** aligned to declared BIS IS 1893 Seismic Zone.

---

## [CL-6.1] Three-Year Prior Claims Loss Threshold & Unsprinklered Fire Escalation
- **clause_id**: CL-6.1
- **category**: Claims & Loss History
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Frequency and severity of commercial property claims over the preceding 36 months strongly predict future underwriting leakage. Multiple fire or water-damage losses without active fixed suppression indicate systemic risk failure.

### Quantitative Thresholds & Triggers
- **Clean Loss History (`0` claims in 3 years)**: Eligible for `Low` risk tier and standard deductible (`₹5,000` BSUS / `₹10,000` BLUS).
- **Single Minor Claim (`1` claim in 3 years, total loss `<= ₹15 Lakhs`)**: Acceptable under `Moderate` risk tier with targeted peril remediation (e.g., CEA electrical check for short-circuit claim).
- **High-Risk Escalation (`> 1` fire or water-damage claim in 3 years OR cumulative loss `> ₹25 Lakhs`) without Automatic Sprinklers**: Triggers **High Risk (Conditional Approval)** — policy **cannot be approved** without mandatory installation of automatic sprinklers and elevated deductible (`10% of claim / minimum ₹25,000`).
- **Severe Loss Decline (`>= 3` claims in 3 years OR cumulative loss `> ₹1 Crore` with unresolved hazards)**: Triggers **Decline** recommendation.

### Mandatory Endorsements / Binding Conditions
- Install automatic sprinklers prior to policy activation whenever `prior_claims_count_3yr > 1` without sprinklers.
- Apply elevated claims-experience deductible (`10% / min ₹25,000`) and `+20%` adverse loss-ratio loading.

---

## [CL-6.2] RSMD (Riot, Strike & Malicious Damage) & Repeat Electrical Short-Circuit Controls
- **clause_id**: CL-6.2
- **category**: Claims & Loss History
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Recurring losses arising from RSMD (Riot, Strike & Malicious Damage), boiler/machinery explosion, or electrical short-circuit require dedicated risk-engineering warranties before renewal or fresh binding.

### Quantitative Thresholds & Triggers
- **Any RSMD Claim in 3 Years**: Mandate **24x7 Perimeter CCTV & Security Guard Warranty** and apply `5% / min ₹25,000` RSMD deductible.
- **Any Electrical Short-Circuit Claim in 3 Years**: Mandate valid **CEA Electrical Safety & Thermography Audit** and **Thermographic Hotspot Rectification Warranty** prior to binding.

### Mandatory Endorsements / Binding Conditions
- Attach **24x7 Security & Perimeter Surveillance Warranty** for prior RSMD perils.
- Mandate **CEA Electrical Audit & Panel Protection Warranty** for prior short-circuit claims.

---

## [CL-7.1] Governance for Skipped Step 1 CE Valuation (Unverified Reinstatement Value)
- **clause_id**: CL-7.1
- **category**: Missing & Skipped Documents
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
When an applicant skips uploading the Chartered Engineer (CE) Reinstatement Valuation Certificate in Step 1 (`valuation_status: "UNVERIFIED"`) and submits manual values only, the insurer cannot confirm compliance with the IRDAI 15% underinsurance threshold.

### Quantitative Thresholds & Triggers
- **Trigger**: `valuation_status == "UNVERIFIED"` (Step 1 PDF skipped).
- **Risk Impact**: Prevent `Low` risk classification (minimum `Moderate` risk); flag unverified valuation in `skipped_documents`.

### Mandatory Endorsements / Binding Conditions
- **Require Chartered Engineer (CE) Reinstatement Value Survey within 30 days / prior to policy activation.**
- Subject policy to **Pro-Rata Condition of Average** until verified valuation certificate is recorded.

---

## [CL-7.2] Governance for Skipped Step 2 Structural & Occupancy Certificate Documents
- **clause_id**: CL-7.2
- **category**: Missing & Skipped Documents
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
When an applicant skips uploading the Municipal Occupancy Certificate (OC) and Structural Inspection Report in Step 2 (`structural_docs: "SKIPPED"`), roof construction, roof age, and STFI flood-zone exposure cannot be independently verified.

### Quantitative Thresholds & Triggers
- **Trigger**: `structural_docs == "SKIPPED"` (Step 2 PDF skipped).
- **Risk Impact**: Minimum `Moderate` (or `High` if combined with missing Fire NOC or industrial occupancy); record Step 2 in `skipped_documents`.

### Mandatory Endorsements / Binding Conditions
- **Submit Municipal Occupancy Certificate (OC) and Independent Structural Stability & Roof Audit Certificate prior to policy activation.**
- Apply conservative **STFI & Unverified Construction Warranty** until physical inspection concludes.

---

## [CL-7.3] Governance for Skipped / Missing Step 3 State Fire Department NOC
- **clause_id**: CL-7.3
- **category**: Missing & Skipped Documents
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
Skipping Step 3 (State Fire Department NOC & Electrical Safety Audit, setting `fire_noc_status: "MISSING"`) leaves statutory fire compliance and active suppression unverified, creating severe mispricing and regulatory risk.

### Quantitative Thresholds & Triggers
- **Trigger**: `fire_noc_status == "MISSING"` (Step 3 skipped).
- **Risk Escalation**: **Automatic escalation to minimum `High` Risk (Conditional Approval)** — strictly prohibited from `Low` or `Moderate` approval.

### Mandatory Endorsements / Binding Conditions
- **Submit valid State Fire Department NOC and CEA Electrical Safety Audit prior to policy activation.**
- Apply **Non-Sprinklered / Unverified Fire Protection Loading (+15%)** pending statutory NOC verification.

---

## [CL-7.4] Governance for Skipped / Unverified Step 4 Prior Claims Ledger
- **clause_id**: CL-7.4
- **category**: Missing & Skipped Documents
- **irdai_product_tier**: ALL
- **effective_date**: 2025-04-01

### Rule Statement
When an applicant skips uploading the 3-Year Prior Claims Ledger / Loss Run in Step 4 (`claims_history: "UNVERIFIED"`), historical loss frequency cannot be priced accurately and must attract conservative underwriting safeguards.

### Quantitative Thresholds & Triggers
- **Trigger**: `claims_history == "UNVERIFIED"` (Step 4 skipped).
- **Deductible Floor**: Mandate standard **`5%` excess / minimum `₹10,000` deductible** (`applicable_deductible_inr >= 10000`) or higher if required by risk tier/product.
- **Loading Rule**: Apply **Conservative Unverified Loss-History Loading (+15%)** warning pending certified loss run.

### Mandatory Endorsements / Binding Conditions
- **Submit certified 3-Year Loss Run or notarized No-Claim Declaration from prior insurer within 15 days of binding.**
- **Apply 5% excess / minimum ₹10,000 deductible** and **15% conservative loss-loading endorsement** pending verification.
