"""FastAPI entrypoint with Render-resilient startup lifespan hook & CORS configuration."""

from __future__ import annotations

import logging
import sys
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

# Ensure backend root is importable when launched as `uvicorn app.main:app` from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app.database as db_module
from app.config import configure_langsmith, get_settings
from app.routers import admin, auth, clients, leads, support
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
    settings.validate_security_config()
    langsmith_enabled = configure_langsmith(settings)
    logger.info("LangSmith tracing enabled=%s (project=%s)", langsmith_enabled, settings.LANGSMITH_PROJECT)
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description=(
            "India-exclusive multi-tenant Commercial P&C Pre-Underwriting Risk Triage Copilot "
            "powered by Dual-Namespace ChromaDB RAG, LangChain (nvidia/nemotron-3.5-lightning-30b-a3b), and Pydantic v2."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Total-Count", "X-Request-ID"],
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        req_id = getattr(request.state, "request_id", None)
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "detail": exc.detail,
                "error": {
                    "code": f"HTTP_{exc.status_code}",
                    "message": exc.detail if isinstance(exc.detail, str) else "Request error",
                    "request_id": req_id,
                },
            },
            headers={"X-Request-ID": req_id} if req_id else None,
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception):
        req_id = getattr(request.state, "request_id", None)
        logger.exception("Unhandled server exception (request_id=%s): %s", req_id, exc)
        return JSONResponse(
            status_code=500,
            content={
                "detail": "Internal server error.",
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "Internal server error.",
                    "request_id": req_id,
                },
            },
            headers={"X-Request-ID": req_id} if req_id else None,
        )

    app.include_router(auth.router)
    app.include_router(clients.router)
    app.include_router(admin.router)
    app.include_router(support.router)
    app.include_router(leads.router)

    @app.get("/health/live", tags=["Health"])
    def health_live():
        return {"status": "live"}

    @app.get("/health/ready", tags=["Health"])
    def health_ready():
        db_ok = False
        chroma_ok = False
        db = db_module.SessionLocal()
        try:
            db.execute(text("SELECT 1"))
            db_ok = True
        except Exception as exc:
            logger.error("Readiness DB check failed: %s", exc)
        finally:
            db.close()

        try:
            vs = get_vector_store()
            _ = vs.global_count()
            chroma_ok = True
        except Exception as exc:
            logger.error("Readiness ChromaDB check failed: %s", exc)

        ready = db_ok and chroma_ok
        payload = {"status": "ready" if ready else "degraded", "database": db_ok, "vector_store": chroma_ok}
        return JSONResponse(status_code=200 if ready else 503, content=payload)

    @app.get("/health", tags=["Health"])
    def health_check():
        vs = get_vector_store()
        fallback_models = settings.nvidia_fallback_models_list
        return {
            "status": "ok",
            "model": settings.NVIDIA_MODEL,
            "backup_model": fallback_models[0] if fallback_models else None,
            "fallback_models": fallback_models,
            "embedding_model": settings.GEMINI_EMBEDDING_MODEL,
            "nvidia_api_key_configured": settings.has_nvidia_api_key,
            "gemini_api_key_configured": settings.has_gemini_api_key,
            "langsmith_tracing_enabled": settings.LANGSMITH_TRACING and settings.has_langsmith_api_key,
            "langsmith_project": settings.LANGSMITH_PROJECT,
            "global_clauses_count": vs.global_count(),
            "client_doc_chunks_count": vs.client_doc_count(),
        }

    return app


app = create_app()
