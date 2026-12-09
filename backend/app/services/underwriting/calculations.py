"""Pure deterministic underwriting calculations anchored to Indian P&C standards."""

from __future__ import annotations

import re
from typing import Literal

from app.services.underwriting.rule_registry import PolicyParameters


def determine_irdai_product(
    reinstatement_value_inr: float,
    params: PolicyParameters | None = None,
) -> Literal["BSUS", "BLUS", "SFSP", "IAR"]:
    p = params or PolicyParameters()
    if reinstatement_value_inr <= p.bsus_max_inr:
        return "BSUS"
    if reinstatement_value_inr <= p.blus_max_inr:
        return "BLUS"
    if reinstatement_value_inr < p.iar_min_inr:
        return "SFSP"
    return "IAR"


def compute_underinsurance_pct(reinstatement_value_inr: float | None, sum_insured_inr: float | None) -> float | None:
    if reinstatement_value_inr is None or sum_insured_inr is None or reinstatement_value_inr <= 0:
        return None
    diff = reinstatement_value_inr - sum_insured_inr
    return round(max(0.0, (diff / reinstatement_value_inr) * 100.0), 2)


def classify_nbc_group(nbc_group: str | None, occupancy_type: str | None = None) -> str | None:
    """Normalize NBC Part 4 group code (E, F, G-1, G-2, G-3, H, J) without guessing."""
    if nbc_group:
        m = re.search(r"(?:Group\s+)?([EFHJ]|G-[123])\b", nbc_group.strip(), re.IGNORECASE)
        if m:
            code = m.group(1).upper()
            return f"Group {code}"
    if occupancy_type:
        low = occupancy_type.lower()
        if "it park" in low or "software" in low or "corporate office" in low:
            return "Group E"
        if "hazardous chemical" in low or "solvent" in low or "explosive" in low:
            return "Group J"
        if "cold storage" in low or "godown" in low or "warehouse" in low:
            return "Group H"
        if "garment" in low or "textile" in low or "rice mill" in low or "agro" in low:
            return "Group G-2"
    return None


def classify_stfi_proximity(stfi_str: str | None) -> Literal["LOW", "MODERATE", "HIGH", "UNKNOWN"]:
    if not stfi_str or not stfi_str.strip():
        return "UNKNOWN"
    low = stfi_str.strip().lower()
    if any(tok in low for tok in ("high", "floodplain", "<300m", "<500m", "riverine", "coastal flood", "inundation zone")):
        return "HIGH"
    if "low-moderate" in low or "moderate" in low or "stormwater" in low or "drain" in low or "nallah" in low or "canal" in low:
        return "MODERATE"
    if "low" in low or ">5km" in low or "elevated" in low:
        return "LOW"
    return "UNKNOWN"


def parse_seismic_zone(zone_str: str | None) -> int | None:
    if not zone_str:
        return None
    m = re.search(r"Zone\s+(II|III|IV|V)\b", zone_str.strip(), re.IGNORECASE)
    if not m:
        return None
    return {"II": 2, "III": 3, "IV": 4, "V": 5}[m.group(1).upper()]
