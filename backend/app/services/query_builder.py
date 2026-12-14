"""Attribute-driven Hybrid Query Builder (policy-config-aware, no raw JSON embedding)."""

from __future__ import annotations

from typing import Any

from app.services.underwriting.rule_registry import PolicyConfigState, get_active_policy_config


def _format_inr_short(amount: float | int | None) -> str:
    if not amount:
        return "unspecified INR"
    val = float(amount)
    if val >= 10_000_000:
        return f"Rs {val / 10_000_000:.2f} Crore"
    if val >= 100_000:
        return f"Rs {val / 100_000:.2f} Lakhs"
    return f"Rs {int(val):,}"


def build_targeted_queries(
    step_payloads: dict[int, dict[str, Any]],
    config: PolicyConfigState | None = None,
) -> dict[str, list[str]]:
    """Translate persisted Step 1-4 attributes into focused natural-language RAG queries.

    Obtains numeric thresholds from `PolicyConfigState` (authoritative policy registry) rather than
    hardcoding duplicated underwriting limits, and never embeds raw JSON brackets.
    """
    cfg = config or get_active_policy_config()
    params = cfg.parameters

    s1 = step_payloads.get(1) or {}
    s2 = step_payloads.get(2) or {}
    s3 = step_payloads.get(3) or {}
    s4 = step_payloads.get(4) or {}

    global_queries: list[str] = []
    client_queries: list[str] = []

    # 1. IRDAI Product Tier & Underinsurance Query (slot 0)
    rv = s1.get("reinstatement_value_inr")
    si = s1.get("sum_insured_inr")
    occupancy = s1.get("occupancy_type") or "commercial occupancy"
    min_tol = min(params.bsus_blus_underinsurance_tolerance_pct, params.sfsp_iar_underinsurance_tolerance_pct)
    underins_note = ""
    if rv and si and float(rv) > 0:
        pct = max(0.0, (float(rv) - float(si)) / float(rv) * 100.0)
        if pct >= min_tol:
            underins_note = (
                f"IRDAI {int(params.bsus_blus_underinsurance_tolerance_pct)} percent Underinsurance Tolerance "
                f"Sum Insured Adequacy Pro-Rata Condition of Average {pct:.1f} percent underinsured"
            )
    if underins_note:
        global_queries.append(underins_note)
    else:
        global_queries.append(
            f"IRDAI Standardized Commercial Property Product Eligibility BSUS BLUS SFSP IAR "
            f"reinstatement value {_format_inr_short(rv)} base deductibles"
        )
    client_queries.append(f"GSTIN reinstatement value sum insured {_format_inr_short(si)} {occupancy}")

    # 2. Attribute-Driven Occupancy & Building / Roof Hazard Query (slot 1)
    age = s2.get("building_age_years")
    roof = s2.get("roof_construction")
    area = s2.get("floor_area_sqft")
    nbc_group = s3.get("nbc_group") or ""
    low_occ = occupancy.lower()
    is_hazardous = (
        any(k in low_occ for k in ("chemical", "solvent", "explosive", "hazardous"))
        or "J" in nbc_group.upper()
        or "G-3" in nbc_group.upper()
    )

    occ_parts: list[str] = []
    if is_hazardous:
        occ_parts.append(
            "Hazardous Chemical Godowns NBC Group J Sprinkler Mandate Automatic Decline flammable solvents"
        )
    elif any(k in low_occ for k in ("rice", "agro", "cold storage", "spice")):
        occ_parts.append(
            f"Agro-Processing Rice Mills Cold Storage Spontaneous Combustion {nbc_group} {occupancy}".strip()
        )
    else:
        occ_parts.append(f"NBC 2016 Part 4 Occupancy Hazard Classification {nbc_group} {occupancy}".strip())

    if roof in {"Asbestos", "Metal Sheet"} and age is not None and int(age) >= params.non_rcc_loading_min_age_years:
        occ_parts.append(
            f"Roof Age Limit Textile Garment Industrial Occupancies {roof} roof {age} years "
            f"{params.non_rcc_max_age_years} years {params.non_rcc_decline_age_years} years Structural Stability Roof Audit Certificate"
        )
    elif roof in {"Asbestos", "Metal Sheet"}:
        occ_parts.append(f"Roof Construction Material Grading {roof} non-RCC light roofing")
    elif roof:
        occ_parts.append(f"{roof} roof construction {age if age is not None else ''} years".strip())
    if area:
        occ_parts.append(f"floor area {int(float(area))} sq ft")

    global_queries.append(" ".join(occ_parts))
    client_queries.append(f"building age roof construction {roof or ''} floor area occupancy certificate".strip())

    # 3. Fire NOC, Sprinklers & CEA Electrical Safety Query (slot 2 — Tri-state safe)
    noc_status = s3.get("fire_noc_status") or "MISSING"
    sprinkler = s3.get("sprinkler_installed")
    cea_valid = s3.get("cea_electrical_audit_valid")

    fire_parts: list[str] = []
    if noc_status == "EXPIRED":
        fire_parts.append("State Fire Department NOC Validity Escalation Mandate EXPIRED NOC")
    elif noc_status == "MISSING":
        fire_parts.append("Governance Skipped Missing Step 3 State Fire Department NOC Escalation")
    else:
        fire_parts.append(f"State Fire Department NOC Validity {nbc_group}".strip())

    if sprinkler is False:
        fire_parts.append(
            f"Automatic Sprinkler Pressurized Hydrant Ring {int(params.sprinkler_area_threshold_sqft)} sq ft TAC non-sprinklered"
        )
    elif sprinkler is True:
        fire_parts.append("automatic sprinkler installed operational hydrant")
    else:
        fire_parts.append("automatic sprinkler hydrant compliance")

    if cea_valid is False:
        fire_parts.append("Central Electricity Authority CEA Electrical Safety Thermography Audit expired")

    global_queries.append(" ".join(fire_parts))
    client_queries.append("State Fire NOC expiry date sprinkler system hydrant CEA electrical audit")

    # 4. STFI Flood Proximity & BIS Seismic Zone Query (only when elevated risk is present)
    stfi = str(s2.get("stfi_flood_proximity") or "")
    seismic = str(s2.get("bis_seismic_zone") or "")
    stfi_low = stfi.lower()
    is_elevated_stfi = any(k in stfi_low for k in ("high", "floodplain", "moderate", "drain", "canal", "coastal"))
    is_elevated_seismic = any(k in seismic.lower() for k in ("iv", "v", "4", "5"))

    if is_elevated_stfi:
        global_queries.append(
            f"STFI Storm Tempest Flood Inundation Proximity Floodplain Rules {stfi} Automatic Decline loading"
        )
    if is_elevated_seismic:
        global_queries.append(
            f"BIS IS 1893 Indian Seismic Zone Compliance {seismic} Zone IV Zone V Earthquake ductile detailing"
        )
    if is_elevated_stfi or is_elevated_seismic:
        client_queries.append("STFI flood proximity stormwater drain floodplain BIS seismic zone")

    # 5. Prior Claims Ledger & Loss Threshold Query (only when claims > 0 or unverified)
    claims_count = s4.get("prior_claims_count_3yr")
    loss_inr = s4.get("total_loss_inr")
    perils = " ".join(s4.get("peril_categories") or [])
    if claims_count is None:
        global_queries.append(
            f"Governance Skipped Unverified Step 4 Prior Claims Ledger Loss Run "
            f"{params.unverified_claims_min_deductible_inr} deductible loss-loading"
        )
    elif int(claims_count) > 0:
        global_queries.append(
            f"Three-Year Prior Claims Loss Threshold Unsprinklered Fire Escalation "
            f"{claims_count} claims {_format_inr_short(loss_inr)} {perils} RSMD Electrical Short-Circuit"
        )
        client_queries.append("prior claims loss run 3 years peril category total loss INR")

    # 6. Explicit Skipped-Document Governance Query (only when Steps 1-3 are skipped/unverified)
    skipped_parts: list[str] = []
    if s1.get("valuation_status") == "UNVERIFIED":
        skipped_parts.append("Governance Skipped Step 1 CE Valuation Unverified Reinstatement Value")
    if s2.get("structural_docs") == "SKIPPED" or not s2:
        skipped_parts.append("Governance Skipped Step 2 Structural Occupancy Certificate Documents")
    if noc_status == "MISSING" or not s3:
        skipped_parts.append("Governance Skipped Missing Step 3 State Fire Department NOC")

    if skipped_parts:
        global_queries.append(" ".join(skipped_parts))

    return {
        "global_rules": global_queries,
        "client_docs": client_queries,
    }
