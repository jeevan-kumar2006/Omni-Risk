"""Generate realistic 4-document synthetic Indian MSME PDF packets for Omni Risk.

Uses ReportLab to produce clean tabular PDFs that parse reliably via pypdf and pdfplumber.
Note: Standard ReportLab Type1 Helvetica does not include the Unicode Rupee symbol, so monetary
amounts in PDF text use 'INR' / 'Rs.' (e.g., 'Rs. 12,00,00,000 (Rs. 12.00 Crore)').
"""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

PROJECT_ROOT = Path(__file__).resolve().parents[2]
OUTPUT_ROOT = PROJECT_ROOT / "data" / "synthetic_clients"


def format_indian_commas(amount: int) -> str:
    s = str(int(amount))
    if len(s) <= 3:
        return s
    last3 = s[-3:]
    rest = s[:-3]
    groups = []
    while len(rest) > 2:
        groups.append(rest[-2:])
        rest = rest[:-2]
    if rest:
        groups.append(rest)
    return ",".join(reversed(groups)) + "," + last3


def format_inr_pdf(amount: int) -> str:
    if amount >= 10_000_000:
        cr = amount / 10_000_000
        short = f"Rs. {cr:.2f} Crore"
    elif amount >= 100_000:
        lk = amount / 100_000
        short = f"Rs. {lk:.2f} Lakhs"
    else:
        short = f"Rs. {format_indian_commas(amount)}"
    return f"INR {format_indian_commas(amount)} ({short})"


def _build_pdf(filepath: Path, title: str, subtitle: str, authority: str, rows: list[tuple[str, str]], footer_note: str, extra_table: list[list[str]] | None = None) -> None:
    filepath.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(filepath),
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
    )
    styles = getSampleStyleSheet()
    banner_style = ParagraphStyle(
        "Banner",
        parent=styles["Normal"],
        fontSize=8.5,
        textColor=colors.HexColor("#991B1B"),
        fontName="Helvetica-Bold",
        alignment=1,
        spaceAfter=6,
    )
    auth_style = ParagraphStyle(
        "Authority",
        parent=styles["Normal"],
        fontSize=10,
        textColor=colors.HexColor("#1E3A8A"),
        fontName="Helvetica-Bold",
        spaceAfter=2,
    )
    title_style = ParagraphStyle(
        "DocTitle",
        parent=styles["Heading1"],
        fontSize=15,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "Sub",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )
    cell_label = ParagraphStyle(
        "CellLabel",
        parent=styles["Normal"],
        fontSize=9.5,
        fontName="Helvetica-Bold",
        textColor=colors.HexColor("#1E293B"),
    )
    cell_val = ParagraphStyle(
        "CellVal",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#0F172A"),
    )

    story: list[Any] = [
        Paragraph("SYNTHETIC DEMO DOCUMENT - OMNI RISK INDIAN COMMERCIAL P&C", banner_style),
        Paragraph(authority, auth_style),
        Paragraph(title, title_style),
        Paragraph(subtitle, sub_style),
    ]

    table_data = [[Paragraph(k, cell_label), Paragraph(v, cell_val)] for k, v in rows]
    tbl = Table(table_data, colWidths=[62 * mm, 110 * mm])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F1F5F9")),
                ("GRID", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(tbl)

    if extra_table:
        story.append(Spacer(1, 10 * mm))
        story.append(Paragraph("Itemized Claims & Loss Ledger (Last 36 Months)", auth_style))
        formatted_extra = [
            [Paragraph(str(col), cell_label if r_idx == 0 else cell_val) for col in row]
            for r_idx, row in enumerate(extra_table)
        ]
        etbl = Table(formatted_extra, colWidths=[24 * mm, 64 * mm, 48 * mm, 36 * mm])
        etbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
                    ("GRID", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        story.append(etbl)

    story.append(Spacer(1, 10 * mm))
    story.append(Paragraph(footer_note, sub_style))
    doc.build(story)


def get_demo_scenarios(reference_date: date | None = None) -> list[dict[str, Any]]:
    today = reference_date or date.today()
    valid_long = (today + timedelta(days=420)).isoformat()
    valid_med = (today + timedelta(days=260)).isoformat()
    expired_60 = (today - timedelta(days=60)).isoformat()
    expired_180 = (today - timedelta(days=180)).isoformat()

    return [
        {
            "slug": "bengaluru_it_park",
            "display_name": "Deccan TechPark Solutions Pvt Ltd (Bengaluru IT Park)",
            "expected_product": "BSUS",
            "expected_tier": "Low",
            "skip_steps": [],
            "step1": {
                "legal_entity_name": "Deccan TechPark Solutions Pvt Ltd",
                "gstin": "29AABCD1234E1Z5",
                "address": "Plot 42, EPIP Phase II, Whitefield, Bengaluru, Karnataka",
                "pincode": "560066",
                "occupancy_type": "IT Park Office",
                "reinstatement_value_inr": 45_000_000,
                "sum_insured_inr": 42_000_000,
            },
            "step2": {
                "building_age_years": 6,
                "roof_construction": "RCC",
                "floor_area_sqft": 22000,
                "bis_seismic_zone": "Zone II",
                "stfi_flood_proximity": "Low (>5km from waterbody, elevated terrain)",
                "authority": "Bruhat Bengaluru Mahanagara Palike (BBMP) - Occupancy Certificate",
            },
            "step3": {
                "fire_noc_number": "KSFES/BLR-E/2025/08412",
                "fire_noc_issue_date": (today - timedelta(days=300)).isoformat(),
                "fire_noc_expiry_date": valid_long,
                "nbc_group": "Group E",
                "sprinkler_installed": True,
                "hydrant_status": "Operational Pressurized Wet Riser & Hydrant Ring",
                "cea_electrical_audit_valid": True,
                "authority": "Karnataka State Fire & Emergency Services (KSFES)",
            },
            "step4": {
                "prior_claims_count_3yr": 0,
                "total_loss_inr": 0,
                "peril_categories": [],
                "claims_rows": [
                    ["Policy Year", "Peril Category", "Claimed / Settled Loss (INR)", "Status"],
                    ["2023-24", "None Reported (No Claim)", "INR 0", "Clean"],
                    ["2024-25", "None Reported (No Claim)", "INR 0", "Clean"],
                    ["2025-26", "None Reported (No Claim)", "INR 0", "Clean"],
                ],
            },
        },
        {
            "slug": "mysuru_rice_mill",
            "display_name": "Cauvery Agro & Rice Mills LLP (Mysuru Rice Mill)",
            "expected_product": "BLUS",
            "expected_tier": "Moderate",
            "skip_steps": [],
            "step1": {
                "legal_entity_name": "Cauvery Agro & Rice Mills LLP",
                "gstin": "29AAFCC5678H1Z2",
                "address": "Plot 19, Hebbal Industrial Area, Mysuru, Karnataka",
                "pincode": "570016",
                "occupancy_type": "Rice Mill & Agro Processing",
                "reinstatement_value_inr": 160_000_000,
                "sum_insured_inr": 140_000_000,
            },
            "step2": {
                "building_age_years": 18,
                "roof_construction": "Metal Sheet",
                "floor_area_sqft": 18500,
                "bis_seismic_zone": "Zone II",
                "stfi_flood_proximity": "Moderate (Near municipal stormwater channel)",
                "authority": "KIADB Mysuru Division - Industrial Occupancy Certificate",
            },
            "step3": {
                "fire_noc_number": "KSFES/MYS/2025/03119",
                "fire_noc_issue_date": (today - timedelta(days=105)).isoformat(),
                "fire_noc_expiry_date": valid_med,
                "nbc_group": "Group G-2",
                "sprinkler_installed": False,
                "hydrant_status": "Partial Hydrant Points & ABC Fire Extinguishers",
                "cea_electrical_audit_valid": True,
                "authority": "Karnataka State Fire & Emergency Services (KSFES)",
            },
            "step4": {
                "prior_claims_count_3yr": 1,
                "total_loss_inr": 850_000,
                "peril_categories": ["Fire - Electrical Short-Circuit"],
                "claims_rows": [
                    ["Policy Year", "Peril Category", "Claimed / Settled Loss (INR)", "Status"],
                    ["2023-24", "None Reported", "INR 0", "Clean"],
                    ["2024-25", "Fire - Electrical Short-Circuit (Husk Motor)", "INR 8,50,000 (Rs. 8.50 Lakhs)", "Settled"],
                    ["2025-26", "None Reported", "INR 0", "Clean"],
                ],
            },
        },
        {
            "slug": "peenya_garment_unit",
            "display_name": "Ramesh Apparels & Garments Pvt Ltd (Peenya Unit)",
            "expected_product": "BLUS",
            "expected_tier": "High",
            "skip_steps": [],
            "step1": {
                "legal_entity_name": "Ramesh Apparels & Garments Pvt Ltd",
                "gstin": "29AABCR9012K1Z8",
                "address": "Shed No. 78, 2nd Stage, Peenya Industrial Area, Bengaluru, Karnataka",
                "pincode": "560058",
                "occupancy_type": "Garment Manufacturing Unit",
                "reinstatement_value_inr": 150_000_000,
                "sum_insured_inr": 120_000_000,
            },
            "step2": {
                "building_age_years": 28,
                "roof_construction": "Asbestos",
                "floor_area_sqft": 15000,
                "bis_seismic_zone": "Zone II",
                "stfi_flood_proximity": "Moderate (Adjacent to Peenya stormwater drain)",
                "authority": "KIADB & BBMP Peenya Zone - Structural Inspection Note",
            },
            "step3": {
                "fire_noc_number": "KSFES/PNY/2023/01984",
                "fire_noc_issue_date": (today - timedelta(days=425)).isoformat(),
                "fire_noc_expiry_date": expired_60,
                "nbc_group": "Group G-2",
                "sprinkler_installed": False,
                "hydrant_status": "Portable Fire Extinguishers Only (No Automatic Sprinklers)",
                "cea_electrical_audit_valid": False,
                "authority": "Karnataka State Fire & Emergency Services (KSFES)",
            },
            "step4": {
                "prior_claims_count_3yr": 2,
                "total_loss_inr": 4_500_000,
                "peril_categories": [
                    "Fire - Electrical Short-Circuit",
                    "STFI - Stormwater Drain Inundation",
                ],
                "claims_rows": [
                    ["Policy Year", "Peril Category", "Claimed / Settled Loss (INR)", "Status"],
                    ["2023-24", "Fire - Electrical Short-Circuit (Stitching Bay)", "INR 28,00,000 (Rs. 28.00 Lakhs)", "Settled"],
                    ["2024-25", "STFI - Stormwater Drain Inundation", "INR 17,00,000 (Rs. 17.00 Lakhs)", "Settled"],
                    ["2025-26", "None Reported", "INR 0", "Clean"],
                ],
            },
        },
        {
            "slug": "ankleshwar_chemical_godown",
            "display_name": "Narmada Solvents & Chemical Godown Pvt Ltd (Ankleshwar)",
            "expected_product": "SFSP",
            "expected_tier": "Decline",
            "skip_steps": [],
            "step1": {
                "legal_entity_name": "Narmada Solvents & Chemical Godown Pvt Ltd",
                "gstin": "24AABCN3456M1Z1",
                "address": "Plot C-14, GIDC Industrial Estate, Ankleshwar, Bharuch, Gujarat",
                "pincode": "393002",
                "occupancy_type": "Hazardous Chemical Godown",
                "reinstatement_value_inr": 720_000_000,
                "sum_insured_inr": 650_000_000,
            },
            "step2": {
                "building_age_years": 38,
                "roof_construction": "Asbestos",
                "floor_area_sqft": 40000,
                "bis_seismic_zone": "Zone III",
                "stfi_flood_proximity": "High (Narmada riverine floodplain <300m)",
                "authority": "Gujarat Industrial Development Corporation (GIDC) - Structural OC",
            },
            "step3": {
                "fire_noc_number": "GFPS/ANK/2023/00542",
                "fire_noc_issue_date": (today - timedelta(days=545)).isoformat(),
                "fire_noc_expiry_date": expired_180,
                "nbc_group": "Group J",
                "sprinkler_installed": False,
                "hydrant_status": "Not Installed (Dry Sand Buckets Only)",
                "cea_electrical_audit_valid": False,
                "authority": "Gujarat Fire Prevention Services (GFPS)",
            },
            "step4": {
                "prior_claims_count_3yr": 3,
                "total_loss_inr": 18_000_000,
                "peril_categories": [
                    "Fire - Solvent Vapor Ignition",
                    "STFI - Monsoon Flood Inundation",
                    "RSMD - Industrial Strike & Malicious Damage",
                ],
                "claims_rows": [
                    ["Policy Year", "Peril Category", "Claimed / Settled Loss (INR)", "Status"],
                    ["2023-24", "Fire - Solvent Vapor Ignition", "INR 85,00,000 (Rs. 85.00 Lakhs)", "Settled"],
                    ["2024-25", "STFI - Monsoon Flood Inundation", "INR 65,00,000 (Rs. 65.00 Lakhs)", "Settled"],
                    ["2025-26", "RSMD - Industrial Strike & Malicious Damage", "INR 30,00,000 (Rs. 30.00 Lakhs)", "Open"],
                ],
            },
        },
        {
            "slug": "malnad_spice_cold_storage",
            "display_name": "Malnad Spice Cold Storage Pvt Ltd (Shivamogga)",
            "expected_product": "BLUS",
            "expected_tier": "High",
            "skip_steps": [3, 4],
            "step1": {
                "legal_entity_name": "Malnad Spice Cold Storage Pvt Ltd",
                "gstin": "29AABCM7890P1Z4",
                "address": "Plot 12, Machenahalli Industrial Area, Shivamogga, Karnataka",
                "pincode": "577222",
                "occupancy_type": "Cold Storage & Spice Godown",
                "reinstatement_value_inr": 90_000_000,
                "sum_insured_inr": 85_000_000,
            },
            "step2": {
                "building_age_years": 12,
                "roof_construction": "RCC",
                "floor_area_sqft": 14000,
                "bis_seismic_zone": "Zone III",
                "stfi_flood_proximity": "Moderate (Malnad high-rainfall belt, near Tunga canal)",
                "authority": "KIADB Shivamogga Division - Municipal Occupancy Certificate",
            },
            "step3": None,
            "step4": None,
        },
    ]


def generate_all_synthetic_pdfs(output_root: Path | None = None) -> dict[str, list[Path]]:
    root = output_root or OUTPUT_ROOT
    generated: dict[str, list[Path]] = {}

    for scenario in get_demo_scenarios():
        slug = scenario["slug"]
        client_dir = root / slug
        client_dir.mkdir(parents=True, exist_ok=True)
        files: list[Path] = []

        s1 = scenario["step1"]
        p1 = client_dir / "01_gst_ce_valuation.pdf"
        _build_pdf(
            filepath=p1,
            title="GST Registration & CE Reinstatement Valuation Certificate",
            subtitle=f"Applicant: {s1['legal_entity_name']} | Step 1 Commercial Property Valuation",
            authority="Chartered Engineer Valuation Cell & GSTIN Compliance Summary (India)",
            rows=[
                ("Legal Entity Name", s1["legal_entity_name"]),
                ("GSTIN", s1["gstin"]),
                ("Premises Address", s1["address"]),
                ("PIN Code", s1["pincode"]),
                ("Occupancy Type", s1["occupancy_type"]),
                ("CE Reinstatement Value (INR)", format_inr_pdf(s1["reinstatement_value_inr"])),
                ("Declared Sum Insured (INR)", format_inr_pdf(s1["sum_insured_inr"])),
                ("Valuation Status", "VERIFIED"),
            ],
            footer_note="Certified by Licensed Chartered Engineer under IRDAI Reinstatement Value Guidelines.",
        )
        files.append(p1)

        s2 = scenario["step2"]
        p2 = client_dir / "02_structural_oc_hazard.pdf"
        _build_pdf(
            filepath=p2,
            title="Occupancy Certificate (OC) & Structural Hazard Report",
            subtitle=f"Applicant: {s1['legal_entity_name']} | Step 2 Structural & Geographic Hazard",
            authority=s2["authority"],
            rows=[
                ("Legal Entity Name", s1["legal_entity_name"]),
                ("Building Age (Years)", f"{s2['building_age_years']} years"),
                ("Roof Construction", s2["roof_construction"]),
                ("Floor Area (sq. ft.)", f"{s2['floor_area_sqft']:,} sq. ft."),
                ("BIS Seismic Zone", s2["bis_seismic_zone"]),
                ("STFI Flood Proximity", s2["stfi_flood_proximity"]),
                ("Structural Docs Status", "VERIFIED"),
            ],
            footer_note="Issued based on physical structural inspection & BIS IS 1893 Seismic Zone mapping.",
        )
        files.append(p2)

        if scenario.get("step3") is not None:
            s3 = scenario["step3"]
            p3 = client_dir / "03_state_fire_noc_audit.pdf"
            _build_pdf(
                filepath=p3,
                title="State Fire Department NOC & CEA Electrical Safety Audit",
                subtitle=f"Applicant: {s1['legal_entity_name']} | Step 3 Fire & Life Safety",
                authority=s3["authority"],
                rows=[
                    ("Legal Entity Name", s1["legal_entity_name"]),
                    ("Fire NOC Number", s3["fire_noc_number"]),
                    ("Fire NOC Issue Date", s3["fire_noc_issue_date"]),
                    ("Fire NOC Expiry Date", s3["fire_noc_expiry_date"]),
                    ("NBC Part 4 Group", s3["nbc_group"]),
                    ("Automatic Sprinkler System", "Installed" if s3["sprinkler_installed"] else "Not Installed"),
                    ("Hydrant Status", s3["hydrant_status"]),
                    ("CEA Electrical Audit Valid", "Yes" if s3["cea_electrical_audit_valid"] else "No (Expired / Pending)"),
                ],
                footer_note="Statutory Fire & Electrical Safety compliance record under NBC 2016 Part 4 & CEA Regulations.",
            )
            files.append(p3)

        if scenario.get("step4") is not None:
            s4 = scenario["step4"]
            p4 = client_dir / "04_prior_claims_loss_run.pdf"
            perils_str = ", ".join(s4["peril_categories"]) if s4["peril_categories"] else "None"
            _build_pdf(
                filepath=p4,
                title="3-Year Commercial Property Loss Run & Claims Ledger",
                subtitle=f"Applicant: {s1['legal_entity_name']} | Step 4 Historical Claims Record",
                authority="Prior Insurer Claims Underwriting & Loss Experience Certificate (India)",
                rows=[
                    ("Legal Entity Name", s1["legal_entity_name"]),
                    ("Prior Claims Count (3 Years)", str(s4["prior_claims_count_3yr"])),
                    ("Total Cumulative Loss (INR)", format_inr_pdf(s4["total_loss_inr"])),
                    ("Peril Categories", perils_str),
                    ("Claims History Status", "VERIFIED"),
                ],
                extra_table=s4["claims_rows"],
                footer_note="Compiled from preceding 36 months of Indian commercial property & STFI/RSMD policy ledgers.",
            )
            files.append(p4)

        generated[slug] = files

    return generated


if __name__ == "__main__":
    result = generate_all_synthetic_pdfs()
    total_pdfs = sum(len(v) for v in result.values())
    print(f"Generated {total_pdfs} synthetic Indian MSME PDFs across {len(result)} client scenarios:")
    for slug, paths in result.items():
        print(f"  - {slug}: {[p.name for p in paths]}")
