"""Application configuration anchored to repository root."""

import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    APP_NAME: str = "Omni Risk — Indian Commercial P&C Underwriting Copilot"
    APP_VERSION: str = "1.0.0"

    # Gemini Embeddings Configuration (kept strictly for vector embeddings)
    GEMINI_API_KEY: str = ""
    GEMINI_EMBEDDING_MODEL: str = "models/gemini-embedding-001"

    # NVIDIA NIM LLM Configuration (primary synthesis & PDF extraction; optional comma-separated fallbacks)
    NVIDIA_API_KEY: str = ""
    NVIDIA_MODEL: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    NVIDIA_FALLBACK_MODELS: str = ""
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_ENABLE_THINKING: bool = False
    NVIDIA_MAX_TOKENS: int = 4096
    LLM_TIMEOUT_SECONDS: int = 30
    ASSESSMENT_SLA_BUDGET_SECONDS: float = 18.0
    PROMPT_VERSION: str = "v2.0.0"

    # LangSmith Observability (Retrieval & Generation Tracing)
    LANGSMITH_TRACING: bool = True
    LANGSMITH_API_KEY: str = ""
    LANGSMITH_PROJECT: str = "omni-risk"
    LANGSMITH_ENDPOINT: str = "https://api.smith.langchain.com"

    # Environment & Security Controls
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    ENABLE_DEMO_SEED: bool = True
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: int = 10
    AUTH_RATE_LIMIT_WINDOW_SECONDS: int = 300
    AUTH_RATE_LIMIT_MAX_BUCKETS: int = 5000
    TRUST_PROXY_HEADERS: bool = False
    TRUSTED_PROXY_IPS: str = "127.0.0.1,::1"

    # JWT Auth Configuration
    JWT_SECRET_KEY: str = "dev-omni-risk-secret-change-in-production-32bytes"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 720

    # CORS (comma-separated origins for Render + Vercel + localhost/127.0.0.1 readiness)
    ALLOWED_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Upload & Document Limits
    MAX_UPLOAD_SIZE_BYTES: int = 10 * 1024 * 1024  # 10 MB default

    # Persistence Paths
    DATABASE_URL: str = "sqlite:///./omni_risk.db"
    CHROMA_PERSIST_DIR: str = "./chroma_data"

    # Default Demo Seed Accounts
    ADMIN_EMAIL: str = "admin@omnirisk.in"
    ADMIN_PASSWORD: str = "Admin@OmniRisk2026"
    UNDERWRITER_EMAIL: str = "priya.underwriter@omnirisk.in"
    UNDERWRITER_PASSWORD: str = "Priya@OmniRisk2026"

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def nvidia_fallback_models_list(self) -> list[str]:
        seen: set[str] = {self.NVIDIA_MODEL}
        models: list[str] = []
        for raw in self.NVIDIA_FALLBACK_MODELS.split(","):
            m = raw.strip()
            if m and m not in seen:
                seen.add(m)
                models.append(m)
        return models

    @property
    def allowed_origins_list(self) -> list[str]:
        origins = [
            o.strip().rstrip("/")
            for o in self.ALLOWED_ORIGINS.split(",")
            if o.strip() and o.strip() != "*"
        ]
        return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def trusted_proxy_ips_set(self) -> set[str]:
        return {ip.strip() for ip in self.TRUSTED_PROXY_IPS.split(",") if ip.strip()}

    @property
    def has_gemini_api_key(self) -> bool:
        key = (self.GEMINI_API_KEY or "").strip()
        return bool(key) and key != "your_google_ai_studio_api_key_here"

    @property
    def has_nvidia_api_key(self) -> bool:
        key = (self.NVIDIA_API_KEY or "").strip()
        return bool(key) and key != "your_nvidia_api_key_here"

    @property
    def has_langsmith_api_key(self) -> bool:
        key = (self.LANGSMITH_API_KEY or "").strip()
        return bool(key) and key != "your_langsmith_api_key_here"

    @property
    def resolved_database_url(self) -> str:
        prefix = "sqlite:///./"
        if self.DATABASE_URL.startswith(prefix):
            rel = self.DATABASE_URL[len(prefix):]
            return f"sqlite:///{(PROJECT_ROOT / rel).as_posix()}"
        return self.DATABASE_URL

    @property
    def chroma_dir_path(self) -> Path:
        p = Path(self.CHROMA_PERSIST_DIR)
        return p if p.is_absolute() else (PROJECT_ROOT / p).resolve()

    @property
    def manual_path(self) -> Path:
        return PROJECT_ROOT / "data" / "manuals" / "indian_commercial_pc_manual.md"

    @property
    def synthetic_clients_dir(self) -> Path:
        return PROJECT_ROOT / "data" / "synthetic_clients"

    @property
    def uploads_dir(self) -> Path:
        return PROJECT_ROOT / "data" / "uploads"

    def validate_security_config(self) -> None:
        """Fail fast in production when insecure defaults or bundled demo credentials are enabled."""
        weak_secrets = {
            "",
            "dev-omni-risk-secret-change-in-production-32bytes",
            "replace-with-a-strong-random-32-char-secret-key",
            "changeme",
            "secret",
        }
        secret = (self.JWT_SECRET_KEY or "").strip()
        is_weak_secret = len(secret) < 32 or secret in weak_secrets
        if self.ENVIRONMENT != "production":
            if is_weak_secret:
                logger.warning(
                    "SECURITY WARNING: Using default/weak JWT_SECRET_KEY in %s mode. "
                    "Rotate JWT_SECRET_KEY to a random >=32-char value before deploying to production.",
                    self.ENVIRONMENT,
                )
            return
        if is_weak_secret:
            raise RuntimeError(
                "SECURITY ERROR: Production startup blocked — JWT_SECRET_KEY must be a non-default secret >= 32 characters."
            )
        raw_origins = [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]
        if "*" in raw_origins:
            raise RuntimeError(
                "SECURITY ERROR: Production startup blocked — wildcard '*' is forbidden in ALLOWED_ORIGINS when allow_credentials=True."
            )
        if self.ENABLE_DEMO_SEED and (
            self.ADMIN_PASSWORD == "Admin@OmniRisk2026"
            or self.UNDERWRITER_PASSWORD == "Priya@OmniRisk2026"
        ):
            raise RuntimeError(
                "SECURITY ERROR: Production startup blocked — disable ENABLE_DEMO_SEED or change default demo passwords."
            )


@lru_cache
def get_settings() -> Settings:
    return Settings()


def configure_langsmith(settings: Settings | None = None) -> bool:
    """Sync LangSmith settings to process environment so langsmith/langchain auto-trace."""
    cfg = settings or get_settings()
    if cfg.LANGSMITH_TRACING and cfg.has_langsmith_api_key:
        os.environ["LANGSMITH_TRACING"] = "true"
        os.environ["LANGCHAIN_TRACING_V2"] = "true"
        os.environ["LANGSMITH_API_KEY"] = cfg.LANGSMITH_API_KEY.strip()
        os.environ["LANGSMITH_PROJECT"] = cfg.LANGSMITH_PROJECT.strip() or "omni-risk"
        os.environ["LANGSMITH_ENDPOINT"] = cfg.LANGSMITH_ENDPOINT.strip() or "https://api.smith.langchain.com"
        return True

    os.environ["LANGSMITH_TRACING"] = "false"
    os.environ["LANGCHAIN_TRACING_V2"] = "false"
    return False
