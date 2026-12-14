# Omni-Risk — NVIDIA Nemotron 3.5 Lightning Configuration Report

- **Date:** 2026-12-14
- **Branch:** `main` (from baseline commit `c9e13b6`)
- **Provider:** NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)
- **Primary Model:** `nvidia/nemotron-3.5-lightning-30b-a3b`
- **Live NVIDIA API Verification:** **NOT EXECUTED** (offline mocked tests only; zero NVIDIA API credits consumed).

---

## 1. Original Configuration Problem
The repository's NVIDIA NIM integration previously defaulted to:
- `NVIDIA_MODEL = "nvidia/nemotron-3-ultra-550b-a55b"`
- `NVIDIA_FALLBACK_MODELS = "nvidia/nemotron-3.5-super-vl-120b-a12b"`

This caused the application to target Nemotron 3 Ultra by default and silently fall back to Nemotron 3.5 Super VL on failure, instead of running **NVIDIA Nemotron 3.5 Lightning 30B A3B** (`nvidia/nemotron-3.5-lightning-30b-a3b`) with explicit opt-in fallback behavior.

---

## 2. Files Changed
1. `backend/app/config.py` — Updated `NVIDIA_MODEL` default to `nvidia/nemotron-3.5-lightning-30b-a3b` and `NVIDIA_FALLBACK_MODELS` default to `""`.
2. `backend/app/services/llm_client.py` — Refined no-fallback logging and explicit primary failure error (`Primary NVIDIA NIM model '...' failed and no fallback models are configured (...)`); removed stale Nemotron Ultra comment.
3. `backend/app/main.py` — Updated FastAPI OpenAPI description to `nvidia/nemotron-3.5-lightning-30b-a3b`.
4. `.env.example` — Set `NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b`, `NVIDIA_FALLBACK_MODELS=`, `NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1`, `NVIDIA_ENABLE_THINKING=false`; preserved Gemini embeddings (`GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL=models/gemini-embedding-001`).
5. `README.md` — Updated provider/model docs, `.env` restart instructions, and Render environment variable instructions.
6. `frontend/src/components/GuidelinesPage.tsx` — Updated displayed model ID in UI documentation card.
7. `.agents/rules/01-architecture.md` & `.agents/rules/03-pydantic-rag.md` — Synced architecture rules to `nvidia/nemotron-3.5-lightning-30b-a3b`.
8. `backend/tests/test_backend.py`, `backend/tests/test_llm_guardrails.py`, `backend/tests/test_phase4_eval_sla.py` — Updated model assertions and added `test_nemotron_lightning_no_silent_fallback_and_env_override`.
9. `Docs/NEMOTRON_LIGHTNING_CONFIGURATION_REPORT.md` — This report.

---

## 3. Old vs. New Model Configuration

| Setting | Old Default | New Default |
|---|---|---|
| **Provider** | NVIDIA NIM (`langchain-nvidia-ai-endpoints==1.5.0`) | NVIDIA NIM (`langchain-nvidia-ai-endpoints==1.5.0`) |
| **`NVIDIA_MODEL`** | `nvidia/nemotron-3-ultra-550b-a55b` | **`nvidia/nemotron-3.5-lightning-30b-a3b`** |
| **`NVIDIA_FALLBACK_MODELS`** | `nvidia/nemotron-3.5-super-vl-120b-a12b` | **`""` (empty — no silent fallback)** |
| **`NVIDIA_BASE_URL`** | `https://integrate.api.nvidia.com/v1` | `https://integrate.api.nvidia.com/v1` |
| **`NVIDIA_API_KEY`** | `NVIDIA_API_KEY` | `NVIDIA_API_KEY` (unchanged) |
| **`NVIDIA_ENABLE_THINKING`** | `false` | `false` (reasoning disabled by default) |
| **`ASSESSMENT_SLA_BUDGET_SECONDS`** | `18.0` | `18.0` (shared E2E SLA preserved) |
| **Embeddings (`GEMINI_EMBEDDING_MODEL`)** | `models/gemini-embedding-001` via `GEMINI_API_KEY` | `models/gemini-embedding-001` via `GEMINI_API_KEY` (unchanged) |

### `ChatNVIDIA` Request Compatibility Verification (Offline)
Verified `langchain-nvidia-ai-endpoints==1.5.0` `ChatNVIDIA` construction offline with `model="nvidia/nemotron-3.5-lightning-30b-a3b"`, `base_url="https://integrate.api.nvidia.com/v1"`, `temperature=0.0`, `max_completion_tokens=4096`, `timeout=<remaining SLA>`, and `model_kwargs={"chat_template_kwargs": {"enable_thinking": False}}`. Direct JSON-schema prompt + `_strip_thinking_blocks()` + fenced/balanced `JSONDecoder().raw_decode()` + Pydantic v2 validation and `_extract_token_usage()` remain intact without weakening any guardrails.

---

## 4. Remaining Groq References Audit
A repository-wide `git grep -i groq` confirmed **zero active Groq runtime code, config keys, or dependencies**:
- `backend/tests/test_backend.py:132, 260` — **Active defensive negative assertions** verifying `GROQ_MODEL` does not exist on `Settings` and `groq_api_key_configured` is not exposed by `/health`.
- No active `GROQ_API_KEY`, `ChatGroq`, or `langchain-groq` imports exist anywhere in `backend/` or `frontend/`.

---

## 5. Tests Executed & Actual Results

| Suite | Command | Result |
|---|---|---|
| **Backend Full Suite** | `.\backend\venv\Scripts\pytest.exe backend\tests -v -p no:cacheprovider` | **76 passed, 0 failed** (6 Starlette deprecation warnings, `89.46s`) |
| **Offline `ChatNVIDIA` Constructor Check** | `python -c "... ChatNVIDIA(model='nvidia/nemotron-3.5-lightning-30b-a3b', ...) ..."` | **PASS** (`langchain-nvidia-ai-endpoints==1.5.0`) |
| **Frontend TypeScript + Vite Build** | `cd frontend; npx tsc --noEmit; npm run build` | **0 errors, built in `3.48s`** |

New & updated offline test coverage verified:
1. Default model is `nvidia/nemotron-3.5-lightning-30b-a3b` (`Settings(_env_file=None)`).
2. Environment variables (`NVIDIA_MODEL`, `NVIDIA_FALLBACK_MODELS`, `NVIDIA_BASE_URL`, `NVIDIA_API_KEY`) cleanly override defaults.
3. `NVIDIA_API_KEY` is read and passed to `ChatNVIDIA`.
4. Default `nvidia_fallback_models_list` is empty (`[]`).
5. Explicit `NVIDIA_FALLBACK_MODELS` is used only when configured.
6. Exact model ID `nvidia/nemotron-3.5-lightning-30b-a3b` reaches `ChatNVIDIA`.
7. Failed primary call without a fallback raises an explicit `RuntimeError` with zero silent fallback calls.
8. Existing timeout and shared `18.0s` E2E SLA behavior (`HTTP 504`) remains intact.
9. Gemini embeddings (`models/gemini-embedding-001` via `GEMINI_API_KEY`) remain unchanged.

---

## 6. NVIDIA Live API Verification Status
**NOT EXECUTED (Pending Authorized Live Test).** No live request was sent to `https://integrate.api.nvidia.com/v1` during this configuration change. Live inference latency, token usage, and JSON adherence for `nvidia/nemotron-3.5-lightning-30b-a3b` must be confirmed via an authorized live test or `python backend/scripts/run_evaluation.py --mode live-e2e`.

---

## 7. Exact Local `.env` Configuration Instructions
Update your local `.env` (never commit `.env` to Git):
```env
NVIDIA_API_KEY=your_nvidia_api_key_here
NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
NVIDIA_FALLBACK_MODELS=
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
NVIDIA_ENABLE_THINKING=false
ASSESSMENT_SLA_BUDGET_SECONDS=18.0

# Keep Gemini strictly for ChromaDB embeddings
GEMINI_API_KEY=your_google_ai_studio_api_key_here
GEMINI_EMBEDDING_MODEL=models/gemini-embedding-001
```
**Restart backend after editing `.env`:** Stop `uvicorn` (`Ctrl+C`) and restart:
```powershell
.\backend\venv\Scripts\uvicorn.exe app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```
Verify active config via `GET http://127.0.0.1:8000/health` (`"model": "nvidia/nemotron-3.5-lightning-30b-a3b"`, `"backup_model": null`).

---

## 8. Exact Render Environment Variable Instructions
In Render Dashboard → **Web Service → Environment → Environment Variables**, set:
- `NVIDIA_API_KEY` = `<your_nvidia_nim_api_key>`
- `NVIDIA_MODEL` = `nvidia/nemotron-3.5-lightning-30b-a3b`
- `NVIDIA_FALLBACK_MODELS` = *(empty string, or comma-separated NIM fallback model IDs if desired)*
- `NVIDIA_BASE_URL` = `https://integrate.api.nvidia.com/v1`
- `NVIDIA_ENABLE_THINKING` = `false`
- `ASSESSMENT_SLA_BUDGET_SECONDS` = `18.0`
- `GEMINI_API_KEY` = `<your_google_ai_studio_api_key>`
- `GEMINI_EMBEDDING_MODEL` = `models/gemini-embedding-001`

Click **Save Changes** to trigger a Render redeploy, then verify `GET https://<your-render-service>/health`.

---

## 9. Remaining Limitations
- **Live Hosted Model Verification Pending:** Hosted NIM behavior for `nvidia/nemotron-3.5-lightning-30b-a3b` (including whether the hosted endpoint accepts `chat_template_kwargs.enable_thinking` cleanly and meets `<20s` E2E latency) is verified offline only until an authorized live call is executed.
- **Historical Audit Docs:** Earlier point-in-time audit reports (`Docs/COMPREHENSIVE_TECHNICAL_AUDIT.md`, `Docs/architecture_and_audit.md`, `Docs/final_harsh_audit.md`) intentionally preserve historical references to the prior Nemotron Ultra default.
