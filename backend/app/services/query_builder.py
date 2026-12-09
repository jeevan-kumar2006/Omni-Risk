"""Attribute-driven Hybrid Query Builder (no raw JSON embedding, no false negatives)."""

from __future__ import annotations

from typing import Any


def _format_inr_short(amount: float | int | None) -> str:
    if not amount:
        return "unspecified INR"
    val = float(amount)
    if val >= 10_000_000:
        return f"Rs {val / 10_000_000:.2f} Crore"
    if val >= 100_000:
        return f"Rs {val / 100_000:.2f} Lakhs"
    return f"Rs {int(val):,}"


def build_targeted_queries(step_payloads: dict[int, dict[str, Any]]) -> dict[str, list[str]]:
    """Translate persisted Step 1-4 attributes into focused natural-language RAG queries.

    Never embeds raw JSON brackets, never assumes False from None, and never injects
    irrelevant hazardous-chemical or roof-age terms for clean low-hazard offices.
    """
    s1 = step_payloads.get(1) or {}
    s2 = step_payloads.get(2) or {}
    s3 = step_payloads.get(3) or {}
    s4 = step_payloads.get(4) or {}

    global_queries: list[str] = []
    client_queries: list[str] = []

    # 1. IRDAI Product Tier, Underinsurance & Statutory KYC Query
    rv = s1.get("reinstatement_value_inr")
    si = s1.get("sum_insured_inr")
    occupancy = s1.get("occupancy_type") or "commercial occupancy"
    underins_note = ""
    if rv and si and float(rv) > 0:
        pct = max(0.0, (float(rv) - float(si)) / float(rv) * 100.0)
        underins_note = f"underinsurance {pct:.1f} percent 15 percent tolerance"
    global_queries.append(
        f"IRDAI standardized product BSUS BLUS SFSP IAR reinstatement value {_format_inr_short(rv)} "
        f"sum insured {_format_inr_short(si)} {underins_note} GSTIN PIN validation"
    )
    client_queries.append(f"GSTIN reinstatement value sum insured {_format_inr_short(si)} {occupancy}")

    # 2. Attribute-Driven Occupancy & Building / Roof Hazard Query
    age = s2.get("building_age_years")
    roof = s2.get("roof_construction")
    area = s2.get("floor_area_sqft")
    nbc_group = s3.get("nbc_group") or ""
    low_occ = occupancy.lower()
    is_hazardous = any(k in low_occ for k in ("chemical", "solvent", "explosive", "hazardous")) or "J" in nbc_group.upper() or "G-3" in nbc_group.upper()

    occ_parts = [f"NBC Part 4 occupancy {nbc_group} {occupancy}".strip()]
    if is_hazardous:
        occ_parts.append("hazardous chemical godown NBC Group J automatic decline sprinkler")
    elif any(k in low_occ for k in ("rice", "agro", "cold storage", "spice")):
        occ_parts.append("agro processing rice mill cold storage spontaneous combustion")

    if roof in {"Asbestos", "Metal Sheet"} or (age is not None and int(age) > 15):
        occ_parts.append(f"{roof or 'non-RCC'} roof age {age if age is not None else ''} years 25 year limit structural audit".strip())
    elif roof:
        occ_parts.append(f"{roof} roof construction {age if age is not None else ''} years".strip())
    if area:
        occ_parts.append(f"floor area {int(float(area))} sq ft")

    global_queries.append(" ".join(occ_parts))
    client_queries.append(f"building age roof construction {roof or ''} floor area occupancy certificate".strip())

    # 3. Fire NOC, Sprinklers & CEA Electrical Safety Query (Tri-state safe)
    noc_status = s3.get("fire_noc_status") or "MISSING"
    sprinkler = s3.get("sprinkler_installed")
    if sprinkler is True:
        sprinkler_phrase = "automatic sprinkler installed operational hydrant"
    elif sprinkler is False:
        sprinkler_phrase = "automatic sprinkler not installed non-sprinklered hydrant ring"
    else:
        sprinkler_phrase = "automatic sprinkler hydrant compliance"

    cea_valid = s3.get("cea_electrical_audit_valid")
    cea_phrase = "CEA electrical safety thermography audit" if cea_valid is not None or (rv and float(rv) > 50_000_000) else ""
    global_queries.append(
        f"State Fire Department NOC {noc_status} {nbc_group} {sprinkler_phrase} {cea_phrase}".strip()
    )
    client_queries.append("State Fire NOC expiry date sprinkler system hydrant CEA electrical audit")

    # 4. STFI Flood Proximity & BIS Seismic Zone Query
    stfi = s2.get("stfi_flood_proximity")
    seismic = s2.get("bis_seismic_zone")
    stfi_phrase = f"STFI storm tempest flood inundation proximity {stfi}" if stfi else "STFI flood proximity"
    seismic_phrase = f"BIS IS 1893 {seismic} earthquake endorsement" if seismic else "BIS IS 1893 seismic zone"
    global_queries.append(f"{stfi_phrase} {seismic_phrase}")
    client_queries.append("STFI flood proximity stormwater drain floodplain BIS seismic zone")

    # 5. Prior Claims Ledger & Loss Threshold Query
    claims_count = s4.get("prior_claims_count_3yr")
    loss_inr = s4.get("total_loss_inr")
    perils = " ".join(s4.get("peril_categories") or [])
    if claims_count is None:
        global_queries.append("unverified skipped prior claims ledger 3 years deductible loading")
    elif int(claims_count) > 0:
        global_queries.append(
            f"prior claims 3 years {claims_count} claims total loss {_format_inr_short(loss_inr)} {perils} RSMD short-circuit deductible"
        )
    else:
        global_queries.append("clean 3 year prior claims 0 claims deductible")
    client_queries.append("prior claims loss run 3 years peril category total loss INR")

    # 6. Explicit Skipped-Document Governance Query (only when steps are skipped/unverified)
    skipped_parts: list[str] = []
    if s1.get("valuation_status") == "UNVERIFIED":
        skipped_parts.append("unverified CE valuation skipped step 1")
    if s2.get("structural_docs") == "SKIPPED" or not s2:
        skipped_parts.append("skipped structural occupancy certificate step 2")
    if noc_status == "MISSING" or not s3:
        skipped_parts.append("missing skipped State Fire NOC step 3 escalation")
    if s4.get("claims_history") == "UNVERIFIED" or not s4:
        skipped_parts.append("unverified skipped claims ledger step 4 minimum 10000 deductible")

    if skipped_parts:
        global_queries.append("skipped missing underwriting documents " + " ".join(skipped_parts))

    return {
        "global_rules": global_queries,
        "client_docs": client_queries,
    }
