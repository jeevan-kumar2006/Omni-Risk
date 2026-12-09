"""End-to-end API verifier across all 5 Indian MSME scenarios, RBAC, What-If edits, and Admin updates."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings


def _assert(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Omni Risk 5-scenario SLA, RBAC & Admin live rule updates.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000", help="Running FastAPI base URL.")
    args = parser.parse_args()

    settings = get_settings()
    base = args.base_url.rstrip("/")

    with httpx.Client(base_url=base, timeout=30.0) as http:
        # 1. Swagger /docs & /health
        health = http.get("/health")
        _assert(health.status_code == 200, f"/health returned {health.status_code}")
        docs = http.get("/docs")
        _assert(docs.status_code == 200, f"/docs returned {docs.status_code}")
        print("[PASS] /health and /docs reachable.")

        # 2. Login as ADMIN and UNDERWRITER
        u_login = http.post(
            "/api/auth/login",
            json={"email": settings.UNDERWRITER_EMAIL, "password": settings.UNDERWRITER_PASSWORD},
        )
        _assert(u_login.status_code == 200, f"Underwriter login failed: {u_login.text}")
        u_token = u_login.json()["access_token"]
        u_headers = {"Authorization": f"Bearer {u_token}"}

        a_login = http.post(
            "/api/auth/login",
            json={"email": settings.ADMIN_EMAIL, "password": settings.ADMIN_PASSWORD},
        )
        _assert(a_login.status_code == 200, f"Admin login failed: {a_login.text}")
        a_token = a_login.json()["access_token"]
        a_headers = {"Authorization": f"Bearer {a_token}"}

        # RBAC check: Underwriter must receive 403 on Admin endpoints
        rbac_res = http.get("/api/admin/guidelines", headers=u_headers)
        _assert(rbac_res.status_code == 403, f"Expected 403 for underwriter on /api/admin/guidelines, got {rbac_res.status_code}")
        print("[PASS] RBAC enforced: Underwriter blocked (403) from Admin endpoints.")

        # 3. Fetch seeded 5 scenarios
        clients_res = http.get("/api/clients", headers=u_headers)
        _assert(clients_res.status_code == 200, f"GET /api/clients failed: {clients_res.text}")
        clients_by_slug = {c["slug"]: c for c in clients_res.json() if c.get("slug")}

        expected_map = {
            "bengaluru_it_park": ("BSUS", "Low"),
            "mysuru_rice_mill": ("BLUS", "Moderate"),
            "peenya_garment_unit": ("BLUS", "High"),
            "ankleshwar_chemical_godown": ("SFSP", "Decline"),
            "malnad_spice_cold_storage": ("BLUS", "High"),
        }

        for slug, (exp_prod, exp_tier) in expected_map.items():
            _assert(slug in clients_by_slug, f"Missing seeded scenario slug '{slug}'.")
            cid = clients_by_slug[slug]["id"]
            res = http.post(f"/api/clients/{cid}/assess", headers=u_headers)
            _assert(res.status_code == 200, f"Assess failed for {slug}: {res.status_code} {res.text}")
            brief = res.json()
            ms = brief["execution_time_ms"]
            _assert(ms < 10_000, f"SLA exceeded for {slug}: {ms}ms >= 10000ms")
            _assert(
                brief["recommended_irdai_product"] == exp_prod,
                f"{slug}: expected product {exp_prod}, got {brief['recommended_irdai_product']}",
            )
            _assert(
                brief["overall_risk_tier"] == exp_tier,
                f"{slug}: expected tier {exp_tier}, got {brief['overall_risk_tier']}",
            )
            evidence_ids = {e["clause_id"] for e in brief["retrieved_evidence"]}
            for breach in brief["guideline_breaches"]:
                _assert(breach["clause_id"] in evidence_ids, f"Ungrounded clause_id {breach['clause_id']} in {slug}")

            if slug == "malnad_spice_cold_storage":
                _assert(len(brief["skipped_documents"]) >= 2, "Malnad skipped_documents should record Steps 3 & 4.")
                _assert(brief["applicable_deductible_inr"] >= 10_000, "Malnad deductible must be >= Rs. 10,000.")

            print(
                f"[PASS] {slug}: product={brief['recommended_irdai_product']}, "
                f"tier={brief['overall_risk_tier']}, latency={ms}ms, breaches={len(brief['guideline_breaches'])}"
            )

        # 4. Live What-If JSON Edit on Bengaluru IT Park (6 yrs -> 30 yrs Asbestos)
        blr_id = clients_by_slug["bengaluru_it_park"]["id"]
        orig_step2 = http.get(f"/api/clients/{blr_id}", headers=u_headers).json()["steps"]["2"]["extracted_json"]
        try:
            patch_res = http.patch(
                f"/api/clients/{blr_id}/steps/2",
                headers=u_headers,
                json={"data": {"building_age_years": 30, "roof_construction": "Asbestos"}},
            )
            _assert(patch_res.status_code == 200, f"Patch failed: {patch_res.text}")
            whatif = http.post(f"/api/clients/{blr_id}/assess", headers=u_headers).json()
            _assert(whatif["overall_risk_tier"] in {"Moderate", "High"}, f"Expected escalated tier, got {whatif['overall_risk_tier']}")
            print(f"[PASS] Live What-If edit escalated Bengaluru IT Park to {whatif['overall_risk_tier']} in {whatif['execution_time_ms']}ms.")
        finally:
            http.patch(f"/api/clients/{blr_id}/steps/2", headers=u_headers, json={"data": orig_step2})

        # 5. Live Admin Rule Update (CL-4.2: lower limit 25 -> 15 yrs -> test Mysuru 18-yr roof -> restore)
        clauses = http.get("/api/admin/guidelines", headers=a_headers).json()
        cl_42 = next(c for c in clauses if c["clause_id"] == "CL-4.2")
        try:
            updated_doc = cl_42["document"].replace("25 years", "15 years")
            upd = http.put(
                "/api/admin/guidelines/CL-4.2",
                headers=a_headers,
                json={
                    "title": cl_42["title"],
                    "category": cl_42["category"],
                    "irdai_product_tier": cl_42["irdai_product_tier"],
                    "effective_date": cl_42["effective_date"],
                    "source_document": cl_42["source_document"],
                    "document": updated_doc,
                    "parameters": {"non_rcc_max_age_years": 15},
                },
            )
            _assert(upd.status_code == 200, f"Admin PUT CL-4.2 failed: {upd.text}")
            mys_id = clients_by_slug["mysuru_rice_mill"]["id"]
            mys_after = http.post(f"/api/clients/{mys_id}/assess", headers=u_headers).json()
            breach_ids = {b["clause_id"] for b in mys_after["guideline_breaches"]}
            _assert("CL-4.2" in breach_ids, f"Expected CL-4.2 breach on Mysuru 18-yr roof after rule update; got {breach_ids}")
            print(f"[PASS] Zero-code Admin CL-4.2 update triggered breach on Mysuru Rice Mill (tier={mys_after['overall_risk_tier']}).")
        finally:
            http.put(
                "/api/admin/guidelines/CL-4.2",
                headers=a_headers,
                json={
                    "title": cl_42["title"],
                    "category": cl_42["category"],
                    "irdai_product_tier": cl_42["irdai_product_tier"],
                    "effective_date": cl_42["effective_date"],
                    "source_document": cl_42["source_document"],
                    "document": cl_42["document"],
                    "parameters": {"non_rcc_max_age_years": 25},
                },
            )

    print("ALL END-TO-END VERIFICATION CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
