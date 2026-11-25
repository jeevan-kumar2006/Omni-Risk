---
description: Validate clause metadata tags, chunk and embed indian_commercial_pc_manual.md into ChromaDB global_indian_pc_rules, and run sample retrieval sanity queries.
---

# `/ingest-guidelines` — Indian Underwriting Manual Ingestion & Verification Workflow

Follow these steps to validate, ingest, and sanity-check the Indian Commercial P&C Underwriting Manual in ChromaDB (`./chroma_data`, namespace `global_indian_pc_rules`).

## Prerequisites
- Python 3.11+ virtual environment activated (`backend/venv`).
- `GEMINI_API_KEY` set in `.env` (used for `models/gemini-embedding-001`).
- `data/manuals/indian_commercial_pc_manual.md` present and authored per `.agents/skills/underwriting-manual-author/SKILL.md`.

## Steps

1. **Validate Manual Clause Metadata**
   - Run the manual validator script to verify:
     - Every clause starts with `## [CL-x.y] <Title>`.
     - All required metadata fields (`clause_id`, `category`, `irdai_product_tier`, `effective_date`) are present and non-empty.
     - Zero duplicate `clause_id` values.
     - Zero forbidden non-Indian terms (`USD`, `FEMA`, `ISO Form`, `NFPA-only`).
   - Command:
     ```powershell
     .\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --validate-only
     ```

2. **Chunk & Embed into ChromaDB (`global_indian_pc_rules`)**
   - Execute semantic clause-level chunking and upsert into `./chroma_data` collection `global_indian_pc_rules` using `models/gemini-embedding-001`.
   - Command:
     ```powershell
     .\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --reset
     ```

3. **Run Sample Retrieval Sanity Queries**
   - Verify top-3 retrieval precision across 4 canonical Indian underwriting queries:
     1. `"roof age limit 28 years garment textile unit"` -> Must retrieve `CL-4.2`.
     2. `"State Fire NOC expired missing automatic sprinkler requirement"` -> Must retrieve `CL-3.1` and `CL-3.2`.
     3. `"STFI flood zone hazardous chemical godown NBC Group J"` -> Must retrieve `CL-2.2` and `CL-5.1`.
     4. `"BSUS BLUS SFSP sum insured threshold 15 percent underinsurance"` -> Must retrieve `CL-1.1` and `CL-1.2`.
   - Command:
     ```powershell
     .\backend\venv\Scripts\python.exe backend\scripts\ingest_guidelines.py --verify-queries
     ```

4. **Confirm Success Criteria**
   - Collection `global_indian_pc_rules` contains `>= 16` uniquely tagged clause chunks.
   - All 4 sanity queries return their expected `clause_id` within top-3 results.
