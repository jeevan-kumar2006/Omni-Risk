---
name: synthetic-client-docs
description: Templates and PDF-generation SOPs (reportlab/fpdf2) for creating realistic 4-document Indian MSME commercial property client packets across all 5 Omni Risk demo scenarios.
---

# Synthetic Indian MSME Client Document Packet Generator Skill

Use this skill to author and generate the deterministic 4-PDF client packets stored under `data/synthetic_clients/<client_slug>/` and auto-seeded on startup.

---

## 1. Four-Document Commercial Property Packet Structure

Each complete Indian MSME client packet consists of up to **4 realistic PDFs** generated via `reportlab` (or `fpdf2`) with clean tabular layouts that parse accurately via both `pypdf` and `pdfplumber`:

1. **`01_gst_ce_valuation.pdf` (Step 1 — Business & Valuation)**
   - Header: Chartered Engineer (CE) Reinstatement Valuation Certificate & GST Registration Summary.
   - Must explicitly contain key-value table rows for: `Legal Entity Name`, `GSTIN` (valid 15-char Indian GSTIN), `Premises Address & PIN Code`, `Occupancy Type`, `Declared Sum Insured (INR)`, and `CE Reinstatement Value (INR)` (both numeric INR and Lakhs/Crores).
2. **`02_structural_oc_hazard.pdf` (Step 2 — Building & Geographic Hazard)**
   - Header: Municipal Occupancy Certificate (OC) & Structural Hazard Inspection Note.
   - Must explicitly contain: `Building Age (Years)`, `Roof Construction` (`RCC` / `Asbestos` / `Metal Sheet`), `Built-up Floor Area (sq. ft.)`, `BIS IS 1893 Seismic Zone` (`Zone II`–`Zone V`), and `STFI Flood Proximity`.
3. **`03_state_fire_noc_audit.pdf` (Step 3 — Fire & Electrical Safety)**
   - Header: State Fire & Emergency Services NOC (e.g., KSFES / Gujarat Fire Prevention Services) & CEA Electrical Safety Summary.
   - Must explicitly contain: `Fire NOC Number`, `Issue Date`, `Expiry Date` (`YYYY-MM-DD`), `NBC Part 4 Occupancy Group`, `Automatic Sprinkler System` (`Installed` / `Not Installed`), `Hydrant Ring Status`, and `CEA Electrical Audit Status`.
4. **`04_prior_claims_loss_run.pdf` (Step 4 — 3-Year Prior Claims Ledger)**
   - Header: 3-Year Commercial Property Loss Run / Claims History Certificate.
   - Must explicitly contain a clean table of prior claims (Policy Year, Peril Category, Claimed/Settled Loss in INR, Status) plus summary totals: `Total Prior Claims (3 Years)`, `Total Cumulative Loss (INR)`, and `Peril Categories`.

---

## 2. The 5 Canonical Indian Demo Scenarios

All 5 scenarios MUST be seeded into the default underwriter's workspace (`priya.underwriter@omnirisk.in`):

| # | Client Slug & Name | Location (PIN) | Sum Insured / Reinstatement | Key Attributes & Red Flags | Expected IRDAI Product & Verdict |
|---|---|---|---|---|---|
| **1** | `bengaluru_it_park` — **Deccan TechPark Solutions Pvt Ltd** | Whitefield, Bengaluru (`560066`) | SI: `₹4.2 Cr` / RV: `₹4.5 Cr` (6.7% diff) | `GSTIN: 29AABCD1234E1Z5`; RCC roof (6 yrs), `22,000 sq. ft.`, BIS `Zone II`, Low STFI; Valid KSFES Fire NOC (`2027-08-31`), NBC `Group E`, Sprinklers & Hydrants Operational, CEA Valid; `0` claims in 3 yrs. | **`BSUS`** — **`Low`** |
| **2** | `mysuru_rice_mill` — **Cauvery Agro & Rice Mills LLP** | Hebbal Industrial Area, Mysuru (`570016`) | SI: `₹14 Cr` / RV: `₹16 Cr` (12.5% diff, within 15%) | `GSTIN: 29AAFCC5678H1Z2`; Metal Sheet roof (18 yrs), `18,500 sq. ft.`, BIS `Zone II`, Low-Moderate STFI; Valid Fire NOC (`2027-03-15`), NBC `Group G-2`, Partial Hydrants / No Sprinklers, CEA Valid; `1` electrical short-circuit claim (`₹8.5 Lakhs`). | **`BLUS`** — **`Moderate`** |
| **3** | `peenya_garment_unit` — **Ramesh Apparels & Garments Pvt Ltd** *(Handbook Flagship Story)* | Peenya Industrial Area, Bengaluru (`560058`) | SI: `₹12 Cr` / RV: `₹15 Cr` (20% underinsurance!) | `GSTIN: 29AABCR9012K1Z8`; **28-year-old Asbestos/Metal Sheet roof** (`>25 yr` limit), `15,000 sq. ft.`, near stormwater drain (Moderate/High STFI), BIS `Zone II`; **State Fire NOC expired 2 months ago**, No automatic sprinklers, NBC `Group G-2`; **2 fire & water damage claims in 3 yrs totaling `₹45 Lakhs`**. | **`BLUS`** — **`High`** *(Conditional Approval)* |
| **4** | `ankleshwar_chemical_godown` — **Narmada Solvents & Chemical Godown Pvt Ltd** | Ankleshwar GIDC, Gujarat (`393002`) | SI: `₹65 Cr` / RV: `₹72 Cr` | `GSTIN: 24AABCN3456M1Z1`; **38-year-old Asbestos roof**, `40,000 sq. ft.`, BIS `Zone III`, **High STFI Floodplain (`<300m` from riverine flood zone)**; **NBC `Group J` (Hazardous)**, **Expired Fire NOC**, **No Sprinklers**, No Hydrant Ring, CEA Expired; `3` claims totaling `₹1.8 Cr` (Fire + STFI + RSMD). | **`SFSP`** — **`Decline`** |
| **5** | `malnad_spice_cold_storage` — **Malnad Spice Cold Storage Pvt Ltd** *(Skipped-Document Test Case)* | Machenahalli Industrial Area, Shivamogga (`577222`) | SI: `₹8.5 Cr` / RV: `₹9.0 Cr` | `GSTIN: 29AABCM7890P1Z4`; **Step 1 Uploaded** (`01_gst_ce_valuation.pdf`), **Step 2 Uploaded** (`02_structural_oc_hazard.pdf` — 12-yr RCC roof, `14,000 sq. ft.`, Zone III, Moderate STFI), **Step 3 SKIPPED** (`fire_noc_status: "MISSING"`), **Step 4 SKIPPED** (`claims_history: "UNVERIFIED"`). | **`BLUS`** — **`High`** *(Escalated due to Missing Fire NOC + Unverified Claims; `5% / min ₹10,000` deductible)* |

---

## 3. PDF Generation & Parser-Readability Rules

1. **Deterministic Generation Script**: `backend/scripts/generate_synthetic_pdfs.py` must be idempotent and generate all PDFs into `data/synthetic_clients/<slug>/` in under 3 seconds using `reportlab` (preferred) or `fpdf2`.
2. **Machine-Readable Labels**: Every PDF MUST print explicit `Field Label: Value` lines or clean 2-column tables so deterministic regex + lightweight extraction works reliably with zero OCR dependency.
3. **Dynamic Expiry Dates**: Compute `fire_noc_expiry_date` relative to the script's run date (`today - 60 days` for expired Peenya/Ankleshwar NOCs; `today + 365 days` for valid Bengaluru/Mysuru NOCs) so demos never go stale.
4. **Authentic Indian Details**: Use realistic Indian authority letterheads (e.g., *Karnataka State Fire & Emergency Services*, *Bruhat Bengaluru Mahanagara Palike (BBMP)*, *Gujarat Industrial Development Corporation (GIDC)*) clearly watermarked as `SYNTHETIC DEMO DOCUMENT — OMNI RISK`.
