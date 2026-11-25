"""Hybrid Attribute & Document Query Builder (no raw JSON embedding)."""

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
    """Translate persisted Step 1-4 attributes + skip flags into natural-language RAG queries.

    Never embeds raw JSON brackets, braces, or key-value punctuation.
    Returns separate query lists for `global_rules` and `client_docs`.
    """
    s1 = step_payloads.get(1) or {}
    s2 = step_payloads.get(2) or {}
    s3 = step_payloads.get(3) or {}
    s4 = step_payloads.get(4) or {}

    global_queries: list[str] = []
    client_queries: list[str] = []

    # 1. IRDAI Product Tier & 15% Underinsurance Query
    rv = s1.get("reinstatement_value_inr")
    si = s1.get("sum_insured_inr")
    occupancy = s1.get("occupancy_type") or "commercial industrial occupancy"
    underins_note = ""
    if rv and si and float(rv) > 0:
        pct = max(0.0, (float(rv) - float(si)) / float(rv) * 100.0)
        underins_note = f"underinsurance {pct:.1f} percent 15 percent tolerance"
    global_queries.append(
        f"IRDAI standardized product BSUS BLUS SFSP IAR reinstatement value {_format_inr_short(rv)} "
        f"sum insured {_format_inr_short(si)} {underins_note} GSTIN validation"
    )
    client_queries.append(f"GSTIN reinstatement value sum insured {_format_inr_short(si)} {occupancy}")

    # 2. Occupancy & Building / Roof Hazard Query
    age = s2.get("building_age_years")
    roof = s2.get("roof_construction") or "roof construction"
    area = s2.get("floor_area_sqft")
    age_phrase = f"roof age {age} years limit 25 years" if age is not None else "building roof age structural audit"
    area_phrase = f"floor area {int(float(area))} sq ft" if area else ""
    global_queries.append(
        f"NBC Part 4 occupancy {occupancy} {roof} {age_phrase} {area_phrase} hazardous chemical godown"
    )
    client_queries.append(f"building age roof construction {roof} floor area occupancy certificate")

    # 3. Fire NOC, Sprinklers & CEA Electrical Safety Query
    noc_status = s3.get("fire_noc_status") or "MISSING"
    nbc_group = s3.get("nbc_group") or ""
    sprinkler = s3.get("sprinkler_installed")
    sprinkler_phrase = "automatic sprinkler installed" if sprinkler else "no automatic sprinkler hydrant ring"
    cea_phrase = "CEA electrical safety thermography audit"
    global_queries.append(
        f"State Fire Department NOC {noc_status} {nbc_group} {sprinkler_phrase} {cea_phrase}"
    )
    client_queries.append(f"State Fire NOC expiry date sprinkler system hydrant CEA electrical audit")

    # 4. STFI Flood Proximity & BIS Seismic Zone Query
    stfi = s2.get("stfi_flood_proximity") or "STFI flood proximity"
    seismic = s2.get("bis_seismic_zone") or "BIS seismic zone"
    global_queries.append(
        f"STFI storm tempest flood inundation proximity {stfi} BIS IS 1893 {seismic} loading decline"
    )
    client_queries.append(f"STFI flood proximity stormwater drain floodplain BIS seismic zone")

    # 5. Prior Claims Ledger & Loss Threshold Query
    claims_count = s4.get("prior_claims_count_3yr")
    loss_inr = s4.get("total_loss_inr")
    perils = " ".join(s4.get("peril_categories") or [])
    global_queries.append(
        f"prior claims 3 years {claims_count if claims_count is not None else 'unverified'} "
        f"total loss {_format_inr_short(loss_inr)} {perils} RSMD electrical short circuit deductible"
    )
    client_queries.append("prior claims loss run 3 years peril category total loss INR")

    # 6. Explicit Skipped-Document Governance Query
    skipped_parts: list[str] = []
    if s1.get("valuation_status") == "UNVERIFIED" or not s1:
        skipped_parts.append("unverified CE valuation skipped step 1")
    if s2.get("structural_docs") == "SKIPPED" or not s2:
        skipped_parts.append("skipped structural occupancy certificate step 2")
    if noc_status == "MISSING" or not s3:
        skipped_parts.append("missing skipped State Fire NOC step 3 escalation")
    if s4.get("claims_history") == "UNVERIFIED" or not s4:
        skipped_parts.append("unverified skipped claims ledger step 4 conservative 5 percent minimum 10000 deductible")

    if skipped_parts:
        global_queries.append("skipped missing underwriting documents " + " ".join(skipped_parts))

    return {
        "global_rules": global_queries,
        "client_docs": client_queries,
    }
