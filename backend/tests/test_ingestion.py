"""Phase 2 tests: JSON profile import, tri-state parsing, PDF hardening, cross-field validation & anti-spoofing."""

from __future__ import annotations

import hashlib
import io
import os
import re
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import get_settings
from app.database import Base
from app.main import app
from app.schemas.steps import Step1BusinessValuation, Step3FireSafety, Step4ClaimsLedger
from app.services.pdf_parser import (
    PDFProcessingError,
    _parse_tristate_bool,
    extract_pdf_with_metadata,
    parse_step_pdf_with_metadata,
    sanitize_filename,
)
from app.services.seeder import run_startup_seeder
from app.services.vector_store import DualNamespaceVectorStore, reset_vector_store_singleton
from scripts.generate_synthetic_pdfs import generate_all_synthetic_pdfs


def _fake_embed(text: str) -> list[float]:
    vec = [0.0] * 32
    for tok in re.findall(r"[a-z0-9]+", text.lower()):
        idx = int(hashlib.md5(tok.encode("utf-8")).hexdigest(), 16) % 32
        vec[idx] += 1.0
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


@pytest.fixture()
def isolated_client(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "phase2_omni.db"
    chroma_dir = tmp_path / "chroma_p2"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")

    get_settings.cache_clear()
    reset_vector_store_singleton()

    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    import app.database as db_mod
    import app.services.seeder as seeder_mod
    import app.services.vector_store as vs_mod

    test_engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})
    TestSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(seeder_mod, "engine", test_engine)
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_texts", lambda _self, texts: [_fake_embed(t) for t in texts])
    monkeypatch.setattr(DualNamespaceVectorStore, "embed_query", lambda _self, query: _fake_embed(query))

    Base.metadata.create_all(bind=test_engine)

    def _override_db():
        s = TestSession()
        try:
            yield s
        finally:
            s.close()

    from app.database import get_db

    app.dependency_overrides[get_db] = _override_db
    vs = DualNamespaceVectorStore(persist_dir=chroma_dir)
    monkeypatch.setattr(vs_mod, "_vector_store_instance", vs)

    db = TestSession()
    try:
        run_startup_seeder(db=db, vector_store=vs)
    finally:
        db.close()

    with TestClient(app) as client:
        yield client

    app.dependency_overrides.clear()
    get_settings.cache_clear()
    reset_vector_store_singleton()


def test_tristate_boolean_parsing_fixes():
    # Previously `"no" in "note: valid"` falsely returned False
    assert _parse_tristate_bool("Note: Valid until 2027") == (True, False)
    assert _parse_tristate_bool("Yes") == (True, False)
    assert _parse_tristate_bool("Installed") == (True, False)
    assert _parse_tristate_bool("Not Installed") == (False, False)
    assert _parse_tristate_bool("No (Expired / Pending)") == (False, False)
    # Ambiguous / pending strings MUST return (None, True), never True or False
    assert _parse_tristate_bool("Under Inspection") == (None, True)
    assert _parse_tristate_bool("TBD") == (None, True)
    assert _parse_tristate_bool("Pending verification") == (None, True)
    assert _parse_tristate_bool(None) == (None, True)


def test_cross_field_validations():
    # Invalid GSTIN state code '99'
    with pytest.raises(Exception):
        Step1BusinessValuation(
            gstin="99AABCR9012K1Z8",
            legal_entity_name="Bad State Entity",
            pincode="560058",
            occupancy_type="Warehouse",
            reinstatement_value_inr=10_000_000,
            sum_insured_inr=10_000_000,
        )

    # Step 3 VALID cannot omit noc number & expiry date
    with pytest.raises(Exception):
        Step3FireSafety(fire_noc_status="VALID", fire_noc_number=None, fire_noc_expiry_date=None)

    # Step 4 cannot have 0 claims and positive loss
    with pytest.raises(Exception):
        Step4ClaimsLedger(prior_claims_count_3yr=0, total_loss_inr=100_000, claims_history="VERIFIED")

    # Step 4 verified >0 claims requires total_loss_inr
    with pytest.raises(Exception):
        Step4ClaimsLedger(prior_claims_count_3yr=2, total_loss_inr=None, claims_history="VERIFIED")


def test_pdf_hardening_magic_bytes_size_encrypted_scanned():
    # Non-PDF magic bytes
    with pytest.raises(PDFProcessingError) as exc_info:
        extract_pdf_with_metadata(b"Not a PDF file payload")
    assert exc_info.value.code == "INVALID_MAGIC_BYTES"

    # Oversized limit
    with pytest.raises(PDFProcessingError) as exc_size:
        extract_pdf_with_metadata(b"%PDF-1.4" + b"0" * 500, max_bytes=100)
    assert exc_size.value.code == "FILE_TOO_LARGE"
    assert exc_size.value.http_status == 413

    # Corrupt PDF
    with pytest.raises(PDFProcessingError) as exc_corrupt:
        extract_pdf_with_metadata(b"%PDF-1.4\ncorrupted-garbage")
    assert exc_corrupt.value.code == "PDF_CORRUPT"

    # Encrypted PDF
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret123")
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(PDFProcessingError) as exc_enc:
        extract_pdf_with_metadata(buf.getvalue())
    assert exc_enc.value.code == "PDF_ENCRYPTED"

    # Scanned / blank image-only PDF -> OCR_REQUIRED
    blank_writer = PdfWriter()
    blank_writer.add_blank_page(width=200, height=200)
    blank_buf = io.BytesIO()
    blank_writer.write(blank_buf)
    with pytest.raises(PDFProcessingError) as exc_ocr:
        extract_pdf_with_metadata(blank_buf.getvalue())
    assert exc_ocr.value.code == "OCR_REQUIRED"
    assert exc_ocr.value.details["ocr_required"] is True

    # Filename traversal sanitization
    assert sanitize_filename("../../etc/passwd.pdf") == "passwd.pdf"
    assert sanitize_filename("..\\..\\evil;file.pdf") == "evil_file.pdf"


def test_llm_fallback_marks_unverified_and_needs_review(monkeypatch):
    import app.services.llm_client as llm_mod

    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-key")
    get_settings.cache_clear()

    def _fake_invoke(schema_cls, _prompt):
        return schema_cls(
            gstin="29AABCR9012K1Z8",
            legal_entity_name="Fallback Textiles Pvt Ltd",
            pincode="560058",
            occupancy_type="Textile Unit",
            reinstatement_value_inr=50_000_000,
            sum_insured_inr=45_000_000,
            valuation_status="VERIFIED",  # Even if LLM attempts VERIFIED, parser must force UNVERIFIED
        )

    monkeypatch.setattr(llm_mod, "invoke_structured_with_fallback", _fake_invoke)
    data, meta = parse_step_pdf_with_metadata(1, "Unstructured noisy text without labels", "scan_fallback.pdf")
    assert data["valuation_status"] == "UNVERIFIED"
    assert meta["provenance"] == "PDF_LLM_FALLBACK"
    assert meta["needs_review"] is True
    assert meta["confidence"] < 1.0
    get_settings.cache_clear()


def test_json_import_duplicate_upload_review_and_patch_anti_spoof(isolated_client, tmp_path: Path):
    settings = get_settings()
    a_res = isolated_client.post(
        "/api/auth/login",
        json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
    )
    admin_headers = {"Authorization": f"Bearer {a_res.json()['access_token']}"}
    u_res = isolated_client.post(
        "/api/auth/login",
        json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
    )
    uw_id = u_res.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {u_res.json()['access_token']}"}

    flat_payload = {
        "business_name": "Kaveri Granites Export Pvt Ltd",
        "gstin": "29AABCK2222N1Z9",
        "pincode": "560045",
        "occupancy_type": "Stone Polishing Unit",
        "reinstatement_value_inr": 80_000_000,
        "sum_insured_inr": 75_000_000,
        "roof_age_years": 14,
        "roof_construction": "Metal Sheet",
        "floor_area_sqft": 12000,
        "bis_seismic_zone": "Zone II",
        "flood_zone": "Low (>5km)",
        "fire_noc_valid": False,
        "sprinkler_installed": False,
        "prior_claims_count_3yr": 0,
        "total_loss_inr": 0,
    }

    # 0. Underwriter cannot bypass Admin-only client creation via import-json (403)
    uw_blocked = isolated_client.post("/api/clients/import-json", headers=headers, json=flat_payload)
    assert uw_blocked.status_code == 403

    # 1. Admin Flat JSON import assigned to Underwriter
    imp = isolated_client.post(
        "/api/clients/import-json",
        headers=admin_headers,
        json={**flat_payload, "underwriter_id": uw_id},
    )
    assert imp.status_code == 201
    c_detail = imp.json()["client"]
    cid = c_detail["id"]
    assert c_detail["steps"]["1"]["extracted_json"]["valuation_status"] == "UNVERIFIED"
    assert c_detail["steps"]["1"]["extraction_metadata"]["provenance"] == "JSON_IMPORT"
    assert c_detail["steps"]["3"]["extracted_json"]["fire_noc_status"] == "EXPIRED"

    # 2. Anti-spoofing: PATCH on non-UPLOADED step cannot set valuation_status=VERIFIED or fire_noc_status=VALID
    spoof = isolated_client.patch(
        f"/api/clients/{cid}/steps/1",
        headers=headers,
        json={"data": {"valuation_status": "VERIFIED"}},
    )
    assert spoof.status_code == 422

    # 3. Review endpoint signs off extraction_metadata
    rev = isolated_client.post(
        f"/api/clients/{cid}/steps/1/review",
        headers=headers,
        json={"approved": True, "notes": "Reviewed JSON against GST portal"},
    )
    assert rev.status_code == 200
    assert rev.json()["extraction_metadata"]["needs_review"] is False
    assert rev.json()["extraction_metadata"]["reviewed_by"] == settings.UNDERWRITER_EMAIL

    # 4. Duplicate PDF upload detection
    generated = generate_all_synthetic_pdfs(output_root=tmp_path / "p2_pdfs")
    pdf_path = next(p for p in generated["bengaluru_it_park"] if p.name == "01_gst_ce_valuation.pdf")
    with pdf_path.open("rb") as fh:
        up1 = isolated_client.post(f"/api/clients/{cid}/steps/1/upload", headers=headers, files={"file": ("01.pdf", fh, "application/pdf")})
    assert up1.status_code == 200
    assert up1.json()["extraction_metadata"]["duplicate_detected"] is False
    with pdf_path.open("rb") as fh:
        up2 = isolated_client.post(f"/api/clients/{cid}/steps/1/upload", headers=headers, files={"file": ("01.pdf", fh, "application/pdf")})
    assert up2.status_code == 200
    assert up2.json()["extraction_metadata"]["duplicate_detected"] is True

    # 5. Fake PDF upload via HTTP returns 422 INVALID_MAGIC_BYTES
    bad_up = isolated_client.post(
        f"/api/clients/{cid}/steps/2/upload",
        headers=headers,
        files={"file": ("evil.pdf", b"not-pdf", "application/pdf")},
    )
    assert bad_up.status_code == 422
    assert bad_up.json()["detail"]["code"] == "INVALID_MAGIC_BYTES"
