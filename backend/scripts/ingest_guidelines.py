"""CLI validator and ChromaDB ingester for the Indian Commercial P&C Underwriting Manual."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.services.vector_store import get_vector_store, parse_manual_markdown

SANITY_QUERIES = [
    ("roof age limit 28 years garment textile unit", {"CL-4.2"}),
    ("State Fire NOC expired missing automatic sprinkler requirement", {"CL-3.1", "CL-3.2"}),
    ("STFI flood zone hazardous chemical godown NBC Group J", {"CL-2.2", "CL-5.1"}),
    ("BSUS BLUS SFSP sum insured threshold 15 percent underinsurance", {"CL-1.1", "CL-1.2"}),
]


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate & ingest Indian Commercial P&C Manual into ChromaDB.")
    parser.add_argument("--validate-only", action="store_true", help="Validate clause tags & India-only compliance only.")
    parser.add_argument("--reset", action="store_true", help="Reset global_indian_pc_rules before ingesting.")
    parser.add_argument("--verify-queries", action="store_true", help="Run sample retrieval sanity queries against ChromaDB.")
    parser.add_argument("--manual", type=Path, default=None, help="Optional custom path to manual Markdown.")
    args = parser.parse_args()

    settings = get_settings()
    manual_path = args.manual or settings.manual_path
    if not manual_path.exists():
        print(f"ERROR: Manual not found at {manual_path}", file=sys.stderr)
        return 1

    md_text = manual_path.read_text(encoding="utf-8")
    try:
        clauses = parse_manual_markdown(md_text, source_document=manual_path.name)
    except ValueError as exc:
        print(f"VALIDATION FAILED: {exc}", file=sys.stderr)
        return 1

    print(
        f"VALID: '{manual_path.name}' contains {len(clauses)} unique clauses, "
        "all required metadata tags present, zero forbidden foreign terms."
    )
    if args.validate_only:
        return 0

    if not settings.has_gemini_api_key:
        print(
            "ERROR: GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in .env to run embeddings/queries.",
            file=sys.stderr,
        )
        return 2

    vs = get_vector_store()
    if not args.verify_queries or args.reset or vs.global_count() == 0:
        count = vs.ingest_clauses(clauses, reset=args.reset)
        print(f"INGESTED: Upserted {count} clauses into ChromaDB 'global_indian_pc_rules' (total={vs.global_count()}).")

    if args.verify_queries:
        all_passed = True
        for query_text, expected_ids in SANITY_QUERIES:
            hits = vs.query_global_rules([query_text], top_k=3, max_total=3)
            hit_ids = {h["clause_id"] for h in hits}
            missing = expected_ids - hit_ids
            status_label = "PASS" if not missing else "FAIL"
            print(f"  [{status_label}] Query: '{query_text}' -> Top-3={sorted(hit_ids)} (expected {sorted(expected_ids)})")
            if missing:
                all_passed = False
        return 0 if all_passed else 3

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
