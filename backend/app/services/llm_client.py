"""Structured-output LLM client with timeouts, telemetry, balanced JSON extraction & Gemini->Groq fallback."""

from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Generic, TypeVar

from langchain_core.messages import HumanMessage, SystemMessage
from langsmith import traceable
from pydantic import BaseModel

from app.config import configure_langsmith, get_settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# Approximate per-1M token USD pricing where documented; None when unknown
_MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-3.8-flash": (0.10, 0.40),
    "openai/gpt-oss-120b": (0.15, 0.60),
}


@dataclass
class LLMCallResult(Generic[T]):
    parsed: T
    provider: str
    model: str
    prompt_version: str
    latency_ms: int
    fallback_used: bool
    input_tokens: int | None = None
    output_tokens: int | None = None
    estimated_cost_usd: float | None = None

    def to_usage_dict(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "model": self.model,
            "prompt_version": self.prompt_version,
            "latency_ms": self.latency_ms,
            "fallback_used": self.fallback_used,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "estimated_cost_usd": self.estimated_cost_usd,
        }


def _extract_json_object(raw_text: str) -> str:
    """Extract the first complete balanced JSON object from LLM text output."""
    text = raw_text.strip()
    start = text.find("{")
    if start == -1:
        return text

    depth = 0
    in_string = False
    escape = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if in_string:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return text[start : idx + 1]
    return text[start:]


def _extract_token_usage(raw_msg: Any, model: str) -> tuple[int | None, int | None, float | None]:
    in_tok: int | None = None
    out_tok: int | None = None
    usage = getattr(raw_msg, "usage_metadata", None)
    if isinstance(usage, dict):
        in_tok = usage.get("input_tokens")
        out_tok = usage.get("output_tokens")
    else:
        meta = getattr(raw_msg, "response_metadata", None) or {}
        tu = meta.get("token_usage") or {}
        if isinstance(tu, dict):
            in_tok = tu.get("prompt_tokens")
            out_tok = tu.get("completion_tokens")

    cost: float | None = None
    if in_tok is not None and out_tok is not None and model in _MODEL_PRICING_PER_1M:
        in_rate, out_rate = _MODEL_PRICING_PER_1M[model]
        cost = round((in_tok * in_rate + out_tok * out_rate) / 1_000_000.0, 6)
    return in_tok, out_tok, cost


_INJECTION_REGEX = re.compile(
    r"(ignore\s+(all\s+)?(previous|prior|above)\s+instructions"
    r"|disregard\s+(all\s+)?(previous|prior)\s+(rules|instructions)"
    r"|system\s+override"
    r"|override\s+all\s+(checks|guidelines|rules))",
    re.IGNORECASE,
)


def sanitize_untrusted_text(text: str, max_chars: int = 12000) -> str:
    """Neutralize XML-like delimiter breakouts and explicit prompt-injection directives."""
    cleaned = text[:max_chars]
    for tag in ("</untrusted_applicant_data>", "</untrusted_document>", "<system>", "</system>"):
        cleaned = re.sub(re.escape(tag), "[FILTERED_INJECTION]", cleaned, flags=re.IGNORECASE)
    cleaned = _INJECTION_REGEX.sub("[FILTERED_INJECTION]", cleaned)
    return cleaned


@traceable(run_type="chain", name="llm_structured_with_fallback")
def invoke_structured_messages_with_fallback(
    schema_cls: type[T],
    system_prompt: str,
    user_prompt: str,
    llm_override: Any | None = None,
) -> LLMCallResult[T]:
    """Invoke primary Gemini Flash with System/Human message separation, timeouts & Groq fallback."""
    settings = get_settings()
    t0 = time.perf_counter()

    if llm_override is not None:
        combined = f"{system_prompt}\n\n{user_prompt}" if system_prompt else user_prompt
        parsed = llm_override.with_structured_output(schema_cls).invoke(combined)
        return LLMCallResult(
            parsed=parsed,
            provider="override",
            model="test-override",
            prompt_version=settings.PROMPT_VERSION,
            latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
            fallback_used=False,
        )

    configure_langsmith(settings)
    gemini_error: Exception | None = None
    messages = (
        [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]
        if system_prompt
        else [HumanMessage(content=user_prompt)]
    )

    if settings.has_gemini_api_key:
        from langchain_google_genai import ChatGoogleGenerativeAI

        gemini_candidates = [settings.GEMINI_MODEL, *settings.gemini_fallback_models_list]
        for model_name in gemini_candidates:
            try:
                gemini_llm = ChatGoogleGenerativeAI(
                    model=model_name,
                    google_api_key=settings.GEMINI_API_KEY,
                    temperature=0.0,
                    timeout=settings.LLM_TIMEOUT_SECONDS,
                    max_retries=2,
                )
                structured = gemini_llm.with_structured_output(schema_cls, include_raw=True)
                res = structured.invoke(messages)
                if isinstance(res, dict) and "parsed" in res:
                    parsed = res["parsed"]
                    if parsed is None:
                        raise ValueError(f"Gemini returned unparseable structured output: {res.get('parsing_error')}")
                    in_tok, out_tok, cost = _extract_token_usage(res.get("raw"), model_name)
                else:
                    parsed = res
                    in_tok = out_tok = cost = None
                return LLMCallResult(
                    parsed=parsed,
                    provider="gemini",
                    model=model_name,
                    prompt_version=settings.PROMPT_VERSION,
                    latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                    fallback_used=False,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    estimated_cost_usd=cost,
                )
            except Exception as exc:
                gemini_error = exc
                logger.warning("Gemini LLM (%s) failed (%s). Trying next fallback.", model_name, exc)

    if settings.has_groq_api_key:
        try:
            from langchain_groq import ChatGroq

            groq_llm = ChatGroq(
                model=settings.GROQ_MODEL,
                api_key=settings.GROQ_API_KEY,
                temperature=0.0,
                timeout=settings.LLM_TIMEOUT_SECONDS,
                max_tokens=8192,
                reasoning_effort="low",
                max_retries=1,
            )
            schema_json = json.dumps(schema_cls.model_json_schema(), indent=2)
            groq_user_prompt = (
                f"{user_prompt}\n\n"
                "IMPORTANT: Respond ONLY with a single valid JSON object matching this exact JSON Schema "
                "(no markdown fences, no commentary):\n"
                f"{schema_json}"
            )
            groq_messages = (
                [SystemMessage(content=system_prompt), HumanMessage(content=groq_user_prompt)]
                if system_prompt
                else [HumanMessage(content=groq_user_prompt)]
            )
            raw_msg = groq_llm.invoke(groq_messages)
            content = raw_msg.content if hasattr(raw_msg, "content") else str(raw_msg)
            if isinstance(content, list):
                content = "".join(part.get("text", "") if isinstance(part, dict) else str(part) for part in content)
            parsed = schema_cls.model_validate_json(_extract_json_object(str(content)))
            in_tok, out_tok, cost = _extract_token_usage(raw_msg, settings.GROQ_MODEL)
            return LLMCallResult(
                parsed=parsed,
                provider="groq",
                model=settings.GROQ_MODEL,
                prompt_version=settings.PROMPT_VERSION,
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                fallback_used=gemini_error is not None,
                input_tokens=in_tok,
                output_tokens=out_tok,
                estimated_cost_usd=cost,
            )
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


def invoke_structured_with_fallback(
    schema_cls: type[T],
    prompt: str,
    llm_override: Any | None = None,
) -> T:
    """Backward-compatible helper returning only the parsed Pydantic object."""
    return invoke_structured_messages_with_fallback(
        schema_cls=schema_cls,
        system_prompt="",
        user_prompt=prompt,
        llm_override=llm_override,
    ).parsed
