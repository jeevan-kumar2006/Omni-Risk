"""Idempotent Render-resilient startup seeder for SQLite & ChromaDB."""

from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.config import get_settings
from app.database import Base, engine
from app.models import Client, ClientStepData, User
from app.services.pdf_parser import build_skipped_step_payload, extract_pdf_text, parse_step_pdf
from app.services.vector_store import DualNamespaceVectorStore, get_vector_store, parse_manual_markdown
from scripts.generate_synthetic_pdfs import generate_all_synthetic_pdfs, get_demo_scenarios

logger = logging.getLogger(__name__)

STEP_PDF_FILENAMES = {
    1: "01_gst_ce_valuation.pdf",
    2: "02_structural_oc_hazard.pdf",
    3: "03_state_fire_noc_audit.pdf",
    4: "04_prior_claims_loss_run.pdf",
}


def run_startup_seeder(db: Session, vector_store: DualNamespaceVectorStore | None = None) -> dict[str, int]:
    """Ensure SQLite demo users/clients and ChromaDB rules/client vectors are seeded idempotently."""
    settings = get_settings()
    Base.metadata.create_all(bind=engine)
    stats = {"users_created": 0, "clauses_ingested": 0, "clients_created": 0, "client_docs_embedded": 0}

    # 1. Seed default ADMIN and UNDERWRITER accounts if users table is empty
    if db.query(User).count() == 0:
        admin_user = User(
            email=settings.ADMIN_EMAIL,
            full_name="Arjun Deshmukh — Chief Underwriting Admin",
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            role="ADMIN",
        )
        underwriter_user = User(
            email=settings.UNDERWRITER_EMAIL,
            full_name="Priya Nair — Senior Commercial Underwriter",
            hashed_password=hash_password(settings.UNDERWRITER_PASSWORD),
            role="UNDERWRITER",
        )
        db.add_all([admin_user, underwriter_user])
        db.commit()
        stats["users_created"] = 2
        logger.info("Seeded default ADMIN (%s) and UNDERWRITER (%s).", settings.ADMIN_EMAIL, settings.UNDERWRITER_EMAIL)
    else:
        underwriter_user = db.query(User).filter(User.email == settings.UNDERWRITER_EMAIL).first()
        if underwriter_user is None:
            underwriter_user = db.query(User).filter(User.role == "UNDERWRITER").first()

    # 2. Ensure synthetic PDF packets exist on disk and seed 5 Indian MSME clients if empty
    if db.query(Client).count() == 0 and underwriter_user is not None:
        scenarios = get_demo_scenarios()
        synth_dir = settings.synthetic_clients_dir
        expected_first_pdf = synth_dir / scenarios[0]["slug"] / STEP_PDF_FILENAMES[1]
        if not expected_first_pdf.exists():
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
                    )
                else:
                    pdf_name = STEP_PDF_FILENAMES[step_num]
                    pdf_path = synth_dir / slug / pdf_name
                    raw_text = extract_pdf_text(pdf_path.read_bytes())
                    parsed = parse_step_pdf(step_num, raw_text, pdf_name)
                    step_row = ClientStepData(
                        client_id=client.id,
                        step_number=step_num,
                        status="UPLOADED",
                        source_document=pdf_name,
                        raw_text=raw_text,
                        extracted_json=parsed,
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
            "SQLite users and 5 demo client workspaces are ready."
        )
        return stats

    if vs.global_count() == 0 and settings.manual_path.exists():
        md_text = settings.manual_path.read_text(encoding="utf-8")
        clauses = parse_manual_markdown(md_text, source_document=settings.manual_path.name)
        stats["clauses_ingested"] = vs.ingest_clauses(clauses, reset=False)
        logger.info("Ingested %d clauses into ChromaDB 'global_indian_pc_rules'.", stats["clauses_ingested"])

    # Embed any uploaded client steps missing from ChromaDB `client_documents`
    clients = db.query(Client).all()
    for client in clients:
        if vs.client_doc_count(client.id) == 0:
            steps = (
                db.query(ClientStepData)
                .filter(ClientStepData.client_id == client.id, ClientStepData.status == "UPLOADED")
                .all()
            )
            for step in steps:
                if step.raw_text and step.source_document:
                    vs.upsert_client_document(
                        client_id=client.id,
                        underwriter_id=client.underwriter_id,
                        step_number=step.step_number,
                        source_document=step.source_document,
                        raw_text=step.raw_text,
                    )
                    stats["client_docs_embedded"] += 1

    return stats
