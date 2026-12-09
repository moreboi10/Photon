"""Gemini AI service for PHOTON using google-genai with automatic model fallback."""

from __future__ import annotations

import io
import json
import logging
import os
import time
from pathlib import Path
from typing import Any, TypeVar

from dotenv import load_dotenv
from fastapi import HTTPException, status
from google import genai
from google.genai import types
from PIL import Image, ImageOps
from pydantic import BaseModel

from schemas import (
    LiveGuidanceResponse,
    PhotoAnalysisResponse,
    RefinedPhotoResponse,
)

logger = logging.getLogger("photon.ai_service")

MODEL_CHAIN = [
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
]
GEMINI_MODEL = MODEL_CHAIN[0]
_FALLBACK_TRIGGERS = ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404")

_T = TypeVar("_T", bound=BaseModel)

_env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=_env_path)


def _require_genai_client() -> genai.Client:
    """Return an initialized google-genai Client or raise HTTP 502 if unconfigured."""
    load_dotenv(dotenv_path=_env_path)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="GEMINI_API_KEY is missing in backend/.env.",
        )
    return genai.Client(api_key=api_key)


def compress_image(image_bytes: bytes, max_dimension: int, quality: int = 85) -> bytes:
    """Resize image proportionally to max_dimension and encode as RGB JPEG."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        img.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        img.save(output, format="JPEG", quality=quality, optimize=True)
        return output.getvalue()


def _parse_structured_response(response: Any, model_cls: type[_T]) -> tuple[_T, str]:
    """Extract a validated Pydantic model and raw preview string from a google-genai response."""
    raw_text = getattr(response, "text", None) or ""
    parsed = getattr(response, "parsed", None)

    if isinstance(parsed, model_cls):
        preview = raw_text or parsed.model_dump_json()
        return parsed, preview
    if isinstance(parsed, dict):
        validated = model_cls.model_validate(parsed)
        preview = raw_text or validated.model_dump_json()
        return validated, preview

    if not raw_text.strip():
        raise ValueError("Gemini returned an empty response body.")

    validated = model_cls.model_validate_json(raw_text)
    return validated, raw_text


def call_gemini_with_fallback(
    contents: Any,
    config: types.GenerateContentConfig,
) -> tuple[Any, str]:
    """Try each model in MODEL_CHAIN on 503/UNAVAILABLE/429/404; raise HTTP 502 if all fail."""
    client = _require_genai_client()
    last_exc: Exception | None = None

    for index, model_name in enumerate(MODEL_CHAIN):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
            return response, model_name
        except Exception as exc:
            last_exc = exc
            err_upper = str(exc).upper()
            is_retriable = any(token in err_upper for token in _FALLBACK_TRIGGERS)
            if is_retriable and index < len(MODEL_CHAIN) - 1:
                logger.warning(f"Model {model_name} unavailable, falling back...")
                time.sleep(0.4)
                continue
            if index < len(MODEL_CHAIN) - 1 and not is_retriable:
                break

    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"All Gemini models failed ({MODEL_CHAIN}): {last_exc}",
    )


def _call_gemini_structured(
    fn_name: str,
    contents: Any,
    schema_cls: type[_T],
    temperature: float,
) -> _T:
    """Execute a structured Gemini call with fallback, logging latency and response preview."""
    started = time.perf_counter()
    config = types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=schema_cls,
        temperature=temperature,
    )

    try:
        response, model_used = call_gemini_with_fallback(contents=contents, config=config)
        parsed, preview = _parse_structured_response(response, schema_cls)
    except HTTPException:
        raise
    except Exception as exc:
        latency_ms = (time.perf_counter() - started) * 1000
        logger.error("[%s] failed after %.0fms: %s", fn_name, latency_ms, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini API call failed in {fn_name}: {exc}",
        ) from exc

    latency_ms = (time.perf_counter() - started) * 1000
    snippet = preview.replace("\n", " ")[:120]
    logger.info(
        "[%s] model=%s latency=%.0fms response=%s",
        fn_name,
        model_used,
        latency_ms,
        snippet,
    )
    return parsed


# ---------------------------------------------------------------------------
# Public AI Functions
# ---------------------------------------------------------------------------


def analyse_photo(image_bytes: bytes, goal: str = "recreate") -> PhotoAnalysisResponse:
    """Analyse an uploaded photo (compressed to max 1024px) and return structured guidance."""
    compressed = compress_image(image_bytes, max_dimension=1024, quality=85)
    prompt = (
        "Speak like a friendly photographer giving quick tips to a beginner. "
        "Use simple, everyday words—no camera jargon (no ISO, f-stop, focal length, or Kelvin). "
        "Keep every single field to 1 short, punchy sentence (maximum 12 words per tip).\n\n"
        f"Analyse this photo for the goal: '{goal}'. "
        "Reference what you actually see in the image (clothing, background, light direction, pose, crop) "
        "and provide 3 simple, distinct alternativeStyles tailored to this scene."
    )
    return _call_gemini_structured(
        fn_name="analyse_photo",
        contents=[
            types.Part.from_bytes(data=compressed, mime_type="image/jpeg"),
            prompt,
        ],
        schema_cls=PhotoAnalysisResponse,
        temperature=0.4,
    )


def refine_photo(
    context: dict[str, Any],
    selected_style: str | None,
    user_message: str,
) -> RefinedPhotoResponse:
    """Refine photo instructions conversationally based on session context and chosen style."""
    prompt = (
        "Speak like a friendly photographer giving quick tips to a beginner. "
        "Use simple, everyday words—no camera jargon (no ISO, f-stop, focal length, or Kelvin). "
        "Keep every tip and reply short and punchy (maximum 12 words per tip).\n\n"
        "Update the shooting recipe using the photo context, selected style, and user request.\n"
        f"Selected Style: {selected_style or 'Current Analysis'}\n"
        f"Context JSON: {json.dumps(context, default=str)}\n"
        f"User Message: {user_message}"
    )
    return _call_gemini_structured(
        fn_name="refine_photo",
        contents=prompt,
        schema_cls=RefinedPhotoResponse,
        temperature=0.5,
    )


def guide_live_frame(
    frame_bytes: bytes,
    reference_card: dict[str, Any] | None = None,
    previous_instructions: list[str] | None = None,
) -> LiveGuidanceResponse:
    """Analyse a live camera frame (max 512px JPEG quality 70) and return 1-sentence coaching."""
    compressed = compress_image(frame_bytes, max_dimension=512, quality=70)
    prev_text = json.dumps(previous_instructions or [])
    ref_text = json.dumps(reference_card, default=str) if reference_card else "None"

    prompt = (
        "Speak like a friendly photographer giving quick tips to a beginner. "
        "Use simple, everyday words—no camera jargon (no ISO, f-stop, focal length, or Kelvin). "
        "Keep every single field to 1 short, punchy sentence (maximum 12 words per tip).\n\n"
        "Look at this live camera frame and give one clear instruction referencing what you see "
        "(subject position, headroom, background, light, or pose). "
        f"Avoid repeating: {prev_text}.\n"
        f"Target Reference Card (if any): {ref_text}"
    )
    return _call_gemini_structured(
        fn_name="guide_live_frame",
        contents=[
            types.Part.from_bytes(data=compressed, mime_type="image/jpeg"),
            prompt,
        ],
        schema_cls=LiveGuidanceResponse,
        temperature=0.3,
    )
