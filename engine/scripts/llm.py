"""Stage 3 – Provider-agnostic LLM wrapper (default: gemini via google-genai).

Reads LLM_PROVIDER, SCORING_MODEL, DIGEST_MODEL, and GEMINI_API_KEY from env / .env.
Default models: gemini-4-hydrogen (fallback chain: gemini-3.8-flash -> gemini-3.7-flash
-> gemini-3.6-flash -> gemini-3.5-flash; never silently downgrades to flash-lite unless
allow_lite_fallback=True is explicitly requested).

Never prints or logs API keys.
"""

import json
import os
import random
import re
import time
from collections import Counter
from pathlib import Path
from typing import Type, TypeVar

import requests
from dotenv import load_dotenv
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(PROJECT_ROOT / ".env", override=False)

DEFAULT_PROVIDER = "gemini"
DEFAULT_SCORING_MODEL = "gemini-3.5-flash-lite"
DEFAULT_DIGEST_MODEL = "gemini-3.5-flash-lite"

# Ordered by capability among active, non-deprecated non-lite Gemini models (verified Nov 2026).
FALLBACK_CHAIN = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
]

LITE_FALLBACK_CHAIN = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemma-4-26b-a4b-it",
    "gemma-4-31b-it",
]

GROQ_FALLBACK_MODELS = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
]

EXCLUDED_MODEL_SUBSTRINGS = (
    "image",
    "banana",
    "omni",
    "embedding",
    "tts",
    "live",
    "lite",
    "1.5",
    "2.0",
    "2.5",
)

T = TypeVar("T", bound=BaseModel)


def get_provider() -> str:
    return (os.getenv("LLM_PROVIDER") or DEFAULT_PROVIDER).strip().lower()


def get_scoring_model() -> str:
    return (os.getenv("SCORING_MODEL") or DEFAULT_SCORING_MODEL).strip()


def get_digest_model() -> str:
    return (os.getenv("DIGEST_MODEL") or DEFAULT_DIGEST_MODEL).strip()


def _is_daily_or_zero_quota(msg: str) -> bool:
    """True if a 429 error is limit=0 or daily RPD exhaustion (won't recover in seconds)."""
    return (
        "limit: 0" in msg
        or "RequestsPerDay" in msg
        or "requests per day" in msg.lower()
        or "PerDay" in msg
    )


def _extract_retry_delay_seconds(msg: str) -> float | None:
    """Parse Google API retryDelay (e.g. 'retryDelay': '15s' or 'Please retry in 12.3s')."""
    m = re.search(r"retryDelay['\"]?\s*:\s*['\"]?(\d+(?:\.\d+)?)s", msg)
    if m:
        return float(m.group(1))
    m2 = re.search(r"Please retry in (\d+(?:\.\d+)?)s", msg)
    if m2:
        return float(m2.group(1))
    return None


class LLMClient:
    """Thin wrapper around the configured LLM provider (default: google-genai)."""

    def __init__(self, provider: str | None = None, allow_lite_fallback: bool = True):
        self.provider = (provider or get_provider()).lower()
        self.allow_lite_fallback = allow_lite_fallback
        if self.provider != "gemini":
            raise ValueError(
                f"Unsupported LLM_PROVIDER: {self.provider!r} (only 'gemini' is configured)"
            )

        api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        if not api_key:
            raise RuntimeError(
                "GEMINI_API_KEY is not set in environment or .env; cannot call Gemini API."
            )
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=90_000,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
        self._resolved_models: dict[str, str] = {}
        self._exhausted_models: set[str] = set()
        self.model_call_counts: Counter[str] = Counter()
        self.token_usage: dict[str, int] = {
            "calls": 0,
            "prompt_tokens": 0,
            "output_tokens": 0,
            "thinking_tokens": 0,
        }

    def _record_gemini_usage(self, resp) -> None:
        self.token_usage["calls"] += 1
        meta = getattr(resp, "usage_metadata", None)
        if not meta:
            return
        self.token_usage["prompt_tokens"] += int(getattr(meta, "prompt_token_count", 0) or 0)
        self.token_usage["output_tokens"] += int(getattr(meta, "candidates_token_count", 0) or 0)
        self.token_usage["thinking_tokens"] += int(getattr(meta, "thoughts_token_count", 0) or 0)

    def _record_groq_usage(self, usage_dict: dict | None) -> None:
        self.token_usage["calls"] += 1
        if not isinstance(usage_dict, dict):
            return
        self.token_usage["prompt_tokens"] += int(usage_dict.get("prompt_tokens") or 0)
        self.token_usage["output_tokens"] += int(usage_dict.get("completion_tokens") or 0)

    def format_usage_summary(self) -> str:
        u = self.token_usage
        total = u["prompt_tokens"] + u["output_tokens"] + u["thinking_tokens"]
        models_str = ", ".join(f"{k}x{v}" for k, v in self.model_call_counts.most_common()) or "none"
        return (
            f"calls={u['calls']} | prompt={u['prompt_tokens']:,} | output={u['output_tokens']:,} | "
            f"thinking={u['thinking_tokens']:,} | total={total:,} | models=[{models_str}]"
        )

    @staticmethod
    def _compact_schema_json(schema: Type[BaseModel]) -> str:
        """Strip verbose Pydantic 'title' metadata and whitespace for smaller Groq/Gemma prompts."""
        def _strip(node):
            if isinstance(node, dict):
                return {k: _strip(v) for k, v in node.items() if k != "title"}
            if isinstance(node, list):
                return [_strip(x) for x in node]
            return node

        return json.dumps(_strip(schema.model_json_schema()), separators=(",", ":"))

    def list_available_models(self) -> list[str]:
        """Return Gemini model IDs that support generateContent."""
        out = []
        for m in self._client.models.list():
            name = getattr(m, "name", "")
            short = name.removeprefix("models/")
            actions = (
                getattr(m, "supported_actions", None)
                or getattr(m, "supported_generation_methods", None)
                or []
            )
            if "gemini" in short.lower() and (not actions or "generateContent" in actions):
                out.append(short)
        return out

    def _next_fallback(
        self,
        current: str,
        tried: set[str],
        include_lite: bool = False,
    ) -> str | None:
        skip = tried | self._exhausted_models | {current}
        if include_lite and self.allow_lite_fallback and current in LITE_FALLBACK_CHAIN:
            chain = list(LITE_FALLBACK_CHAIN) + list(FALLBACK_CHAIN)
        else:
            chain = list(FALLBACK_CHAIN)
            if include_lite and self.allow_lite_fallback:
                chain.extend(LITE_FALLBACK_CHAIN)
        for cand in chain:
            if cand not in skip:
                return cand
        avail = self.list_available_models()
        excluded = (
            tuple(x for x in EXCLUDED_MODEL_SUBSTRINGS if x != "lite")
            if (include_lite and self.allow_lite_fallback)
            else EXCLUDED_MODEL_SUBSTRINGS
        )
        for cand in reversed(avail):
            low = cand.lower()
            if cand not in skip and not any(x in low for x in excluded):
                return cand
        return None

    def _call_with_retry(
        self,
        fn,
        model_id: str,
        max_retries: int = 4,
        base_delay: float = 3.0,
        max_primary_rounds: int = 2,
    ):
        active_model = self._resolved_models.get(model_id, model_id)
        if active_model in self._exhausted_models:
            nxt = self._next_fallback(
                active_model,
                set(),
                include_lite=(model_id in LITE_FALLBACK_CHAIN),
            )
            if nxt:
                active_model = nxt
        tried = {active_model}
        transiently_failed: set[str] = set()
        attempts_on_current = 0
        round_num = 1
        in_emergency_lite = active_model in LITE_FALLBACK_CHAIN

        def _try_next_or_new_round(curr_model: str, label: str) -> str | None:
            nonlocal tried, transiently_failed, attempts_on_current, round_num, in_emergency_lite
            nxt = self._next_fallback(curr_model, tried, include_lite=in_emergency_lite)
            if nxt:
                print(f"[MODEL FALLBACK] '{curr_model}' {label}; falling back -> '{nxt}'")
                tried.add(nxt)
                attempts_on_current = 0
                return nxt
            # Primary Flash chain exhausted for this round: retry a fresh round after cool-down
            # before ever touching emergency flash-lite fallback.
            recoverable = transiently_failed - self._exhausted_models
            if not in_emergency_lite and recoverable and round_num < max_primary_rounds:
                round_num += 1
                cooldown = 12.0 + random.uniform(1.0, 3.0)
                print(
                    f"[ROUND {round_num}/{max_primary_rounds}] All primary Flash models hit transient overload; "
                    f"cooling down {cooldown:.1f}s before retrying Flash chain..."
                )
                time.sleep(cooldown)
                tried = set()
                transiently_failed = set()
                attempts_on_current = 0
                fresh = (
                    model_id
                    if model_id not in self._exhausted_models
                    else self._next_fallback(model_id, set(), include_lite=False)
                )
                if fresh:
                    tried.add(fresh)
                    return fresh
            # Emergency last resort: after 2 full primary Flash rounds fail, step down to
            # flash-lite so morning delivery still succeeds during a Google Flash outage.
            if not in_emergency_lite and self.allow_lite_fallback:
                in_emergency_lite = True
                attempts_on_current = 0
                lite_nxt = self._next_fallback(curr_model, tried, include_lite=True)
                if lite_nxt:
                    print(
                        f"[EMERGENCY FALLBACK] All primary Flash models unavailable after {round_num} round(s); "
                        f"falling back -> '{lite_nxt}'"
                    )
                    tried.add(lite_nxt)
                    return lite_nxt
            return None

        while True:
            try:
                res = fn(active_model)
                self._resolved_models[model_id] = active_model
                self.model_call_counts[active_model] += 1
                return res, active_model
            except genai_errors.APIError as e:
                code = getattr(e, "code", None)
                msg = str(e)
                attempts_on_current += 1

                if code == 404 or "NOT_FOUND" in msg:
                    self._exhausted_models.add(active_model)
                    avail = self.list_available_models()
                    print(
                        f"[MODEL 404] '{active_model}' returned 404. "
                        f"Available ({len(avail)}): {', '.join(avail)}"
                    )
                    nxt = _try_next_or_new_round(active_model, "returned 404")
                    if nxt:
                        active_model = nxt
                        continue
                    raise RuntimeError(
                        f"Model '{active_model}' returned 404 and no fallback found"
                    ) from None

                # Free-tier limit=0 or daily RPD quota exhausted -> immediately mark exhausted & step down
                if code == 429 and _is_daily_or_zero_quota(msg):
                    self._exhausted_models.add(active_model)
                    reason = "limit=0" if "limit: 0" in msg else "daily RPD quota exhausted"
                    print(f"[MODEL QUOTA] '{active_model}' {reason} on current tier.")
                    nxt = _try_next_or_new_round(active_model, reason)
                    if nxt:
                        active_model = nxt
                        continue
                    raise RuntimeError(
                        f"Quota exhausted for '{active_model}' and no fallback available"
                    ) from None

                retryable = (
                    code in (429, 500, 502, 503, 504)
                    or "429" in msg
                    or "RESOURCE_EXHAUSTED" in msg
                    or "DEADLINE_EXCEEDED" in msg
                    or "UNAVAILABLE" in msg
                )
                if not retryable:
                    raise RuntimeError(f"Gemini API error (code={code}): {msg[:240]}") from None

                # Fail over quickly on 5xx server overload so a transient Gemini 503 never stalls
                # a morning dispatch for minutes (especially when GROQ_API_KEY failover is armed).
                if code in (500, 502, 503, 504):
                    has_groq = bool(os.getenv("GROQ_API_KEY", "").strip())
                    eff_max_retries = 1 if has_groq else (2 if (in_emergency_lite or "lite" in active_model) else 1)
                else:
                    eff_max_retries = max_retries
                if attempts_on_current <= eff_max_retries:
                    api_delay = _extract_retry_delay_seconds(msg) if code == 429 else None
                    if api_delay is not None and api_delay <= 65:
                        sleep_s = api_delay + random.uniform(0.5, 1.5)
                    else:
                        sleep_s = min(30.0, base_delay * (2 ** (attempts_on_current - 1))) + random.uniform(0.3, 1.2)
                    print(
                        f"[RETRY] '{active_model}' code={code} "
                        f"(attempt {attempts_on_current}/{eff_max_retries}); sleeping {sleep_s:.1f}s..."
                    )
                    time.sleep(sleep_s)
                    continue

                transiently_failed.add(active_model)
                nxt = _try_next_or_new_round(active_model, f"unavailable (code={code})")
                if nxt:
                    active_model = nxt
                    continue
                raise RuntimeError(
                    f"Gemini API error (code={code}) across tried models {sorted(tried)}"
                ) from None
            except Exception as e:
                msg = str(e)
                attempts_on_current += 1
                transient = any(
                    tok in msg.lower()
                    for tok in (
                        "429", "503", "504", "timeout", "timed out", "empty response",
                        "disconnected", "connection", "reset", "protocol", "eof", "broken pipe",
                    )
                )
                if transient and attempts_on_current <= max_retries:
                    sleep_s = min(30.0, base_delay * (2 ** (attempts_on_current - 1))) + random.uniform(0.3, 1.2)
                    print(f"[RETRY] transient error on '{active_model}': {msg[:120]}; sleeping {sleep_s:.1f}s...")
                    time.sleep(sleep_s)
                    continue
                if transient:
                    transiently_failed.add(active_model)
                    nxt = _try_next_or_new_round(active_model, "transient failure")
                    if nxt:
                        active_model = nxt
                        continue
                raise

    def _build_config(
        self,
        *,
        temperature: float,
        system_instruction: str | None,
        response_mime_type: str | None = None,
        response_schema: Type[BaseModel] | None = None,
        thinking_level: str | None = None,
    ) -> types.GenerateContentConfig:
        kwargs: dict = {
            "temperature": temperature,
            "system_instruction": system_instruction,
        }
        if response_mime_type:
            kwargs["response_mime_type"] = response_mime_type
        if response_schema is not None:
            kwargs["response_schema"] = response_schema
        if thinking_level:
            kwargs["thinking_config"] = types.ThinkingConfig(thinking_level=thinking_level)
        return types.GenerateContentConfig(**kwargs)

    def _extract_json_block(self, raw_text: str) -> str:
        text = raw_text.strip()
        if text.startswith("```"):
            m = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, re.IGNORECASE)
            if m:
                text = m.group(1).strip()
        # If model emitted reasoning before the JSON object, slice outermost { ... }
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            return text[start : end + 1]
        return text

    def _complete_json_via_groq(
        self,
        prompt: str,
        schema: Type[T],
        system_instruction: str | None = None,
        temperature: float = 0.1,
    ) -> tuple[T, str] | None:
        groq_key = (os.getenv("GROQ_API_KEY") or "").strip()
        if not groq_key:
            return None
        schema_json = self._compact_schema_json(schema)
        sys_msg = (
            (system_instruction or "")
            + "\n\nCRITICAL: Return ONLY a valid JSON object strictly matching this JSON Schema (no markdown fences, no commentary):\n"
            + schema_json
        ).strip()
        for g_model in GROQ_FALLBACK_MODELS:
            try:
                resp = requests.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {groq_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": g_model,
                        "temperature": temperature,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": sys_msg},
                            {"role": "user", "content": prompt},
                        ],
                    },
                    timeout=90,
                )
                if resp.status_code != 200:
                    print(f"[GROQ FALLBACK] '{g_model}' returned HTTP {resp.status_code}: {resp.text[:160]}")
                    continue
                data = resp.json()
                raw = (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
                if not raw:
                    continue
                parsed = schema.model_validate_json(self._extract_json_block(raw))
                self.model_call_counts[f"groq:{g_model}"] += 1
                self._record_groq_usage(data.get("usage"))
                print(f"[GROQ FALLBACK] Succeeded with groq:{g_model}")
                return parsed, f"groq:{g_model}"
            except Exception as err:
                print(f"[GROQ FALLBACK] '{g_model}' failed: {str(err)[:160]}")
        return None

    def complete_json(
        self,
        prompt: str,
        schema: Type[T],
        model: str | None = None,
        system_instruction: str | None = None,
        temperature: float = 0.1,
        thinking_level: str | None = "LOW",
    ) -> tuple[T, str]:
        """Generate structured JSON validated against Pydantic `schema`. Returns (parsed, model_used)."""
        model_id = model or get_scoring_model()

        def _invoke(mid: str):
            is_gemma = mid.lower().startswith("gemma")
            if is_gemma:
                # Gemma models do not support response_schema / thinking_config reliably;
                # inline compact JSON schema directly into the prompt and parse JSON output.
                schema_hint = self._compact_schema_json(schema)
                full_prompt = (
                    (f"{system_instruction}\n\n" if system_instruction else "")
                    + f"{prompt}\n\n"
                    + "CRITICAL: Output ONLY a valid JSON object matching this exact JSON Schema (no markdown, no explanation):\n"
                    + schema_hint
                )
                cfg = self._build_config(
                    temperature=temperature,
                    system_instruction=None,
                    response_mime_type=None,
                    response_schema=None,
                    thinking_level=None,
                )
                resp = self._client.models.generate_content(
                    model=mid,
                    contents=full_prompt,
                    config=cfg,
                )
                self._record_gemini_usage(resp)
                raw_text = (resp.text or "").strip()
                if not raw_text:
                    raise RuntimeError(f"Empty response from model '{mid}'")
                return schema.model_validate_json(self._extract_json_block(raw_text))

            cfg = self._build_config(
                temperature=temperature,
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=schema,
                thinking_level=thinking_level,
            )
            try:
                resp = self._client.models.generate_content(
                    model=mid,
                    contents=prompt,
                    config=cfg,
                )
            except genai_errors.APIError as e:
                if thinking_level and getattr(e, "code", None) == 400 and "thinking" in str(e).lower():
                    cfg_plain = self._build_config(
                        temperature=temperature,
                        system_instruction=system_instruction,
                        response_mime_type="application/json",
                        response_schema=schema,
                        thinking_level=None,
                    )
                    resp = self._client.models.generate_content(
                        model=mid,
                        contents=prompt,
                        config=cfg_plain,
                    )
                else:
                    raise

            self._record_gemini_usage(resp)
            if getattr(resp, "parsed", None) is not None:
                return resp.parsed
            raw_text = (resp.text or "").strip()
            if not raw_text:
                raise RuntimeError(f"Empty response from model '{mid}'")
            return schema.model_validate_json(self._extract_json_block(raw_text))

        try:
            return self._call_with_retry(_invoke, model_id)
        except Exception as primary_err:
            groq_res = self._complete_json_via_groq(
                prompt,
                schema,
                system_instruction=system_instruction,
                temperature=temperature,
            )
            if groq_res is not None:
                return groq_res
            raise primary_err

    def complete_text(
        self,
        prompt: str,
        model: str | None = None,
        system_instruction: str | None = None,
        temperature: float = 0.3,
        thinking_level: str | None = None,
    ) -> tuple[str, str]:
        """Generate plain text / HTML using the digest model. Returns (text, model_used)."""
        model_id = model or get_digest_model()

        def _invoke(mid: str):
            cfg = self._build_config(
                temperature=temperature,
                system_instruction=system_instruction,
                thinking_level=thinking_level,
            )
            try:
                resp = self._client.models.generate_content(
                    model=mid,
                    contents=prompt,
                    config=cfg,
                )
            except genai_errors.APIError as e:
                if thinking_level and getattr(e, "code", None) == 400 and "thinking" in str(e).lower():
                    cfg_plain = self._build_config(
                        temperature=temperature,
                        system_instruction=system_instruction,
                        thinking_level=None,
                    )
                    resp = self._client.models.generate_content(
                        model=mid,
                        contents=prompt,
                        config=cfg_plain,
                    )
                else:
                    raise
            raw_text = (resp.text or "").strip()
            if not raw_text:
                raise RuntimeError(f"Empty response from model '{mid}'")
            return raw_text

        return self._call_with_retry(_invoke, model_id)
