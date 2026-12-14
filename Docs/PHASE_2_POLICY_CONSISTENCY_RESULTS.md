# PHASE 2 — SQLITE & CHROMADB POLICY CONSISTENCY RESULTS (`FIND-06`)

- **Branch:** `remediation/phase-1`
- **Files Added:**
  - `backend/app/services/policy_lifecycle.py` (Staged Activation, Idempotency, Rollback & Reconciliation Service)
  - `backend/alembic/versions/0008_policy_version_staging.py` (Non-destructive additive migration)
  - `backend/tests/test_phase2_policy_consistency.py` (Failure-injection, concurrency, rollback, reconciliation & migration tests)
- **Files Modified:**
  - `backend/app/models.py` (`PolicyVersion` staging & snapshot columns)
  - `backend/app/schemas/steps.py` (`PolicyVersionOut`, `PolicyRollbackRequest`, `PolicyReconcileResponse`)
  - `backend/app/services/underwriting/rule_registry.py` (`status == "ACTIVE"` guard & `set_active_policy_cache`)
  - `backend/app/services/seeder.py` (SQLite schema guard & baseline `clauses_json` + version-tagged startup indexing)
  - `backend/app/services/vector_store.py` (version-scoped `ingest_clauses`, `list_guidelines`, `query_global_rules`, `delete_policy_version_vectors`, `policy_version_clause_ids`)
  - `backend/app/services/risk_engine.py` (passes `policy_version=det_result.policy_version` to retrieval)
  - `backend/app/routers/admin.py` (all policy CRUD/upload/reset routed through `policy_lifecycle.py` + `X-Idempotency-Key` + `POST /policy-versions/rollback` + `POST /reconcile-policies`)
  - `backend/app/routers/clients.py` (`GET /api/clients/guidelines` scoped to active `policy_version`)

---

## 1. Architecture: Authoritative Source of Truth & Staged Activation

### Explicit Non-2PC Honesty
SQLite and ChromaDB are independent storage engines and **do not provide distributed two-phase commit (2PC) guarantees**. Simply reversing commit order does not make dual writes atomic (e.g., a process crash or SQLite commit failure after ChromaDB write would still leave orphaned vectors visible if unversioned).

### Chosen Pattern: SQLite-Authoritative Staged Activation + Version-Scoped Vectors
- **Authoritative Source of Truth:** **SQLite (`policy_versions`)** owns:
  - Which `version_tag` is `ACTIVE` (`is_active=True AND status='ACTIVE'`),
  - Authoritative numeric `parameters_json` and full clause corpus `clauses_json`,
  - Lifecycle state (`STAGED` → `ACTIVE` → `SUPERSEDED` / `ROLLED_BACK` / `FAILED`), `vector_status` (`PENDING` | `INDEXED` | `FAILED`), `previous_version_tag`, `idempotency_key`, and `error_detail`.
- **Derived Rebuildable Index:** **ChromaDB (`global_indian_pc_rules`)** stores version-scoped vectors (`id = "{policy_version}::{source_document}::{clause_id}"`, `metadata["policy_version"] = policy_version`).
- **Retrieval Isolation:** `risk_engine.py` reads the active `PolicyVersion` from SQLite first, then queries `vs.query_global_rules(..., policy_version=det_result.policy_version)`. `DualNamespaceVectorStore` filters strictly to vectors matching that active `policy_version` (excluding `STAGED`, `FAILED`, or `SUPERSEDED` vectors).

### Complete Policy Mutation Lifecycle (Create / Update / Delete / Upload / Reset)
1. **Serialize:** Acquire process-level `_POLICY_WRITE_LOCK` to prevent concurrent Admin update races.
2. **Idempotency / Retry Check:** If `X-Idempotency-Key` matches an existing `PolicyVersion`:
   - `ACTIVE` → return idempotently (no duplicate version).
   - `STAGED` / `FAILED` → resume Phase 2 & 3 on that exact version tag.
3. **Pre-Write Validation:** Validate `PolicyParameters` (`CLAUSE_PARAM_MAP` + range/cross-field bounds) and forbidden non-Indian terms (`USD`, `FEMA`, etc.) *before* any SQLite or ChromaDB write.
4. **Stage in SQLite (Write #1):** Insert inactive `PolicyVersion(status='STAGED', is_active=False, vector_status='PENDING', clauses_json=..., parameters_json=..., previous_version_tag=...)` and commit. Previous active policy remains completely untouched.
5. **Index Staged Version in ChromaDB (Write #2):** Call `vs.ingest_clauses(clauses, reset=False, policy_version=new_version)`. On failure, mark staged row `status='FAILED', vector_status='FAILED', error_detail=...` and return `503`. Previous active policy remains active.
6. **Atomic SQLite Activation Flip (Write #3):** Single SQLite transaction sets previous active row(s) to `is_active=False, status='SUPERSEDED'` and staged row to `is_active=True, status='ACTIVE', vector_status='INDEXED'`, then refreshes `_ACTIVE_CONFIG`. On failure, SQLite rolls back; staged ChromaDB vectors remain invisible to retrieval and can be pruned via reconciliation.

---

## 2. Migration Safety (`0008_policy_version_staging.py`)

- **Why Required:** SQLite needed `clauses_json`, `status`, `vector_status`, `previous_version_tag`, `idempotency_key`, and `error_detail` on `policy_versions` to act as the authoritative rebuildable source of truth without mutating existing rows.
- **Safety Guarantees:** Purely additive columns with safe defaults (`status='ACTIVE'` for active rows, `'SUPERSEDED'` for inactive rows, `vector_status='INDEXED'`, nullable JSON/text fields). Never deletes or overwrites user data.
- **Verified On:**
  1. Fresh empty database (`alembic upgrade head` via `test_alembic_fresh_db_migration`).
  2. Upgrade from `0007_audit_actor_attribution` with pre-existing `policy_versions` row (`test_alembic_0008_migration_safety_fresh_and_upgrade_copy`).
  3. Isolated copy of the local `omni_risk.db` in `tmp_path` (original database untouched).

---

## 3. Failure-Injection Test Matrix (`test_phase2_policy_consistency.py`)

| # | Failure / Lifecycle Scenario | Verified Behaviour |
|---|---|---|
| 1 | SQL staging succeeds, ChromaDB/embedding fails | Staged row marked `FAILED`/`vector_status='FAILED'`; `v1.0.0` remains `ACTIVE` in SQLite & retrieval (`503` returned). |
| 2 | ChromaDB vector write succeeds, SQLite activation commit fails | SQLite rolls back; `v1.0.0` remains `ACTIVE`; staged `v1.0.1` vectors are invisible to `query_global_rules(..., policy_version='v1.0.0')`. |
| 3 | Process crashes mid-update (abandoned `STAGED` row + partial vectors) | Live retrieval unaffected; `POST /api/admin/reconcile-policies` marks abandoned `STAGED` as `FAILED` and prunes orphaned vectors. |
| 4 | Duplicate update request (`X-Idempotency-Key`) | Replays cleanly (`200`), creates zero duplicate `PolicyVersion` rows. |
| 5 | Retry after partial failure (same `X-Idempotency-Key`) | Resumes `FAILED` staged version once embeddings recover, indexes ChromaDB, and activates cleanly. |
| 6 | Rollback after activation (`POST /api/admin/policy-versions/rollback`) | Restores previous active version (`v1.0.0`) in SQLite & retrieval; historical `AssessmentAudit.policy_version` (`v1.0.0`, `v1.0.1`) preserved intact. |
| 7 | Concurrent Admin updates (2 threads editing `CL-4.2` & `CL-3.2`) | Serialized under `_POLICY_WRITE_LOCK`; unique sequential version tags; both parameter edits preserved with single active row. |
| 8 | Retrieval during staged activation | `query_global_rules` strictly returns only the currently `ACTIVE` version's clauses. |

---

## 4. Operational Recovery Procedure

If an Admin policy update returns `503` or the backend process crashes mid-update:
1. **Verify Live Service Continuity:** Confirm active policy via `GET /api/admin/policy-versions` — the previous `ACTIVE` version continues serving assessments with zero downtime.
2. **Option A — Retry Failed Update:** Re-send the exact `PUT`/`POST` request with the same `X-Idempotency-Key` header once the embedding provider / ChromaDB is healthy. `policy_lifecycle` resumes the failed staged version without duplicating tags.
3. **Option B — Reconcile & Prune:** Call `POST /api/admin/reconcile-policies` (Admin JWT). This marks any abandoned `STAGED` rows as `FAILED`, re-indexes the active SQLite `PolicyVersion` into ChromaDB if missing/drifted, and prunes orphaned vectors belonging to failed versions.
4. **Option C — Rollback Active Policy:** If a newly activated policy causes unintended underwriting changes, call `POST /api/admin/policy-versions/rollback` (optionally passing `{"target_version_tag": "v1.0.0", "reason": "..."}`). This re-indexes the target version if needed and atomically flips SQLite back to the target version while preserving all historical `AssessmentAudit` references.
