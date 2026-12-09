"""Gemini AI service for PHOTON using google-genai with 2-pass model fallback."""

from __future__ import annotations

import io
import json
import logging
import os
import time
from pathlib import Path
from typing import Any, TypeVar

import httpx
from dotenv import load_dotenv
from fastapi import HTTPException, status
from google import genai
from google.genai import types
from PIL import Image, ImageOps, ImageStat
from pydantic import BaseModel

from schemas import (
    LiveGuidanceResponse,
    PhotoAnalysisResponse,
    RefinedPhotoResponse,
)

logger = logging.getLogger("photon.ai_service")

MODEL_CHAIN = [
    "gemini-3.5-flash-lite",
    "gemini-3.6-flash",
    "gemini-4-hydrogen",
    "gemini-3.1-flash-lite",
    "gemini-4-neon",
    "gemini-3.8-flash",
    "gemini-4-carbon",
]
GEMINI_MODEL = MODEL_CHAIN[0]
_FALLBACK_TRIGGERS = ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404")
_PASS_BACKOFFS = (0.5, 1.2)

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


def _with_minimal_thinking(config: types.GenerateContentConfig) -> types.GenerateContentConfig:
    """Attach minimal thinking_config when supported to keep latency under 1s."""
    if getattr(config, "thinking_config", None) is not None:
        return config
    try:
        return config.model_copy(
            update={"thinking_config": types.ThinkingConfig(thinking_level="minimal")}
        )
    except Exception:
        return config


def call_gemini_with_fallback(
    contents: Any,
    config: types.GenerateContentConfig,
) -> tuple[Any, str]:
    """Try MODEL_CHAIN across 2 passes (0.5s, 1.2s backoff); raise HTTP 503 if all fail."""
    client = _require_genai_client()
    last_exc: Exception | None = None
    fast_config = _with_minimal_thinking(config) if config is not None else config

    for pass_idx, backoff_sec in enumerate(_PASS_BACKOFFS):
        for model_name in MODEL_CHAIN:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=fast_config,
                )
                return response, model_name
            except Exception as exc:
                err_upper = str(exc).upper()
                # If a model rejects thinking_level, retry once without thinking_config
                if "THINKING" in err_upper and fast_config is not config:
                    try:
                        response = client.models.generate_content(
                            model=model_name,
                            contents=contents,
                            config=config,
                        )
                        return response, model_name
                    except Exception as inner_exc:
                        exc = inner_exc
                        err_upper = str(exc).upper()

                last_exc = exc
                is_retriable = any(token in err_upper for token in _FALLBACK_TRIGGERS)
                if is_retriable:
                    logger.warning(
                        "Pass %d: Model %s unavailable, falling back (%s)...",
                        pass_idx + 1,
                        model_name,
                        exc,
                    )
                    time.sleep(backoff_sec)
                    continue
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Gemini API error on {model_name}: {exc}",
                ) from exc

    logger.error("All Gemini models exhausted across 2 passes: %s", last_exc)
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Gemini servers are temporarily busy—tap Retry in 3 seconds",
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
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Gemini servers are temporarily busy—tap Retry in 3 seconds",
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


def _pil_live_fallback(
    compressed_bytes: bytes,
    previous_instructions: list[str] | None = None,
) -> LiveGuidanceResponse:
    """Compute PIL luminance & center-vs-edge contrast for resilient live coaching."""
    with Image.open(io.BytesIO(compressed_bytes)) as img:
        gray = img.convert("L")
        w, h = gray.size
        mean_luma = ImageStat.Stat(gray).mean[0]

        center_box = (w // 4, h // 4, (w * 3) // 4, (h * 3) // 4)
        center_crop = gray.crop(center_box)
        center_luma = ImageStat.Stat(center_crop).mean[0]
        center_std = ImageStat.Stat(center_crop).stddev[0]
        center_diff = center_luma - mean_luma

    prev_set = set(previous_instructions or [])

    if mean_luma < 75:
        candidates = [
            (
                "Step closer to your light source so your face is brighter.",
                "The frame is currently dark.",
                "Check that your face is clearly lit.",
            ),
            (
                "Turn toward a window or lamp for cleaner facial light.",
                "Low overall brightness detected.",
                "Verify shadows on your face soften.",
            ),
        ]
    elif mean_luma > 215:
        candidates = [
            (
                "Step slightly out of direct harsh light to soften bright spots.",
                "The frame looks very bright.",
                "Check that highlights are not washed out.",
            ),
            (
                "Angle away from the brightest background glare.",
                "Strong highlight contrast detected.",
                "Verify your face stays evenly lit.",
            ),
        ]
    elif center_std < 18:
        candidates = [
            (
                "Move into the center of the frame so the camera locks on you.",
                "The center of the frame has low detail.",
                "Verify your subject fills the center.",
            ),
            (
                "Step a bit closer to fill more of the frame.",
                "Subject separation is currently low.",
                "Check framing from chest up.",
            ),
        ]
    else:
        candidates = [
            (
                "Center yourself in the frame and tilt your chin slightly down.",
                "Lighting looks balanced for a crisp portrait.",
                "Check headroom before tapping capture.",
            ),
            (
                "Turn your shoulders slightly toward the light and relax your smile.",
                "Good brightness and contrast across the frame.",
                "Hold steady for a clean shot.",
            ),
            (
                "Leave a little breathing room above your head for clean framing.",
                f"Center contrast is balanced ({center_diff:+.0f} luma).",
                "Tap shutter when expression feels natural.",
            ),
        ]

    for instruction, reason, next_check in candidates:
        if instruction not in prev_set:
            return LiveGuidanceResponse(
                status="adjust" if mean_luma < 75 or mean_luma > 215 else "good",
                priority="medium" if mean_luma < 75 or mean_luma > 215 else "low",
                instruction=instruction,
                reason=reason,
                next_check=next_check,
            )

    instruction, reason, next_check = candidates[0]
    return LiveGuidanceResponse(
        status="good",
        priority="low",
        instruction=instruction,
        reason=reason,
        next_check=next_check,
    )


# ---------------------------------------------------------------------------
# Public AI Functions
# ---------------------------------------------------------------------------


def analyse_photo(image_bytes: bytes, goal: str = "recreate") -> PhotoAnalysisResponse:
    """Analyse an uploaded photo (compressed to max 1024px) and return structured guidance."""
    compressed = compress_image(image_bytes, max_dimension=1024, quality=85)
    prompt = (
        "You are PHOTON, a friendly expert AI photographer.\n"
        f"Analyse the uploaded image specifically for the goal: '{goal}'.\n\n"
        "OUTPUT REQUIREMENTS:\n"
        "- camera_metrics: provide concise iso (e.g. 'ISO 100–200'), brightness (e.g. '+0.3 EV / Slightly Bright'), "
        "contrast (e.g. 'Medium-High'), focus (e.g. 'Sharp on eyes, soft background'), and angle_framing "
        "(e.g. 'Eye-level, chest-up medium shot').\n"
        "- pose_guide: 1 concise summary line + 3-4 short, precise, actionable steps covering Head & Chin, "
        "Shoulders & Torso, Hands, and Weight/Stance (each step under 12 words).\n"
        "- lighting: 1 short sentence for current light visible in the photo + 1 short sentence for fix.\n"
        "- alternativeStyles: 3 tailored style options referencing the actual subject, wardrobe, and background."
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


_REF_IMAGE_CACHE: dict[str, bytes] = {}


def _fetch_reference_image_bytes(url: str | None) -> bytes | None:
    """Fetch and compress an HTTP(S) reference image with a 3s timeout, cached in memory."""
    if not url or not url.startswith(("http://", "https://")):
        return None
    if url in _REF_IMAGE_CACHE:
        return _REF_IMAGE_CACHE[url]
    try:
        resp = httpx.get(url, timeout=3.0, follow_redirects=True)
        resp.raise_for_status()
        compressed = compress_image(resp.content, max_dimension=512, quality=70)
        if len(_REF_IMAGE_CACHE) >= 24:
            _REF_IMAGE_CACHE.pop(next(iter(_REF_IMAGE_CACHE)))
        _REF_IMAGE_CACHE[url] = compressed
        return compressed
    except Exception as exc:
        logger.warning("Reference image fetch failed (%s), falling back to text recipe: %s", url, exc)
        return None


def guide_live_frame(
    frame_bytes: bytes,
    reference_card: dict[str, Any] | None = None,
    previous_instructions: list[str] | None = None,
) -> LiveGuidanceResponse:
    """Analyse a live camera frame (max 512px JPEG quality 70) with optional reference image."""
    compressed = compress_image(frame_bytes, max_dimension=512, quality=70)
    prev_text = json.dumps(previous_instructions or [])

    if reference_card:
        title = reference_card.get("title") or "Selected Picture Card"
        pose_details = reference_card.get("pose_details") or ""
        lighting_details = reference_card.get("lighting_details") or ""
        camera_settings = reference_card.get("camera_settings") or ""
        ai_instructions = reference_card.get("ai_instructions") or ""
        ref_url = reference_card.get("reference_image_url") or reference_card.get("reference_image_path")
        ref_bytes = _fetch_reference_image_bytes(ref_url)

        if ref_bytes is not None:
            prompt = (
                f"The user is trying to recreate the first image (Reference Picture Card: '{title}', "
                f"target pose: '{pose_details}', lighting: '{lighting_details}', camera: '{camera_settings}', "
                f"tips: '{ai_instructions}'). Compare the second image (their live camera view) against the "
                "reference and give ONE specific, actionable correction to match the reference pose, head tilt, "
                "hand placement, camera angle, or lighting right now (e.g., 'Turn your shoulders 30 degrees left "
                "and lift your chin to match the reference pose' or 'Step two feet closer and tilt the camera "
                "slightly upward like the reference'). If their pose and framing already match the reference, "
                "confirm 'Pose locked—hold still and shoot!'\n"
                f"Avoid repeating: {prev_text}."
            )
            contents: Any = [
                types.Part.from_bytes(data=ref_bytes, mime_type="image/jpeg"),
                types.Part.from_bytes(data=compressed, mime_type="image/jpeg"),
                prompt,
            ]
        else:
            prompt = (
                f"The user is trying to recreate Reference Picture Card '{title}' "
                f"(target pose: '{pose_details}', lighting: '{lighting_details}', camera: '{camera_settings}', "
                f"tips: '{ai_instructions}'). Look at their live camera frame and give ONE specific, actionable "
                "correction to match that reference pose, head tilt, hand placement, camera angle, or lighting "
                "right now. If it already matches, confirm 'Pose locked—hold still and shoot!'\n"
                f"Avoid repeating: {prev_text}."
            )
            contents = [
                types.Part.from_bytes(data=compressed, mime_type="image/jpeg"),
                prompt,
            ]
    else:
        prompt = (
            "Speak like a friendly photographer giving quick tips to a beginner. "
            "Use simple, everyday words—no camera jargon (no ISO, f-stop, focal length, or Kelvin). "
            "Keep every single field to 1 short, punchy sentence (maximum 12 words per tip).\n\n"
            "Look at this live camera frame and give one clear instruction referencing what you see "
            "(subject position, headroom, background, light, or pose). "
            f"Avoid repeating: {prev_text}."
        )
        contents = [
            types.Part.from_bytes(data=compressed, mime_type="image/jpeg"),
            prompt,
        ]

    try:
        return _call_gemini_structured(
            fn_name="guide_live_frame",
            contents=contents,
            schema_cls=LiveGuidanceResponse,
            temperature=0.3,
        )
    except HTTPException as exc:
        if exc.status_code == status.HTTP_503_SERVICE_UNAVAILABLE:
            logger.warning("Using PIL brightness/centering fallback for guide_live_frame.")
            return _pil_live_fallback(compressed, previous_instructions)
        raise
