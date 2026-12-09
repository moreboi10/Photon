"""Pydantic v2 schemas for Gemini structured outputs and PHOTON API endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Gemini Structured Output Models
# ---------------------------------------------------------------------------


class LightingAnalysis(BaseModel):
    key_light: str = Field(description="Direction, quality, and color of the main light.")
    fill_light: str = Field(description="Secondary fill light or shadow detail.")
    rim_light: str = Field(description="Backlight or edge separation light, if any.")
    contrast_ratio: str = Field(description="Overall contrast level (e.g., Soft 2:1, Dramatic 6:1).")
    notes: str = Field(description="Actionable lighting observations for recreating the shot.")


class CompositionAnalysis(BaseModel):
    framing: str = Field(description="Crop and shot size (e.g., Waist-up, Close-up).")
    aspect_ratio: str = Field(description="Recommended aspect ratio such as 4:5 or 1:1.")
    focal_point: str = Field(description="Primary visual anchor in the frame.")
    rule_of_thirds: str = Field(description="Subject placement and leading lines.")
    background_notes: str = Field(description="Depth, clutter, and background separation.")


class PoseAnalysis(BaseModel):
    stance: str = Field(description="Body posture and weight distribution.")
    head_angle: str = Field(description="Chin position and head tilt.")
    gaze: str = Field(description="Eye direction and camera connection.")
    hands: str = Field(description="Hand and arm placement.")
    expression: str = Field(description="Facial expression and mood.")


class CameraSettings(BaseModel):
    focal_length_mm: int = Field(description="Estimated or recommended focal length in mm.")
    aperture: str = Field(description="Recommended aperture (e.g., f/1.8, f/2.8).")
    shutter_speed: str = Field(description="Recommended shutter speed (e.g., 1/250s).")
    iso: int = Field(description="Recommended ISO sensitivity.")
    white_balance: str = Field(description="Color temperature / white balance guidance.")


class AlternativeStyle(BaseModel):
    name: str = Field(description="Short title for the alternative photography style.")
    description: str = Field(description="Brief description of how this variation looks.")
    mood: str = Field(description="Emotional tone of the variation.")
    color_palette: list[str] = Field(description="3-4 key colors for this style.")
    camera_tweaks: str = Field(description="Specific camera or framing adjustments.")
    pose_tweaks: str = Field(description="Specific pose or expression adjustments.")


class PhotoAnalysisResponse(BaseModel):
    summary: str = Field(description="Concise 1-2 sentence overview of the photo and goal.")
    lighting: LightingAnalysis
    composition: CompositionAnalysis
    pose: PoseAnalysis
    camera: CameraSettings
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


class GuideLiveFrameRequest(BaseModel):
    frame_base64: str
    card_id: str | None = None
    previous_instructions: list[str] = Field(default_factory=list)
