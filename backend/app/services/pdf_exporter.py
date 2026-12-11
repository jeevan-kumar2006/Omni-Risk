"""ReportLab A4 PDF exporter for Omni-Risk Underwriting Reference Reports."""

from __future__ import annotations

from datetime import datetime, timezone
from io import BytesIO
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


DISCLAIMER_TEXT = (
    "Disclaimer: This is a computer-generated reference underwriting report produced by "
    "Omni-Risk and does not require a physical signature."
)


def _priority_label(risk_tier: str) -> str:
    if risk_tier == "Decline":
        return "P1 · Knockout (Hold / Decline)"
    if risk_tier in ("High", "Moderate"):
        return "P2 · Conditional (Bindable w/ Conditions)"
    return "P3 · Advisory (Clean Approval Priority)"


def _format_inr(amount: Any) -> str:
    try:
        val = int(round(float(amount)))
        return f"INR {val:,}"
    except (TypeError, ValueError):
        return "INR 0"


def generate_underwriting_report_pdf(
    client_name: str,
    client_id: str,
    step1: dict[str, Any] | None,
    brief: dict[str, Any],
    conditions: list[dict[str, Any]],
) -> bytes:
    """Render a clean A4 underwriting report PDF with mandatory disclaimer box."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=18 * mm,
        title=f"Omni-Risk Underwriting Report - {client_name}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "OmniTitle",
        parent=styles["Heading1"],
        fontSize=15,
        leading=19,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "OmniSubtitle",
        parent=styles["Normal"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    section_style = ParagraphStyle(
        "OmniSection",
        parent=styles["Heading2"],
        fontSize=11,
        leading=14,
        textColor=colors.HexColor("#991B1B"),
        spaceBefore=10,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "OmniBody",
        parent=styles["Normal"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#1E293B"),
    )
    cell_style = ParagraphStyle(
        "OmniCell",
        parent=styles["Normal"],
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#1E293B"),
    )
    disclaimer_style = ParagraphStyle(
        "OmniDisclaimer",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#334155"),
    )

    story: list[Any] = []
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    risk_tier = str(brief.get("overall_risk_tier", "Moderate"))
    irdai_product = str(brief.get("recommended_irdai_product", "BSUS"))
    deductible = _format_inr(brief.get("applicable_deductible_inr", 0))
    policy_version = str(brief.get("policy_version") or "v1.0.0")
    gstin = str((step1 or {}).get("gstin") or "Unverified / Not Provided")
    occupancy = str((step1 or {}).get("occupancy_type") or "Commercial Property")

    story.append(Paragraph("Omni-Risk — Indian Commercial P&amp;C Underwriting Report", title_style))
    story.append(
        Paragraph(
            f"Client ID: {escape(client_id)} &nbsp;|&nbsp; Generated: {escape(generated_at)} &nbsp;|&nbsp; Regulatory Basis: IRDAI · NBC 2016 · BIS IS 1893 · CEA",
            subtitle_style,
        )
    )

    # Profile & Verdict Summary Table
    summary_rows = [
        [Paragraph("<b>Applicant Entity</b>", cell_style), Paragraph(escape(client_name), cell_style),
         Paragraph("<b>GSTIN</b>", cell_style), Paragraph(escape(gstin), cell_style)],
        [Paragraph("<b>Occupancy</b>", cell_style), Paragraph(escape(occupancy), cell_style),
         Paragraph("<b>IRDAI Product</b>", cell_style), Paragraph(escape(irdai_product), cell_style)],
        [Paragraph("<b>Risk Tier</b>", cell_style), Paragraph(escape(f"{risk_tier} Risk"), cell_style),
         Paragraph("<b>Priority Tier</b>", cell_style), Paragraph(escape(_priority_label(risk_tier)), cell_style)],
        [Paragraph("<b>Min. Deductible</b>", cell_style), Paragraph(escape(deductible), cell_style),
         Paragraph("<b>Policy Version</b>", cell_style), Paragraph(escape(policy_version), cell_style)],
    ]
    summary_table = Table(summary_rows, colWidths=[30 * mm, 60 * mm, 30 * mm, 58 * mm])
    summary_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(summary_table)

    # Executive Summary
    story.append(Paragraph("Executive Summary", section_style))
    summary_text = str(brief.get("executive_summary") or "No executive summary recorded.")
    story.append(Paragraph(escape(summary_text), body_style))

    # Guideline Breaches
    breaches = brief.get("guideline_breaches") or []
    story.append(Paragraph(f"Guideline Breaches ({len(breaches)})", section_style))
    if not breaches:
        story.append(Paragraph("No deterministic guideline breaches detected.", body_style))
    else:
        b_rows = [
            [
                Paragraph("<b>Clause</b>", cell_style),
                Paragraph("<b>Severity</b>", cell_style),
                Paragraph("<b>Policy Limit</b>", cell_style),
                Paragraph("<b>Applicant Value</b>", cell_style),
            ]
        ]
        for b in breaches:
            b_rows.append(
                [
                    Paragraph(escape(str(b.get("clause_id", ""))), cell_style),
                    Paragraph(escape(str(b.get("severity", ""))), cell_style),
                    Paragraph(escape(str(b.get("policy_limit", ""))), cell_style),
                    Paragraph(escape(str(b.get("client_actual_value", ""))), cell_style),
                ]
            )
        b_table = Table(b_rows, colWidths=[22 * mm, 24 * mm, 66 * mm, 66 * mm])
        b_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(b_table)

    # Conditional Binding Requirements
    story.append(Paragraph(f"Binding Conditions ({len(conditions) or len(brief.get('conditional_binding_requirements') or [])})", section_style))
    if conditions:
        for cond in conditions:
            c_line = f"[{cond.get('status', 'OPEN')}] {cond.get('clause_id') or ''} {cond.get('condition_text', '')}"
            story.append(Paragraph(f"• {escape(c_line.strip())}", body_style))
    elif brief.get("conditional_binding_requirements"):
        for req in brief.get("conditional_binding_requirements") or []:
            story.append(Paragraph(f"• {escape(str(req))}", body_style))
    else:
        story.append(Paragraph("No conditional binding warranties required.", body_style))

    # Mandatory Endorsements
    endorsements = brief.get("mandatory_endorsements") or []
    story.append(Paragraph(f"Mandatory Endorsements ({len(endorsements)})", section_style))
    if not endorsements:
        story.append(Paragraph("Standard IRDAI wording applies.", body_style))
    else:
        for end in endorsements:
            story.append(Paragraph(f"• {escape(str(end))}", body_style))

    # Retrieved Policy Clauses
    clauses = brief.get("retrieved_evidence") or []
    story.append(Paragraph(f"Policy Clauses Cited ({len(clauses)})", section_style))
    if not clauses:
        story.append(Paragraph("None.", body_style))
    else:
        for cl in clauses[:8]:
            cid = str(cl.get("clause_id", ""))
            src = str(cl.get("source_document", ""))
            excerpt = str(cl.get("excerpt", ""))[:220].replace("\n", " ")
            story.append(Paragraph(f"<b>{escape(cid)}</b> ({escape(src)}): {escape(excerpt)}...", cell_style))
            story.append(Spacer(1, 2 * mm))

    # Boxed Disclaimer Footer
    story.append(Spacer(1, 6 * mm))
    disclaimer_box = Table([[Paragraph(f"<b>{escape(DISCLAIMER_TEXT)}</b>", disclaimer_style)]], colWidths=[178 * mm])
    disclaimer_box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
                ("BOX", (0, 0), (-1, -1), 0.9, colors.HexColor("#64748B")),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(disclaimer_box)

    doc.build(story)
    return buf.getvalue()
