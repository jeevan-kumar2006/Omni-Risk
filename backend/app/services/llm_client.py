"""Shared structured-output LLM client with primary Gemini Flash & backup Groq (openai/gpt-oss-20b) fallback."""

from __future__ import annotations

import json
import logging
import re
from typing import Any, TypeVar

from langsmith import traceable
from pydantic import BaseModel

from app.config import configure_langsmith, get_settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


def _extract_json_object(raw_text: str) -> str:
    text = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start : end + 1]
    return text


@traceable(run_type="chain", name="llm_structured_with_fallback")
def invoke_structured_with_fallback(
    schema_cls: type[T],
    prompt: str,
    llm_override: Any | None = None,
) -> T:
    """Invoke primary Gemini Flash model with automatic fallback to Groq (`openai/gpt-oss-20b`)."""
    if llm_override is not None:
        return llm_override.with_structured_output(schema_cls).invoke(prompt)

    settings = get_settings()
    configure_langsmith(settings)
    gemini_error: Exception | None = None

    if settings.has_gemini_api_key:
        from langchain_google_genai import ChatGoogleGenerativeAI

        gemini_candidates = [settings.GEMINI_MODEL, *settings.gemini_fallback_models_list]
        for model_name in gemini_candidates:
            try:
                gemini_llm = ChatGoogleGenerativeAI(
                    model=model_name,
                    google_api_key=settings.GEMINI_API_KEY,
                    temperature=0.0,
                    max_retries=2,
                )
                return gemini_llm.with_structured_output(schema_cls).invoke(prompt)
            except Exception as exc:
                gemini_error = exc
                logger.warning(
                    "Gemini LLM (%s) failed (%s). Trying next fallback.",
                    model_name,
                    exc,
                )

    if settings.has_groq_api_key:
        try:
            from langchain_groq import ChatGroq

            groq_llm = ChatGroq(
                model=settings.GROQ_MODEL,
                api_key=settings.GROQ_API_KEY,
                temperature=0.0,
                max_tokens=8192,
                reasoning_effort="low",
                max_retries=1,
            )
            schema_json = json.dumps(schema_cls.model_json_schema(), indent=2)
            groq_prompt = (
                f"{prompt}\n\n"
                "IMPORTANT: Respond ONLY with a single valid JSON object matching this exact JSON Schema "
                "(no markdown fences, no commentary):\n"
                f"{schema_json}"
            )
            raw_msg = groq_llm.invoke(groq_prompt)
            content = raw_msg.content if hasattr(raw_msg, "content") else str(raw_msg)
            if isinstance(content, list):
                content = "".join(part.get("text", "") if isinstance(part, dict) else str(part) for part in content)
            return schema_cls.model_validate_json(_extract_json_object(str(content)))
        except Exception as groq_exc:
            if gemini_error is not None:
                raise RuntimeError(
                    f"Both primary Gemini ({settings.GEMINI_MODEL}) and backup Groq ({settings.GROQ_MODEL}) failed. "
                    f"Gemini error: {gemini_error} | Groq error: {groq_exc}"
                ) from groq_exc
            raise RuntimeError(f"Backup Groq ({settings.GROQ_MODEL}) failed: {groq_exc}") from groq_exc

    if gemini_error is not None:
        raise RuntimeError(
            f"Primary Gemini ({settings.GEMINI_MODEL}) failed ({gemini_error}) and GROQ_API_KEY is not configured for fallback."
        ) from gemini_error

    raise RuntimeError(
        "Neither GEMINI_API_KEY nor GROQ_API_KEY is configured. Set GEMINI_API_KEY (and optional backup GROQ_API_KEY) in .env."
    )
