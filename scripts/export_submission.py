"""Build clean distributable submission ZIP archive excluding local secrets, build artifacts, and caches."""

from __future__ import annotations

import zipfile
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
EXPORT_PATH = PROJECT_ROOT / "exports" / "omni-risk-submission.zip"

SKIP_DIR_NAMES = {
    ".agents",
    ".git",
    ".pytest_cache",
    "__pycache__",
    "venv",
    ".venv",
    "node_modules",
    "chroma_data",
    "exports",
    "dist",
}

SKIP_FILE_SUFFIXES = (".pyc", ".pyo", ".tsbuildinfo", ".log", ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3")
SKIP_EXACT_FILES = {".env", ".env.local", ".env.development", "policy_config.json", "Thumbs.db", ".DS_Store"}


def should_exclude(rel_path: Path) -> bool:
    for part in rel_path.parts:
        if part in SKIP_DIR_NAMES:
            return True
    name = rel_path.name
    if name in SKIP_EXACT_FILES:
        return True
    if name.startswith(".env.") and name != ".env.example":
        return True
    if any(name.endswith(sfx) for sfx in SKIP_FILE_SUFFIXES):
        return True
    return False


def build_submission_zip() -> Path:
    EXPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    if EXPORT_PATH.exists():
        EXPORT_PATH.unlink()

    included: list[str] = []
    with zipfile.ZipFile(EXPORT_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(PROJECT_ROOT.rglob("*")):
            if not file_path.is_file():
                continue
            rel = file_path.relative_to(PROJECT_ROOT)
            if should_exclude(rel):
                continue
            zf.write(file_path, arcname=rel.as_posix())
            included.append(rel.as_posix())

    size_kb = EXPORT_PATH.stat().st_size / 1024.0
    print(f"Created clean submission ZIP: {EXPORT_PATH} ({len(included)} files, {size_kb:.1f} KB)")
    return EXPORT_PATH


if __name__ == "__main__":
    build_submission_zip()
