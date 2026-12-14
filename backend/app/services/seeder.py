"""Idempotent Render-resilient startup seeder for SQLite & ChromaDB."""

from __future__ import annotations

from datetime import datetime, timezone
import logging
import secrets

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.config import get_settings
from app.database import Base, engine
from app.models import Client, ClientStepData, DocumentArtifact, PolicyVersion, User
from app.schemas.steps import ExtractionMetadata
from app.services.pdf_parser import (
    build_skipped_step_payload,
    extract_pdf_with_metadata,
    parse_step_pdf_with_metadata,
)
from app.services.underwriting.rule_registry import PolicyParameters
from app.services.vector_store import DualNamespaceVectorStore, get_vector_store, parse_manual_markdown
from scripts.generate_synthetic_pdfs import generate_all_synthetic_pdfs, get_demo_scenarios

logger = logging.getLogger(__name__)

STEP_PDF_FILENAMES = {
    1: "01_gst_ce_valuation.pdf",
    2: "02_structural_oc_hazard.pdf",
    3: "03_state_fire_noc_audit.pdf",
    4: "04_prior_claims_loss_run.pdf",
}


def _ensure_sqlite_schema(db: Session) -> None:
    """Ensure new columns exist in pre-existing SQLite DBs even if Alembic wasn't run manually."""
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "sqlite":
        return

    def _cols(table: str) -> set[str]:
        rows = db.execute(text(f"PRAGMA table_info({table})")).fetchall()
        return {str(r[1]) for r in rows}

    u_cols = _cols("users")
    if "avatar_url" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN avatar_url TEXT"))
    if "designation" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN designation VARCHAR(64) NOT NULL DEFAULT 'Junior Underwriter'"))
        db.execute(text("UPDATE users SET designation = 'Admin' WHERE role = 'ADMIN'"))
    if "wallet_balance_inr" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN wallet_balance_inr INTEGER NOT NULL DEFAULT 0"))
    if "is_flagged_for_termination" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN is_flagged_for_termination BOOLEAN NOT NULL DEFAULT 0"))
    if "termination_reason" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN termination_reason TEXT"))
    if "is_terminated" not in u_cols:
        db.execute(text("ALTER TABLE users ADD COLUMN is_terminated BOOLEAN NOT NULL DEFAULT 0"))

    c_cols = _cols("clients")
    if "file_id" not in c_cols:
        db.execute(text("ALTER TABLE clients ADD COLUMN file_id VARCHAR(15)"))
        date_prefix = datetime.now(timezone.utc).strftime("%Y%m%d")
        c_rows = db.execute(text("SELECT id FROM clients WHERE file_id IS NULL")).fetchall()
        for (cid,) in c_rows:
            fid = f"{date_prefix}{secrets.randbelow(10_000_000):07d}"
            db.execute(text("UPDATE clients SET file_id = :fid WHERE id = :cid"), {"fid": fid, "cid": cid})
        db.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_clients_file_id ON clients (file_id)"))
    if "created_by_admin_id" not in c_cols:
        db.execute(text("ALTER TABLE clients ADD COLUMN created_by_admin_id VARCHAR(36)"))

    s_cols = _cols("support_tickets")
    if s_cols and "closed_by_admin" not in s_cols:
        db.execute(text("ALTER TABLE support_tickets ADD COLUMN closed_by_admin BOOLEAN NOT NULL DEFAULT 0"))

    a_cols = _cols("assessment_audits")
    if a_cols:
        if "actor_user_id" not in a_cols:
            db.execute(text("ALTER TABLE assessment_audits ADD COLUMN actor_user_id VARCHAR(36)"))
        if "actor_email" not in a_cols:
            db.execute(text("ALTER TABLE assessment_audits ADD COLUMN actor_email VARCHAR(255)"))
        if "actor_name" not in a_cols:
            db.execute(text("ALTER TABLE assessment_audits ADD COLUMN actor_name VARCHAR(255)"))

    p_cols = _cols("policy_versions")
    if p_cols:
        if "clauses_json" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN clauses_json JSON"))
        if "status" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'"))
            db.execute(text("UPDATE policy_versions SET status = 'SUPERSEDED' WHERE is_active = 0"))
        if "vector_status" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN vector_status VARCHAR(32) NOT NULL DEFAULT 'INDEXED'"))
        if "previous_version_tag" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN previous_version_tag VARCHAR(32)"))
        if "idempotency_key" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN idempotency_key VARCHAR(128)"))
            db.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_policy_versions_idempotency_key "
                    "ON policy_versions (idempotency_key)"
                )
            )
        if "error_detail" not in p_cols:
            db.execute(text("ALTER TABLE policy_versions ADD COLUMN error_detail TEXT"))

    db.commit()


def run_startup_seeder(db: Session, vector_store: DualNamespaceVectorStore | None = None) -> dict[str, int]:
    """Ensure initial policy version, demo users/clients (when enabled), and ChromaDB vectors are seeded idempotently."""
    settings = get_settings()
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_schema(db)
    stats = {"users_created": 0, "clauses_ingested": 0, "clients_created": 0, "client_docs_embedded": 0}

    # 0. Ensure baseline active PolicyVersion row exists in SQLite (with authoritative clauses snapshot)
    seeded_clauses: list[dict] | None = None
    if settings.manual_path.exists():
        try:
            seeded_clauses = parse_manual_markdown(
                settings.manual_path.read_text(encoding="utf-8"),
                source_document=settings.manual_path.name,
            )
        except Exception as exc:
            logger.warning("Failed to parse baseline manual for PolicyVersion snapshot: %s", exc)

    if db.query(PolicyVersion).count() == 0:
        default_params = PolicyParameters()
        db.add(
            PolicyVersion(
                version_tag="v1.0.0",
                effective_date="2025-04-01",
                parameters_json=default_params.model_dump(mode="json"),
                clauses_json=seeded_clauses,
                status="ACTIVE",
                vector_status="PENDING",
                change_note="Initial authoritative policy parameters from indian_commercial_pc_manual.md",
                updated_by="system@omni-risk.in",
                is_active=True,
            )
        )
        db.commit()

    # 1. Seed default ADMIN and UNDERWRITER accounts only when ENABLE_DEMO_SEED is active
    underwriter_user = None
    if getattr(settings, "ENABLE_DEMO_SEED", True):
        if db.query(User).count() == 0:
            admin_user = User(
                email=settings.ADMIN_EMAIL,
                full_name="Arjun Deshmukh — Chief Underwriting Admin",
                hashed_password=hash_password(settings.ADMIN_PASSWORD),
                role="ADMIN",
                designation="Admin",
            )
            underwriter_user = User(
                email=settings.UNDERWRITER_EMAIL,
                full_name="Priya Nair — Senior Commercial Underwriter",
                hashed_password=hash_password(settings.UNDERWRITER_PASSWORD),
                role="UNDERWRITER",
                designation="Junior Underwriter",
            )
            db.add_all([admin_user, underwriter_user])
            db.commit()
            stats["users_created"] = 2
            logger.info("Seeded default ADMIN (%s) and UNDERWRITER (%s).", settings.ADMIN_EMAIL, settings.UNDERWRITER_EMAIL)
        else:
            underwriter_user = db.query(User).filter(User.email == settings.UNDERWRITER_EMAIL).first()
            if underwriter_user is None:
                underwriter_user = db.query(User).filter(User.role == "UNDERWRITER").first()

        # 2. Ensure ALL expected synthetic PDFs exist on disk and seed 5 Indian MSME clients if empty
        if db.query(Client).count() == 0 and underwriter_user is not None:
            scenarios = get_demo_scenarios()
            synth_dir = settings.synthetic_clients_dir
            all_pdfs_present = all(
                (synth_dir / scenario["slug"] / STEP_PDF_FILENAMES[step_num]).exists()
                for scenario in scenarios
                for step_num in (1, 2, 3, 4)
                if step_num not in set(scenario.get("skip_steps") or [])
            )
            if not all_pdfs_present:
                generate_all_synthetic_pdfs(synth_dir)

            for scenario in scenarios:
                slug = scenario["slug"]
                client = Client(
                    underwriter_id=underwriter_user.id,
                    display_name=scenario["display_name"],
                    slug=slug,
                )
                db.add(client)
                db.flush()

                skip_set = set(scenario.get("skip_steps") or [])
                for step_num in (1, 2, 3, 4):
                    if step_num in skip_set:
                        step_row = ClientStepData(
                            client_id=client.id,
                            step_number=step_num,
                            status="SKIPPED",
                            source_document="Skipped / Manual Entry",
                            raw_text=None,
                            extracted_json=build_skipped_step_payload(step_num),
                            extraction_metadata=ExtractionMetadata(
                                provenance="SKIPPED",
                                confidence=0.0,
                                needs_review=True,
                            ).model_dump(mode="json"),
                            vector_sync_status="SYNCED",
                        )
                    else:
                        pdf_name = STEP_PDF_FILENAMES[step_num]
                        pdf_path = synth_dir / slug / pdf_name
                        pdf_bytes = pdf_path.read_bytes()
                        raw_text, file_meta = extract_pdf_with_metadata(pdf_bytes)
                        parsed, meta_dict = parse_step_pdf_with_metadata(
                            step_num,
                            raw_text,
                            pdf_name,
                            file_meta=file_meta,
                        )
                        step_row = ClientStepData(
                            client_id=client.id,
                            step_number=step_num,
                            status="UPLOADED",
                            source_document=pdf_name,
                            raw_text=raw_text,
                            extracted_json=parsed,
                            extraction_metadata=meta_dict,
                            vector_sync_status="PENDING_SYNC",
                        )
                        db.add(
                            DocumentArtifact(
                                client_id=client.id,
                                step_number=step_num,
                                filename=pdf_name,
                                sha256=str(file_meta["sha256"]),
                                file_size_bytes=int(file_meta["file_size_bytes"]),
                                page_count=int(file_meta["page_count"]),
                                ocr_required=False,
                                version_number=1,
                                uploaded_by="seeder@omni-risk.in",
                            )
                        )
                    db.add(step_row)

                stats["clients_created"] += 1

            db.commit()
            logger.info("Seeded %d Indian MSME client workspaces into SQLite.", stats["clients_created"])

    # 3. Seed ChromaDB namespaces when GEMINI_API_KEY is available
    vs = vector_store or get_vector_store()
    if not settings.has_gemini_api_key:
        logger.warning(
            "GEMINI_API_KEY is not configured; skipping ChromaDB embeddings during startup seed. "
            "SQLite tables and workspaces are ready."
        )
        return stats

    if vs.global_count() == 0 and settings.manual_path.exists():
        try:
            md_text = settings.manual_path.read_text(encoding="utf-8")
            clauses = parse_manual_markdown(md_text, source_document=settings.manual_path.name)
            active_pv = (
                db.query(PolicyVersion)
                .filter(PolicyVersion.is_active.is_(True), PolicyVersion.status == "ACTIVE")
                .first()
            )
            pv_tag = active_pv.version_tag if active_pv else "v1.0.0"
            stats["clauses_ingested"] = vs.ingest_clauses(clauses, reset=False, policy_version=pv_tag)
            if active_pv is not None:
                if not active_pv.clauses_json:
                    active_pv.clauses_json = clauses
                active_pv.vector_status = "INDEXED"
                db.commit()
            logger.info("Ingested %d clauses into ChromaDB 'global_indian_pc_rules' (policy=%s).", stats["clauses_ingested"], pv_tag)
        except Exception as exc:
            logger.error(
                "Startup ChromaDB manual ingestion failed (%s). "
                "Assessments will auto-retry or fall back to BM25 lexical retrieval.",
                exc,
            )

    # Embed any uploaded client steps missing from ChromaDB `client_documents`
    clients = db.query(Client).all()
    for client in clients:
        steps = (
            db.query(ClientStepData)
            .filter(
                ClientStepData.client_id == client.id,
                ClientStepData.status == "UPLOADED",
            )
            .all()
        )
        needs_embed = vs.client_doc_count(client.id) == 0 or any(
            s.vector_sync_status in {"PENDING_SYNC", "FAILED"} for s in steps
        )
        if not needs_embed:
            continue
        for step in steps:
            if step.raw_text and step.source_document:
                try:
                    vs.upsert_client_document(
                        client_id=client.id,
                        underwriter_id=client.underwriter_id,
                        step_number=step.step_number,
                        source_document=step.source_document,
                        raw_text=step.raw_text,
                    )
                    step.vector_sync_status = "SYNCED"
                    stats["client_docs_embedded"] += 1
                except Exception as exc:
                    step.vector_sync_status = "FAILED"
                    logger.error(
                        "Failed to embed client %s step %s during startup seed: %s",
                        client.id,
                        step.step_number,
                        exc,
                    )
        db.commit()

    return stats
