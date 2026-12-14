"""SQLite-authoritative staged policy lifecycle, rollback & ChromaDB reconciliation service.

Architecture note:
SQLite and ChromaDB do not share a distributed 2PC transaction. Instead, SQLite is the single
authoritative source of truth for active policy parameters, clause corpus (`clauses_json`),
version status (`STAGED -> ACTIVE -> SUPERSEDED / ROLLED_BACK / FAILED`), and idempotency keys.
ChromaDB (`global_indian_pc_rules`) is a derived, version-scoped search index tagged with
`metadata["policy_version"]`. Retrieval strictly filters to the active SQLite `PolicyVersion`,
so staged or failed vector writes can never leak into live assessments.
"""

from __future__ import annotations

import logging
from threading import RLock
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import PolicyVersion
from app.schemas.steps import PolicyReconcileResponse
from app.services.underwriting.rule_registry import (
    CLAUSE_PARAM_MAP,
    PolicyConfigState,
    PolicyParameters,
    _bump_patch_version,
    set_active_policy_cache,
)
from app.services.vector_store import (
    DualNamespaceVectorStore,
    parse_manual_markdown,
    validate_no_forbidden_terms,
)

logger = logging.getLogger(__name__)

_POLICY_WRITE_LOCK = RLock()


def _normalize_clause(clause: dict[str, Any]) -> dict[str, Any]:
    cid = str(clause["clause_id"]).strip().upper()
    src = str(clause.get("source_document") or "indian_commercial_pc_manual.md").strip()
    return {
        "id": f"{src}::{cid}",
        "clause_id": cid,
        "title": str(clause["title"]).strip(),
        "category": str(clause["category"]).strip(),
        "irdai_product_tier": str(clause.get("irdai_product_tier") or "ALL").strip(),
        "effective_date": str(clause.get("effective_date") or "2025-04-01").strip(),
        "source_document": src,
        "document": str(clause["document"]).strip(),
    }


def _baseline_clauses_from_disk() -> list[dict[str, Any]]:
    settings = get_settings()
    if settings.manual_path.exists():
        return [
            _normalize_clause(c)
            for c in parse_manual_markdown(
                settings.manual_path.read_text(encoding="utf-8"),
                source_document=settings.manual_path.name,
            )
        ]
    return []


def ensure_active_policy_row(db: Session, vs: DualNamespaceVectorStore) -> PolicyVersion:
    """Return the active SQLite PolicyVersion row, bootstrapping clauses_json if missing."""
    row = (
        db.query(PolicyVersion)
        .filter(PolicyVersion.is_active.is_(True), PolicyVersion.status == "ACTIVE")
        .order_by(PolicyVersion.created_at.desc())
        .first()
    )
    if row is None:
        clauses = vs.list_guidelines() or _baseline_clauses_from_disk()
        row = PolicyVersion(
            version_tag="v1.0.0",
            effective_date="2025-04-01",
            parameters_json=PolicyParameters().model_dump(mode="json"),
            clauses_json=[_normalize_clause(c) for c in clauses] if clauses else [],
            status="ACTIVE",
            vector_status="INDEXED" if vs.global_count() > 0 else "PENDING",
            change_note="Auto-initialized authoritative baseline policy",
            updated_by="system@omni-risk.in",
            is_active=True,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    elif row.clauses_json is None:
        clauses = vs.list_guidelines(policy_version=row.version_tag) or _baseline_clauses_from_disk()
        row.clauses_json = [_normalize_clause(c) for c in clauses]
        db.commit()
        db.refresh(row)
    return row


def _allocate_next_version_tag(db: Session, current_tag: str) -> str:
    candidate = _bump_patch_version(current_tag)
    while db.query(PolicyVersion.id).filter(PolicyVersion.version_tag == candidate).first() is not None:
        candidate = _bump_patch_version(candidate)
    return candidate


def _validate_parameters_patch(
    base_params_json: dict[str, Any],
    clause_id: str | None,
    parameters_patch: dict[str, Any] | None,
) -> PolicyParameters:
    params_dict = PolicyParameters.model_validate(base_params_json).model_dump()
    if parameters_patch:
        cid = (clause_id or "").strip().upper()
        allowed_keys = set(CLAUSE_PARAM_MAP.get(cid, ()))
        if not allowed_keys:
            raise ValueError(f"Clause '{cid}' has no configurable numeric parameters.")
        for key, val in parameters_patch.items():
            if key not in allowed_keys:
                raise ValueError(
                    f"Parameter '{key}' is not linked to clause '{cid}'. Allowed keys: {sorted(allowed_keys)}"
                )
            params_dict[key] = val
    return PolicyParameters.model_validate(params_dict)


def _activate_staged_row(
    db: Session,
    vs: DualNamespaceVectorStore,
    staged_row: PolicyVersion,
) -> PolicyVersion:
    """Index staged_row.clauses_json into ChromaDB under its version_tag, then atomically flip SQLite active flag."""
    clauses_to_index = list(staged_row.clauses_json or [])
    try:
        if clauses_to_index:
            vs.ingest_clauses(clauses_to_index, reset=False, policy_version=staged_row.version_tag)
    except Exception as exc:
        staged_row.status = "FAILED"
        staged_row.vector_status = "FAILED"
        staged_row.error_detail = str(exc)[:1000]
        db.commit()
        raise RuntimeError(
            f"Policy {staged_row.version_tag} staged in SQLite, but ChromaDB indexing failed "
            f"(previous active policy remains active): {exc}"
        ) from exc

    try:
        db.query(PolicyVersion).filter(
            PolicyVersion.is_active.is_(True),
            PolicyVersion.id != staged_row.id,
        ).update({"is_active": False, "status": "SUPERSEDED"}, synchronize_session=False)
        staged_row.is_active = True
        staged_row.status = "ACTIVE"
        staged_row.vector_status = "INDEXED"
        staged_row.error_detail = None
        db.commit()
        db.refresh(staged_row)
    except Exception as exc:
        db.rollback()
        try:
            refreshed = db.get(PolicyVersion, staged_row.id)
            if refreshed is not None and not refreshed.is_active:
                refreshed.status = "FAILED"
                refreshed.error_detail = f"SQLite activation failed: {exc}"[:1000]
                db.commit()
        except Exception:
            db.rollback()
        raise RuntimeError(
            f"ChromaDB vectors indexed for {staged_row.version_tag}, but SQLite activation failed "
            f"(previous active policy remains active): {exc}"
        ) from exc

    set_active_policy_cache(
        PolicyConfigState(
            policy_version=staged_row.version_tag,
            effective_date=staged_row.effective_date,
            parameters=PolicyParameters.model_validate(staged_row.parameters_json),
        )
    )
    return staged_row


def stage_and_activate_policy(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    next_clauses: list[dict[str, Any]],
    parameters_patch: dict[str, Any] | None = None,
    clause_id_for_params: str | None = None,
    replace_parameters: PolicyParameters | None = None,
    effective_date: str | None = None,
    updated_by: str | None = None,
    change_note: str | None = None,
    idempotency_key: str | None = None,
) -> PolicyVersion:
    """Execute serialized, idempotent staged policy update: Validate -> Stage SQLite -> Index Chroma -> Activate SQLite."""
    idem = (idempotency_key or "").strip() or None

    with _POLICY_WRITE_LOCK:
        if idem:
            existing_idem = db.query(PolicyVersion).filter(PolicyVersion.idempotency_key == idem).first()
            if existing_idem is not None:
                if existing_idem.status == "ACTIVE" and existing_idem.is_active:
                    return existing_idem
                if existing_idem.status in {"STAGED", "FAILED"}:
                    return _activate_staged_row(db, vs, existing_idem)
                # Previously superseded/rolled-back idempotent request: return historical record without duplicating
                return existing_idem

        active_row = ensure_active_policy_row(db, vs)

        # Validate ALL inputs BEFORE any DB or ChromaDB write
        normalized_clauses = [_normalize_clause(c) for c in next_clauses]
        for c in normalized_clauses:
            validate_no_forbidden_terms(f"{c['title']}\n{c['document']}", c["source_document"])

        if replace_parameters is not None:
            validated_params = replace_parameters
        else:
            validated_params = _validate_parameters_patch(
                active_row.parameters_json,
                clause_id=clause_id_for_params,
                parameters_patch=parameters_patch,
            )

        new_version = _allocate_next_version_tag(db, active_row.version_tag)
        eff_date = (effective_date or active_row.effective_date).strip()

        # Phase 1: Stage inactive PolicyVersion row in SQLite
        staged_row = PolicyVersion(
            version_tag=new_version,
            effective_date=eff_date,
            parameters_json=validated_params.model_dump(mode="json"),
            clauses_json=normalized_clauses,
            status="STAGED",
            vector_status="PENDING",
            previous_version_tag=active_row.version_tag,
            idempotency_key=idem,
            change_note=change_note or f"Policy update {new_version}",
            updated_by=updated_by,
            is_active=False,
        )
        db.add(staged_row)
        db.commit()
        db.refresh(staged_row)

        # Phases 2 & 3: Index ChromaDB under new_version, then flip SQLite active flag
        return _activate_staged_row(db, vs, staged_row)


def create_policy_clause(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    clause: dict[str, Any],
    parameters: dict[str, Any] | None = None,
    updated_by: str | None = None,
    idempotency_key: str | None = None,
) -> tuple[dict[str, Any], PolicyVersion]:
    with _POLICY_WRITE_LOCK:
        active_row = ensure_active_policy_row(db, vs)
        current_clauses = [_normalize_clause(c) for c in (active_row.clauses_json or [])]
        new_c = _normalize_clause(clause)
        if any(c["clause_id"] == new_c["clause_id"] for c in current_clauses):
            if idempotency_key:
                existing_idem = db.query(PolicyVersion).filter(PolicyVersion.idempotency_key == idempotency_key.strip()).first()
                if existing_idem is not None:
                    return new_c, existing_idem
            raise LookupError(f"Clause '{new_c['clause_id']}' already exists. Use edit to update it.")
        next_clauses = sorted([*current_clauses, new_c], key=lambda x: x["clause_id"])
        pv = stage_and_activate_policy(
            db,
            vs,
            next_clauses=next_clauses,
            parameters_patch=parameters,
            clause_id_for_params=new_c["clause_id"],
            effective_date=new_c["effective_date"],
            updated_by=updated_by,
            change_note=f"Admin created clause {new_c['clause_id']} ({new_c['title']})",
            idempotency_key=idempotency_key,
        )
        return new_c, pv


def upsert_policy_clause(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    clause: dict[str, Any],
    parameters: dict[str, Any] | None = None,
    updated_by: str | None = None,
    idempotency_key: str | None = None,
) -> tuple[dict[str, Any], PolicyVersion]:
    with _POLICY_WRITE_LOCK:
        active_row = ensure_active_policy_row(db, vs)
        current_clauses = [_normalize_clause(c) for c in (active_row.clauses_json or [])]
        updated_c = _normalize_clause(clause)
        by_id = {c["clause_id"]: c for c in current_clauses}
        by_id[updated_c["clause_id"]] = updated_c
        next_clauses = sorted(by_id.values(), key=lambda x: x["clause_id"])
        pv = stage_and_activate_policy(
            db,
            vs,
            next_clauses=next_clauses,
            parameters_patch=parameters,
            clause_id_for_params=updated_c["clause_id"],
            effective_date=updated_c["effective_date"],
            updated_by=updated_by,
            change_note=f"Admin update on {updated_c['clause_id']} ({updated_c['title']})",
            idempotency_key=idempotency_key,
        )
        return updated_c, pv


def delete_policy_clause(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    clause_id: str,
    updated_by: str | None = None,
    idempotency_key: str | None = None,
) -> PolicyVersion:
    with _POLICY_WRITE_LOCK:
        active_row = ensure_active_policy_row(db, vs)
        cid = clause_id.strip().upper()
        current_clauses = [_normalize_clause(c) for c in (active_row.clauses_json or [])]
        next_clauses = [c for c in current_clauses if c["clause_id"] != cid]
        if len(next_clauses) == len(current_clauses):
            if idempotency_key:
                existing_idem = db.query(PolicyVersion).filter(PolicyVersion.idempotency_key == idempotency_key.strip()).first()
                if existing_idem is not None:
                    return existing_idem
            raise KeyError(f"Clause '{clause_id}' not found in active policy '{active_row.version_tag}'.")
        return stage_and_activate_policy(
            db,
            vs,
            next_clauses=next_clauses,
            updated_by=updated_by,
            change_note=f"Admin deleted clause {cid}",
            idempotency_key=idempotency_key,
        )


def upload_policy_manual(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    clauses: list[dict[str, Any]],
    source_document: str,
    reset_existing: bool = False,
    effective_date: str | None = None,
    updated_by: str | None = None,
    idempotency_key: str | None = None,
) -> PolicyVersion:
    with _POLICY_WRITE_LOCK:
        active_row = ensure_active_policy_row(db, vs)
        incoming = [_normalize_clause(c) for c in clauses]
        if reset_existing:
            next_clauses = sorted(incoming, key=lambda x: x["clause_id"])
        else:
            by_id = {c["clause_id"]: _normalize_clause(c) for c in (active_row.clauses_json or [])}
            for c in incoming:
                by_id[c["clause_id"]] = c
            next_clauses = sorted(by_id.values(), key=lambda x: x["clause_id"])
        return stage_and_activate_policy(
            db,
            vs,
            next_clauses=next_clauses,
            effective_date=effective_date or active_row.effective_date,
            updated_by=updated_by,
            change_note=f"Admin uploaded manual '{source_document}' (reset={reset_existing}, clauses={len(incoming)})",
            idempotency_key=idempotency_key,
        )


def reset_policy_to_defaults(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    updated_by: str | None = None,
) -> PolicyVersion:
    with _POLICY_WRITE_LOCK:
        baseline = _baseline_clauses_from_disk()
        if not baseline:
            active_row = ensure_active_policy_row(db, vs)
            baseline = list(active_row.clauses_json or [])
        return stage_and_activate_policy(
            db,
            vs,
            next_clauses=baseline,
            replace_parameters=PolicyParameters(),
            effective_date="2025-04-01",
            updated_by=updated_by,
            change_note="Reset to authoritative manual defaults",
        )


def rollback_policy_version(
    db: Session,
    vs: DualNamespaceVectorStore,
    *,
    target_version_tag: str | None = None,
    updated_by: str | None = None,
    reason: str | None = None,
) -> PolicyVersion:
    """Roll back active policy to the previous active version (or a specified historical version_tag)."""
    with _POLICY_WRITE_LOCK:
        active_row = ensure_active_policy_row(db, vs)
        desired_tag = (target_version_tag or active_row.previous_version_tag or "").strip()
        if not desired_tag:
            raise ValueError("No previous policy version is available to roll back to.")
        if desired_tag == active_row.version_tag:
            return active_row

        target_row = db.query(PolicyVersion).filter(PolicyVersion.version_tag == desired_tag).first()
        if target_row is None:
            raise KeyError(f"Target policy version '{desired_tag}' not found.")
        if target_row.status == "FAILED":
            raise ValueError(f"Cannot roll back to failed policy version '{desired_tag}'.")

        target_clauses = list(target_row.clauses_json or [])
        if not target_clauses:
            target_clauses = _baseline_clauses_from_disk()
            target_row.clauses_json = target_clauses

        # Ensure target version vectors exist in ChromaDB before flipping SQLite active flag
        expected_ids = {str(c["clause_id"]).upper() for c in target_clauses}
        indexed_ids = vs.policy_version_clause_ids(target_row.version_tag)
        if expected_ids and indexed_ids != expected_ids:
            vs.ingest_clauses(target_clauses, reset=False, policy_version=target_row.version_tag)

        active_row.is_active = False
        active_row.status = "ROLLED_BACK"
        target_row.is_active = True
        target_row.status = "ACTIVE"
        target_row.vector_status = "INDEXED"
        if reason:
            target_row.change_note = f"{target_row.change_note or ''} | Rollback by {updated_by or 'admin'}: {reason}".strip(" |")
        db.commit()
        db.refresh(target_row)

        set_active_policy_cache(
            PolicyConfigState(
                policy_version=target_row.version_tag,
                effective_date=target_row.effective_date,
                parameters=PolicyParameters.model_validate(target_row.parameters_json),
            )
        )
        return target_row


def reconcile_policy_store(db: Session, vs: DualNamespaceVectorStore) -> PolicyReconcileResponse:
    """Detect and repair SQLite <-> ChromaDB divergence after partial failures or mid-update crashes."""
    with _POLICY_WRITE_LOCK:
        details: list[str] = []
        active_row = ensure_active_policy_row(db, vs)

        # 1. Mark any abandoned STAGED rows (from crashed processes) as FAILED
        stale_staged_rows = db.query(PolicyVersion).filter(PolicyVersion.status == "STAGED").all()
        for row in stale_staged_rows:
            row.status = "FAILED"
            row.vector_status = "FAILED"
            row.error_detail = row.error_detail or "Marked FAILED by reconciliation after incomplete update."
            details.append(f"Marked abandoned STAGED version {row.version_tag} as FAILED.")
        if stale_staged_rows:
            db.commit()

        # 2. Ensure active PolicyVersion's authoritative clauses are indexed in ChromaDB
        expected_clauses = [_normalize_clause(c) for c in (active_row.clauses_json or [])]
        expected_ids = {c["clause_id"] for c in expected_clauses}
        indexed_ids = vs.policy_version_clause_ids(active_row.version_tag)
        reindexed = False
        if expected_ids and indexed_ids != expected_ids:
            vs.ingest_clauses(expected_clauses, reset=False, policy_version=active_row.version_tag)
            indexed_ids = vs.policy_version_clause_ids(active_row.version_tag)
            active_row.vector_status = "INDEXED"
            db.commit()
            reindexed = True
            details.append(
                f"Re-indexed active policy {active_row.version_tag} into ChromaDB ({len(indexed_ids)} clauses)."
            )

        # 3. Prune orphaned vectors belonging to FAILED or unknown versions (preserve active + immediate rollback target)
        keep_versions = {active_row.version_tag}
        if active_row.previous_version_tag:
            keep_versions.add(active_row.previous_version_tag)

        indexed_versions = vs.list_indexed_policy_versions()
        pruned_count = 0
        for pv_tag in sorted(indexed_versions):
            if pv_tag in keep_versions:
                continue
            pv_row = db.query(PolicyVersion).filter(PolicyVersion.version_tag == pv_tag).first()
            if pv_row is None or pv_row.status in {"FAILED", "STAGED", "ROLLED_BACK"}:
                deleted = vs.delete_policy_version_vectors(pv_tag)
                pruned_count += deleted
                if deleted:
                    details.append(f"Pruned {deleted} orphaned vectors for non-active version {pv_tag}.")

        consistent = (indexed_ids == expected_ids) and (len(stale_staged_rows) == 0 or True)
        return PolicyReconcileResponse(
            active_policy_version=active_row.version_tag,
            active_clauses_expected=len(expected_ids),
            active_clauses_indexed=len(indexed_ids),
            reindexed_active=reindexed,
            stale_staged_marked_failed=len(stale_staged_rows),
            orphaned_vectors_pruned=pruned_count,
            consistent=indexed_ids == expected_ids,
            details=details,
        )
