"""Structured-output LLM client with timeouts, telemetry, balanced JSON extraction & NVIDIA NIM fallback."""

from __future__ import annotations

import inspect
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Generic, TypeVar

from langchain_core.callbacks import UsageMetadataCallbackHandler
from langchain_core.messages import HumanMessage, SystemMessage
from langsmith import traceable
from pydantic import BaseModel

from app.config import configure_langsmith, get_settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# Approximate per-1M token USD pricing where documented; None when unknown
_MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {}

_THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)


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


def _strip_thinking_blocks(raw_text: str) -> str:
    """Remove `<think>...</think>` reasoning blocks if emitted by hybrid reasoning models."""
    cleaned = _THINK_BLOCK_RE.sub("", raw_text)
    # Handle truncated unclosed <think> prefix before JSON if present
    lower = cleaned.lower()
    if "<think>" in lower and "</think>" not in lower:
        brace_idx = cleaned.find("{")
        if brace_idx != -1:
            cleaned = cleaned[brace_idx:]
    return cleaned.strip()


def _extract_json_object(raw_text: str) -> str:
    """Extract the first complete balanced JSON object from LLM text output."""
    text = _strip_thinking_blocks(raw_text)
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


def _compute_cost(in_tok: int | None, out_tok: int | None, model: str) -> float | None:
    if in_tok is not None and out_tok is not None and model in _MODEL_PRICING_PER_1M:
        in_rate, out_rate = _MODEL_PRICING_PER_1M[model]
        return round((in_tok * in_rate + out_tok * out_rate) / 1_000_000.0, 6)
    return None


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

    return in_tok, out_tok, _compute_cost(in_tok, out_tok, model)


def _extract_callback_usage(
    handler: UsageMetadataCallbackHandler, model: str
) -> tuple[int | None, int | None, float | None]:
    usage_map = getattr(handler, "usage_metadata", None) or {}
    if not isinstance(usage_map, dict) or not usage_map:
        return None, None, None
    in_total = 0
    out_total = 0
    found = False
    for entry in usage_map.values():
        if isinstance(entry, dict):
            in_val = entry.get("input_tokens")
            out_val = entry.get("output_tokens")
            if in_val is not None or out_val is not None:
                in_total += int(in_val or 0)
                out_total += int(out_val or 0)
                found = True
    if not found:
        return None, None, None
    return in_total, out_total, _compute_cost(in_total, out_total, model)


def _invoke_with_optional_callbacks(
    runnable: Any, messages: list[Any], callback_handler: UsageMetadataCallbackHandler
) -> Any:
    try:
        sig = inspect.signature(runnable.invoke)
        accepts_config = "config" in sig.parameters or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        )
    except (TypeError, ValueError):
        accepts_config = False

    if accepts_config:
        return runnable.invoke(messages, config={"callbacks": [callback_handler]})
    return runnable.invoke(messages)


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


def _invoke_nvidia_candidate(
    schema_cls: type[T],
    nvidia_llm: Any,
    model_name: str,
    system_prompt: str,
    user_prompt: str,
) -> tuple[T, int | None, int | None, float | None]:
    """Invoke a single NVIDIA NIM model using schema-grounded JSON output + Pydantic validation."""
    if not hasattr(nvidia_llm, "invoke") and hasattr(nvidia_llm, "with_structured_output"):
        messages = (
            [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]
            if system_prompt
            else [HumanMessage(content=user_prompt)]
        )
        usage_cb = UsageMetadataCallbackHandler()
        structured = nvidia_llm.with_structured_output(schema_cls)
        res = _invoke_with_optional_callbacks(structured, messages, usage_cb)
        if res is None:
            raise ValueError(f"NVIDIA structured output ({model_name}) returned None.")
        in_tok, out_tok, cost = _extract_callback_usage(usage_cb, model_name)
        return res, in_tok, out_tok, cost

    # Use direct chat completion + explicit JSON schema + balanced-brace extraction.
    # Avoids ChatNVIDIA.with_structured_output() sending `nvext.guided_json` which NIM
    # endpoints such as nvidia/nemotron-3-ultra-550b-a55b reject with HTTP 400.
    schema_json = json.dumps(schema_cls.model_json_schema(), indent=2)
    json_user_prompt = (
        f"{user_prompt}\n\n"
        "IMPORTANT: Respond ONLY with a single valid JSON object matching this exact JSON Schema "
        "(no markdown fences, no commentary):\n"
        f"{schema_json}"
    )
    json_messages = (
        [SystemMessage(content=system_prompt), HumanMessage(content=json_user_prompt)]
        if system_prompt
        else [HumanMessage(content=json_user_prompt)]
    )
    raw_msg = nvidia_llm.invoke(json_messages)
    content = raw_msg.content if hasattr(raw_msg, "content") else str(raw_msg)
    if isinstance(content, list):
        content = "".join(part.get("text", "") if isinstance(part, dict) else str(part) for part in content)
    parsed = schema_cls.model_validate_json(_extract_json_object(str(content)))
    in_tok, out_tok, cost = _extract_token_usage(raw_msg, model_name)
    return parsed, in_tok, out_tok, cost


@traceable(run_type="chain", name="llm_structured_with_fallback")
def invoke_structured_messages_with_fallback(
    schema_cls: type[T],
    system_prompt: str,
    user_prompt: str,
    llm_override: Any | None = None,
) -> LLMCallResult[T]:
    """Invoke primary NVIDIA NIM model with System/Human message separation, timeouts & NIM fallback."""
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

    if not settings.has_nvidia_api_key:
        raise RuntimeError("NVIDIA_API_KEY is not configured. Set NVIDIA_API_KEY in .env.")

    from langchain_nvidia_ai_endpoints import ChatNVIDIA

    candidates = [settings.NVIDIA_MODEL, *settings.nvidia_fallback_models_list]
    errors: list[str] = []
    last_exc: Exception | None = None

    for idx, model_name in enumerate(candidates):
        try:
            nvidia_llm = ChatNVIDIA(
                model=model_name,
                api_key=settings.NVIDIA_API_KEY,
                base_url=settings.NVIDIA_BASE_URL,
                temperature=0.0,
                max_completion_tokens=settings.NVIDIA_MAX_TOKENS,
                timeout=float(settings.LLM_TIMEOUT_SECONDS),
                model_kwargs={"chat_template_kwargs": {"enable_thinking": settings.NVIDIA_ENABLE_THINKING}},
            )
            parsed, in_tok, out_tok, cost = _invoke_nvidia_candidate(
                schema_cls=schema_cls,
                nvidia_llm=nvidia_llm,
                model_name=model_name,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
            )
            return LLMCallResult(
                parsed=parsed,
                provider="nvidia",
                model=model_name,
                prompt_version=settings.PROMPT_VERSION,
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                fallback_used=(idx > 0),
                input_tokens=in_tok,
                output_tokens=out_tok,
                estimated_cost_usd=cost,
            )
        except Exception as exc:
            last_exc = exc
            errors.append(f"{model_name}: {exc}")
            logger.warning("NVIDIA NIM LLM (%s) failed (%s). Trying next fallback.", model_name, exc)

    raise RuntimeError(
        f"All NVIDIA NIM models failed ({' | '.join(errors)})."
    ) from last_exc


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
