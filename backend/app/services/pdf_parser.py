"""Dual PDF extraction (pypdf + pdfplumber) and hybrid deterministic/LLM step parsers."""

from __future__ import annotations

import io
import re
from datetime import date, datetime
from typing import Any

import pdfplumber
from pypdf import PdfReader

from app.config import get_settings
from app.schemas.steps import (
    Step1BusinessValuation,
    Step2BuildingHazard,
    Step3FireSafety,
    Step4ClaimsLedger,
)

STEP_SCHEMA_MAP = {
    1: Step1BusinessValuation,
    2: Step2BuildingHazard,
    3: Step3FireSafety,
    4: Step4ClaimsLedger,
}


def extract_pdf_text(file_bytes: bytes) -> str:
    """Extract linear text via pypdf and tabular rows via pdfplumber."""
    chunks: list[str] = []

    reader = PdfReader(io.BytesIO(file_bytes))
    for page_idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        if txt:
            chunks.append(f"[Page {page_idx}]\n{txt}")

    try:
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            table_lines: list[str] = []
            for page_idx, page in enumerate(pdf.pages, start=1):
                tables = page.extract_tables() or []
                for t_idx, table in enumerate(tables, start=1):
                    for row in table:
                        cells = [re.sub(r"\s+", " ", (c or "").strip()) for c in row]
                        if any(cells):
                            table_lines.append(f"P{page_idx}T{t_idx}: " + " | ".join(cells))
            if table_lines:
                chunks.append("[Extracted Tables]\n" + "\n".join(table_lines))
    except Exception:
        # pdfplumber fallback should never abort text already extracted by pypdf
        pass

    combined = "\n\n".join(chunks).strip()
    if not combined:
        raise ValueError("Uploaded PDF contains no extractable text (scanned image-only PDFs are unsupported).")
    return combined


def _find_table_or_line_value(raw_text: str, labels: list[str]) -> str | None:
    """Look up value after `Label | Value` (table) or `Label: Value` (line)."""
    for label in labels:
        escaped = re.escape(label)
        # Table pipe format: e.g. "P1T1: Legal Entity Name | Ramesh Apparels..."
        pipe_match = re.search(
            rf"(?:^|\|)\s*{escaped}\s*\|\s*([^\n|]+)",
            raw_text,
            flags=re.IGNORECASE | re.MULTILINE,
        )
        if pipe_match:
            return pipe_match.group(1).strip()

        # Colon or dash key-value line
        colon_match = re.search(
            rf"^{escaped}\s*[:\-]\s*(.+)$",
            raw_text,
            flags=re.IGNORECASE | re.MULTILINE,
        )
        if colon_match:
            return colon_match.group(1).strip()

        # pypdf often joins 2 table columns with a single space on the same line
        space_match = re.search(
            rf"^{escaped}\s+(.+)$",
            raw_text,
            flags=re.IGNORECASE | re.MULTILINE,
        )
        if space_match:
            return space_match.group(1).strip()
    return None


def _parse_inr_amount(text_val: str | None) -> float | None:
    if not text_val:
        return None
    # Prefer explicit "INR 12,00,00,000" or "Rs. 12,00,00,000" when present before parenthetical summary
    exact_match = re.search(r"(?:INR|Rs\.?|₹)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\b(?!\s*(?:Crore|Cr|Lakhs?|L)\b)", text_val, re.IGNORECASE)
    if exact_match:
        num = float(exact_match.group(1).replace(",", ""))
        return num

    cr_match = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*(?:Crores?|Cr)\b", text_val, re.IGNORECASE)
    if cr_match:
        return float(cr_match.group(1)) * 10_000_000.0

    lakh_match = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*(?:Lakhs?|L)\b", text_val, re.IGNORECASE)
    if lakh_match:
        return float(lakh_match.group(1)) * 100_000.0

    plain_match = re.search(r"([0-9][0-9,]*(?:\.[0-9]+)?)", text_val)
    if plain_match:
        return float(plain_match.group(1).replace(",", ""))
    return None


def _parse_date_value(text_val: str | None) -> date | None:
    if not text_val:
        return None
    cleaned = text_val.strip()
    iso_match = re.search(r"(\d{4}-\d{2}-\d{2})", cleaned)
    if iso_match:
        return date.fromisoformat(iso_match.group(1))
    dmy_match = re.search(r"(\d{2})[/\-](\d{2})[/\-](\d{4})", cleaned)
    if dmy_match:
        d, m, y = dmy_match.groups()
        return datetime.strptime(f"{y}-{m}-{d}", "%Y-%m-%d").date()
    return None


def _deterministic_step1(raw_text: str, filename: str) -> Step1BusinessValuation | None:
    gstin_match = re.search(r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b", raw_text.upper())
    legal_name = _find_table_or_line_value(raw_text, ["Legal Entity Name", "Insured Name", "Business Name", "Applicant Name"])
    pincode_val = _find_table_or_line_value(raw_text, ["PIN Code", "Pincode", "Postal Code"])
    if pincode_val:
        pin_match = re.search(r"\b([1-9][0-9]{5})\b", pincode_val)
        pincode = pin_match.group(1) if pin_match else None
    else:
        pin_match = re.search(r"\b([1-9][0-9]{5})\b", raw_text)
        pincode = pin_match.group(1) if pin_match else None

    occupancy = _find_table_or_line_value(raw_text, ["Occupancy Type", "Business Occupancy", "Occupancy"])
    rv_str = _find_table_or_line_value(raw_text, ["CE Reinstatement Value (INR)", "Reinstatement Value (INR)", "Reinstatement Value"])
    si_str = _find_table_or_line_value(raw_text, ["Declared Sum Insured (INR)", "Sum Insured (INR)", "Sum Insured"])

    rv = _parse_inr_amount(rv_str)
    si = _parse_inr_amount(si_str)
    if not (gstin_match and legal_name and pincode and occupancy and rv and si):
        return None

    return Step1BusinessValuation(
        gstin=gstin_match.group(1),
        legal_entity_name=legal_name,
        pincode=pincode,
        occupancy_type=occupancy,
        reinstatement_value_inr=rv,
        sum_insured_inr=si,
        valuation_status="VERIFIED",
        source_document=filename,
    )


def _deterministic_step2(raw_text: str, filename: str) -> Step2BuildingHazard | None:
    age_str = _find_table_or_line_value(raw_text, ["Building Age (Years)", "Building Age", "Roof Age"])
    roof_str = _find_table_or_line_value(raw_text, ["Roof Construction", "Roof Type"])
    area_str = _find_table_or_line_value(raw_text, ["Floor Area (sq. ft.)", "Floor Area", "Built-up Area"])
    seismic_str = _find_table_or_line_value(raw_text, ["BIS Seismic Zone", "Seismic Zone"])
    stfi_str = _find_table_or_line_value(raw_text, ["STFI Flood Proximity", "Flood Proximity", "STFI Zone"])

    age_match = re.search(r"(\d{1,3})", age_str or "")
    age = int(age_match.group(1)) if age_match else None

    roof: str | None = None
    if roof_str:
        low = roof_str.lower()
        if "rcc" in low or "concrete" in low:
            roof = "RCC"
        elif "asbestos" in low:
            roof = "Asbestos"
        elif "metal" in low or "sheet" in low or "gi" in low:
            roof = "Metal Sheet"

    area_match = re.search(r"([0-9][0-9,]*(?:\.[0-9]+)?)", area_str or "")
    area = float(area_match.group(1).replace(",", "")) if area_match else None

    seismic: str | None = None
    if seismic_str:
        z_match = re.search(r"Zone\s+(II|III|IV|V)\b", seismic_str, re.IGNORECASE)
        if z_match:
            seismic = f"Zone {z_match.group(1).upper()}"

    if age is None or roof is None or area is None or seismic is None or not stfi_str:
        return None

    return Step2BuildingHazard(
        building_age_years=age,
        roof_construction=roof,  # type: ignore[arg-type]
        floor_area_sqft=area,
        bis_seismic_zone=seismic,  # type: ignore[arg-type]
        stfi_flood_proximity=stfi_str,
        structural_docs="VERIFIED",
        source_document=filename,
    )


def _deterministic_step3(raw_text: str, filename: str) -> Step3FireSafety | None:
    noc_num = _find_table_or_line_value(raw_text, ["Fire NOC Number", "NOC Number"])
    expiry_str = _find_table_or_line_value(raw_text, ["Fire NOC Expiry Date", "Expiry Date", "Valid Until"])
    nbc_str = _find_table_or_line_value(raw_text, ["NBC Part 4 Group", "NBC Group", "Occupancy Group"])
    sprinkler_str = _find_table_or_line_value(raw_text, ["Automatic Sprinkler System", "Sprinkler System", "Sprinklers"])
    hydrant_str = _find_table_or_line_value(raw_text, ["Hydrant Status", "Hydrant Ring Status", "Hydrant"])
    cea_str = _find_table_or_line_value(raw_text, ["CEA Electrical Audit Valid", "CEA Electrical Audit Status", "CEA Audit"])

    expiry = _parse_date_value(expiry_str)
    if not (noc_num and expiry and nbc_str and sprinkler_str and hydrant_str):
        return None

    sprinkler_low = sprinkler_str.lower()
    sprinkler_installed = not ("not installed" in sprinkler_low or sprinkler_low in {"no", "false", "absent"})

    cea_valid: bool | None = None
    if cea_str:
        cea_low = cea_str.lower()
        cea_valid = not ("no" in cea_low or "expired" in cea_low or "pending" in cea_low or "false" in cea_low)

    return Step3FireSafety(
        fire_noc_number=noc_num,
        fire_noc_expiry_date=expiry,
        nbc_group=nbc_str,
        sprinkler_installed=sprinkler_installed,
        hydrant_status=hydrant_str,
        cea_electrical_audit_valid=cea_valid,
        fire_noc_status="EXPIRED" if expiry < date.today() else "VALID",
        source_document=filename,
    )


def _deterministic_step4(raw_text: str, filename: str) -> Step4ClaimsLedger | None:
    count_str = _find_table_or_line_value(raw_text, ["Prior Claims Count (3 Years)", "Prior Claims Count", "Total Prior Claims"])
    loss_str = _find_table_or_line_value(raw_text, ["Total Cumulative Loss (INR)", "Total Loss (INR)", "Total Cumulative Loss"])
    perils_str = _find_table_or_line_value(raw_text, ["Peril Categories", "Peril Category"])

    if count_str is None or loss_str is None:
        return None

    c_match = re.search(r"(\d+)", count_str)
    count = int(c_match.group(1)) if c_match else None
    loss = _parse_inr_amount(loss_str)
    if count is None or loss is None:
        return None

    perils: list[str] = []
    if perils_str and perils_str.strip().lower() not in {"none", "nil", "n/a", "-"}:
        perils = [p.strip() for p in re.split(r"[,;]", perils_str) if p.strip()]

    return Step4ClaimsLedger(
        prior_claims_count_3yr=count,
        total_loss_inr=loss,
        peril_categories=perils,
        claims_history="VERIFIED",
        source_document=filename,
    )


def _llm_fallback_extract(step_number: int, raw_text: str, filename: str):
    settings = get_settings()
    if not (settings.has_gemini_api_key or settings.has_groq_api_key):
        raise ValueError(
            f"Could not deterministically parse all required fields for Step {step_number} from '{filename}', "
            "and neither GEMINI_API_KEY nor GROQ_API_KEY is configured for LLM extraction fallback."
        )

    from app.services.llm_client import invoke_structured_with_fallback

    schema_cls = STEP_SCHEMA_MAP[step_number]
    prompt = (
        f"Extract the Indian Commercial P&C underwriting attributes for Onboarding Step {step_number} "
        f"strictly from the document text below (source_document='{filename}').\n"
        "Convert Lakhs to 100,000 INR and Crores to 10,000,000 INR when filling numeric INR fields.\n"
        "Return exact values grounded in the text without inventing unsupported numbers.\n\n"
        f"DOCUMENT TEXT:\n{raw_text[:12000]}"
    )
    parsed = invoke_structured_with_fallback(schema_cls, prompt)
    parsed.source_document = filename
    if step_number == 1:
        parsed.valuation_status = "VERIFIED"
    elif step_number == 2:
        parsed.structural_docs = "VERIFIED"
    elif step_number == 3:
        if parsed.fire_noc_expiry_date and parsed.fire_noc_expiry_date < date.today():
            parsed.fire_noc_status = "EXPIRED"
        elif parsed.fire_noc_number:
            parsed.fire_noc_status = "VALID"
    elif step_number == 4:
        parsed.claims_history = "VERIFIED"
    return parsed


def parse_step_pdf(step_number: int, raw_text: str, filename: str) -> dict[str, Any]:
    """Hybrid deterministic-first + gemini-3.8-flash fallback step extractor."""
    det_map = {
        1: _deterministic_step1,
        2: _deterministic_step2,
        3: _deterministic_step3,
        4: _deterministic_step4,
    }
    if step_number not in det_map:
        raise ValueError(f"Unsupported step_number: {step_number}. Must be 1..4.")

    parsed = det_map[step_number](raw_text, filename)
    if parsed is None:
        parsed = _llm_fallback_extract(step_number, raw_text, filename)
    return parsed.model_dump(mode="json")


def build_skipped_step_payload(step_number: int, manual_data: dict[str, Any] | None = None) -> dict[str, Any]:
    """Build deterministic Pydantic-validated JSON for explicitly skipped steps."""
    data = dict(manual_data or {})
    if step_number == 1:
        if not data:
            raise ValueError("Skipping Step 1 CE Valuation requires manual fallback business & sum insured fields.")
        data["valuation_status"] = "UNVERIFIED"
        data["source_document"] = "Skipped / Manual Entry"
        return Step1BusinessValuation.model_validate(data).model_dump(mode="json")

    if step_number == 2:
        data["structural_docs"] = "SKIPPED"
        data["source_document"] = "Skipped / Manual Entry"
        return Step2BuildingHazard.model_validate(data).model_dump(mode="json")

    if step_number == 3:
        data["fire_noc_status"] = "MISSING"
        data["source_document"] = "Skipped / Manual Entry"
        return Step3FireSafety.model_validate(data).model_dump(mode="json")

    if step_number == 4:
        data["claims_history"] = "UNVERIFIED"
        data["source_document"] = "Skipped / Manual Entry"
        return Step4ClaimsLedger.model_validate(data).model_dump(mode="json")

    raise ValueError(f"Unsupported step_number: {step_number}. Must be 1..4.")


def validate_step_patch(step_number: int, payload: dict[str, Any]) -> dict[str, Any]:
    """Validate Live JSON Inspector edits against the canonical Pydantic v2 step schema."""
    if step_number not in STEP_SCHEMA_MAP:
        raise ValueError(f"Unsupported step_number: {step_number}. Must be 1..4.")
    model = STEP_SCHEMA_MAP[step_number].model_validate(payload)
    return model.model_dump(mode="json")
