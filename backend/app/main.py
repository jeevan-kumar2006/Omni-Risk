"""FastAPI entrypoint with Render-resilient startup lifespan hook & CORS configuration."""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Ensure backend root is importable when launched as `uvicorn app.main:app` from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app.database as db_module
from app.config import configure_langsmith, get_settings
from app.routers import admin, auth, clients
from app.services.seeder import run_startup_seeder
from app.services.vector_store import get_vector_store

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db = db_module.SessionLocal()
    try:
        stats = run_startup_seeder(db=db, vector_store=get_vector_store())
        logger.info("Omni Risk startup seeder completed: %s", stats)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    langsmith_enabled = configure_langsmith(settings)
    logger.info("LangSmith tracing enabled=%s (project=%s)", langsmith_enabled, settings.LANGSMITH_PROJECT)
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description=(
            "India-exclusive multi-tenant Commercial P&C Pre-Underwriting Risk Triage Copilot "
            "powered by Dual-Namespace ChromaDB RAG, LangChain (gemini-3.8-flash), and Pydantic v2."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(clients.router)
    app.include_router(admin.router)

    @app.get("/health", tags=["Health"])
    def health_check():
        vs = get_vector_store()
        return {
            "status": "ok",
            "model": settings.GEMINI_MODEL,
            "backup_model": settings.GROQ_MODEL,
            "embedding_model": settings.GEMINI_EMBEDDING_MODEL,
            "gemini_api_key_configured": settings.has_gemini_api_key,
            "groq_api_key_configured": settings.has_groq_api_key,
            "langsmith_tracing_enabled": settings.LANGSMITH_TRACING and settings.has_langsmith_api_key,
            "langsmith_project": settings.LANGSMITH_PROJECT,
            "global_clauses_count": vs.global_count(),
            "client_doc_chunks_count": vs.client_doc_count(),
        }

    return app


app = create_app()
