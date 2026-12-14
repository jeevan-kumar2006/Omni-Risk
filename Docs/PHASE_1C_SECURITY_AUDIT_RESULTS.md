# PHASE 1C — AUTHENTICATION RATE LIMITING & IMMUTABLE AUDIT ATTRIBUTION RESULTS

- **Scope:** `FIND-05` (Login Rate Limiter Hardening) & `FIND-11` (Immutable Historical Audit Attribution on User Deletion).
- **Files Modified:**
  - `backend/app/config.py` (`TRUST_PROXY_HEADERS`, `TRUSTED_PROXY_IPS`, `AUTH_RATE_LIMIT_MAX_BUCKETS`)
  - `backend/app/routers/auth.py` (trusted-proxy `_client_key`, bounded `OrderedDict` LRU/FIFO eviction, dual `ip:` + `acct:` tracking, account enumeration safety)
  - `backend/app/models.py` (`actor_user_id`, `actor_email`, `actor_name` on `AssessmentAudit`)
  - `backend/alembic/versions/0007_audit_actor_attribution.py` (idempotent additive migration)
  - `backend/app/services/seeder.py` (additive SQLite schema parity)
  - `backend/app/services/risk_engine.py` (`actor` snapshot captured at assessment time)
  - `backend/app/schemas/steps.py` & `backend/app/routers/clients.py` (expose `actor_user_id`, `actor_email`, `actor_name` in history/comparison responses)
  - `backend/app/routers/admin.py` (safe deletion preserves `AssessmentAudit`, `UnderwriterSubmission`, and `WalletLedger` attribution via tombstoning)
- **New Regression Suite:** `backend/tests/test_phase1c_security_audit.py`

---

## A. Authentication Rate-Limiting Hardening (`FIND-05`)

1. **Trusted Proxy Verification:** `_client_key(request)` now uses `request.client.host` by default and **only** reads `X-Forwarded-For` when `TRUST_PROXY_HEADERS=True` AND `request.client.host` is inside `TRUSTED_PROXY_IPS`. Arbitrary client-supplied `X-Forwarded-For` rotation no longer bypasses rate limits.
2. **Bounded Memory (`OrderedDict`):** `_FAILED_ATTEMPTS` prunes expired entries on access/write and evicts oldest keys whenever active bucket count reaches `AUTH_RATE_LIMIT_MAX_BUCKETS` (`5000` default).
3. **Dual Client + Account Controls & Reset:** Tracks both `ip:{client_ip}` and `acct:{email_norm}` keys and clears both upon valid login.
4. **Account Enumeration Protection:** Checks `user is None or not verify_password(...)` before inspecting `is_terminated`, so missing users, wrong passwords on active users, and wrong passwords on terminated users all return identical `401 Invalid email or password.`.

## B. Immutable Historical Audit Attribution (`FIND-11`)

1. **Conceptual Separation & Additive Schema:** `AssessmentAudit` now captures immutable `actor_user_id`, `actor_email`, and `actor_name` at execution time (via additive Alembic revision `0007_audit_actor_attribution` and fallback resolution for legacy rows).
2. **Safe Deletion Behavior (`DELETE /api/admin/users/{id}`):**
   - Active `Client` workspaces are reassigned to `admin.id` so operations continue uninterrupted.
   - If the user has **any** `AssessmentAudit`, `UnderwriterSubmission`, or `WalletLedger` history, the account is safely tombstoned (`is_terminated=True`) rather than rewriting `AssessmentAudit.underwriter_id` to Admin or deleting ledgers. Existing JWTs return `401` immediately and re-login returns `403`.
   - Only accounts with zero historical audits/submissions/ledger records are hard-deleted from `users`.

## C. Remaining Production Deployment Risks (Documented Honestly)

- **Single-Process Rate Limiter:** `_FAILED_ATTEMPTS` remains an in-memory per-process `OrderedDict`; multi-worker (`uvicorn --workers > 1`) or multi-replica deployments require a shared Redis store for global rate-limit enforcement.
- **SQLite Concurrency:** SQLite (even in WAL mode) restricts concurrent write throughput to one writer; migrate to PostgreSQL before scaling beyond a single backend instance.
- **JWT Storage in Browser:** Frontend stores JWTs in `sessionStorage` rather than `HttpOnly` cookies (mitigated against cross-tab persistence, still sensitive to any XSS vector).
- **Proxy Deployment Configuration:** When deploying behind Render/Nginx reverse proxies, set `TRUST_PROXY_HEADERS=true` and restrict `TRUSTED_PROXY_IPS` to known gateway IPs.
