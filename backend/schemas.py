"""Pydantic v2 schemas for Gemini structured outputs and PHOTON API endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Gemini Structured Output Models
# ---------------------------------------------------------------------------


class CameraMetrics(BaseModel):
    iso: str = Field(description="Recommended ISO range, e.g. 'ISO 100–200'.")
    brightness: str = Field(description="Exposure/brightness assessment, e.g. '+0.3 EV / Slightly Bright'.")
    contrast: str = Field(description="Contrast level, e.g. 'Medium-High'.")
    focus: str = Field(description="Focus target and depth-of-field note, e.g. 'Sharp on eyes, soft background'.")
    angle_framing: str = Field(description="Camera angle and framing crop, e.g. 'Eye-level, chest-up medium shot'.")


class PoseGuide(BaseModel):
    summary: str = Field(description="1 concise line summarizing the pose.")
    steps: list[str] = Field(
        min_length=3,
        max_length=4,
        description="3-4 short, precise instructions covering Head & Chin, Shoulders & Torso, Hands, and Weight/Stance (under 12 words each).",
    )


class SimpleLighting(BaseModel):
    current: str = Field(description="1 short sentence describing the current light in the photo.")
    fix: str = Field(description="1 short sentence on how to improve or recreate the light.")


class AlternativeStyle(BaseModel):
    name: str = Field(description="Short title for the alternative photography style.")
    description: str = Field(description="Brief description of how this variation looks.")
    mood: str = Field(description="Emotional tone of the variation.")
    color_palette: list[str] = Field(description="3-4 key colors for this style.")
    camera_tweaks: str = Field(description="Specific camera or framing adjustments.")
    pose_tweaks: str = Field(description="Specific pose or expression adjustments.")


class PhotoAnalysisResponse(BaseModel):
    summary: str = Field(description="Concise 1-sentence overview of the photo.")
    camera_metrics: CameraMetrics
    pose_guide: PoseGuide
    lighting: SimpleLighting
    ai_instructions: list[str] = Field(
        description="Step-by-step actionable instructions to recreate or improve the shot."
    )
    alternativeStyles: list[AlternativeStyle] = Field(
        min_length=3,
        max_length=3,
        description="Exactly 3 distinct alternative style directions.",
    )


class RefinedPhotoResponse(BaseModel):
    reply: str = Field(description="Helpful conversational response to the user's request.")
    selected_style: str = Field(description="The style direction currently being applied.")
    updated_instructions: list[str] = Field(
        description="Updated step-by-step shooting instructions."
    )
    pose_adjustments: list[str] = Field(description="Updated pose tweaks.")
    lighting_adjustments: list[str] = Field(description="Updated lighting tweaks.")
    camera_adjustments: list[str] = Field(description="Updated camera/framing tweaks.")


class LiveGuidanceResponse(BaseModel):
    status: Literal["adjust", "good", "capture_now"] = Field(
        description="Current readiness of the live camera frame."
    )
    priority: Literal["high", "medium", "low"] = Field(
        description="Urgency of the coaching cue."
    )
    instruction: str = Field(
        description="Concise 1-sentence spoken coaching instruction for the photographer/subject."
    )
    reason: str = Field(description="Brief explanation of why this adjustment helps.")
    next_check: str = Field(description="What to verify on the next frame check.")


# ---------------------------------------------------------------------------
# API Request & Response Models
# ---------------------------------------------------------------------------


class HealthResponse(BaseModel):
    status: str
    service: str
    model: str
    gemini_configured: bool
    supabase_connected: bool


class PictureCardCreate(BaseModel):
    owner_id: str | None = None
    title: str
    description: str | None = None
    source_type: Literal["explore", "live", "recreate", "upload"] = "recreate"
    category: str = "Cinematic portraits"
    reference_image_path: str | None = None
    image_base64: str | None = None
    pose_details: dict[str, Any] = Field(default_factory=dict)
    camera_settings: dict[str, Any] = Field(default_factory=dict)
    lighting_details: dict[str, Any] = Field(default_factory=dict)
    style_details: dict[str, Any] = Field(default_factory=dict)
    ai_instructions: dict[str, Any] | list[str] = Field(default_factory=dict)
    visibility: Literal["private", "public"] = "private"
    is_featured: bool = False


class PictureCardResponse(BaseModel):
    id: str
    owner_id: str | None = None
    title: str
    description: str | None = None
    source_type: str
    category: str
    reference_image_path: str
    pose_details: dict[str, Any] = Field(default_factory=dict)
    camera_settings: dict[str, Any] = Field(default_factory=dict)
    lighting_details: dict[str, Any] = Field(default_factory=dict)
    style_details: dict[str, Any] = Field(default_factory=dict)
    ai_instructions: dict[str, Any] | list[Any] = Field(default_factory=dict)
    visibility: str
    is_featured: bool
    created_at: datetime | str | None = None


class SaveCardRequest(BaseModel):
    user_id: str | None = None


class SaveCardResponse(BaseModel):
    saved: bool
    card_id: str
    user_id: str


class DeleteCardResponse(BaseModel):
    deleted: bool
    id: str


class SendCardRequest(BaseModel):
    card_id: str
    recipient_id: str | None = None
    recipient_email: str | None = None
    recipient_phone: str | None = None
    message: str | None = None


class SendCardResponse(BaseModel):
    id: str
    sender_id: str
    recipient_id: str
    card_id: str
    message: str | None = None
    created_at: datetime | str | None = None


class SharedCardItem(BaseModel):
    share_id: str
    sender_id: str
    sender_name: str | None = None
    message: str | None = None
    shared_at: datetime | str | None = None
    card: PictureCardResponse


class ContactMatchRequest(BaseModel):
    emails: list[str] = Field(default_factory=list)
    phones: list[str] = Field(default_factory=list)


class MatchedContact(BaseModel):
    id: str
    full_name: str | None = None
    email: str | None = None
    phone: str | None = None
    avatar_url: str | None = None


class SendCardToRecipientRequest(BaseModel):
    recipient_id: str
    message: str | None = None


class CollectionResponse(BaseModel):
    user_id: str
    saved_cards: list[PictureCardResponse] = Field(default_factory=list)
    created_cards: list[PictureCardResponse] = Field(default_factory=list)
    shared_cards: list[SharedCardItem] = Field(default_factory=list)


class AnalysePhotoResponse(BaseModel):
    session_id: str
    image_path: str | None = None
    analysis: PhotoAnalysisResponse


class RefinePhotoRequest(BaseModel):
    session_id: str | None = None
    context: dict[str, Any] | None = None
    selected_style: str | None = None
    message: str


class RefinePhotoAPIResponse(BaseModel):
    session_id: str | None = None
    refinement: RefinedPhotoResponse


class ReferenceCardContext(BaseModel):
    title: str
    reference_image_url: str | None = None
    pose_details: str | None = None
    lighting_details: str | None = None
    camera_settings: str | None = None
    ai_instructions: str | None = None


class GuideLiveFrameRequest(BaseModel):
    frame_base64: str
    card_id: str | None = None
    reference_card: ReferenceCardContext | None = None
    previous_instructions: list[str] = Field(default_factory=list)
