"""PHOTON FastAPI backend service."""

from __future__ import annotations

import base64
import logging
import os
import re
import time
import traceback
import uuid
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from supabase import Client, create_client

import ai_service
from schemas import (
    AnalysePhotoResponse,
    CollectionResponse,
    ContactMatchRequest,
    DeleteCardResponse,
    GuideLiveFrameRequest,
    HealthResponse,
    LiveGuidanceResponse,
    MatchedContact,
    PictureCardCreate,
    PictureCardResponse,
    RefinePhotoAPIResponse,
    RefinePhotoRequest,
    SaveCardRequest,
    SaveCardResponse,
    SendCardRequest,
    SendCardResponse,
    SendCardToRecipientRequest,
    SharedCardItem,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("photon.api")

_env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=_env_path)

app = FastAPI(title="PHOTON API", version="0.1.0")


@app.middleware("http")
async def request_logger_middleware(request: Request, call_next: Any) -> Any:
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:
        duration_ms = (time.perf_counter() - started) * 1000
        logger.error(
            "%s %s -> 500 (%.1fms): %s",
            request.method,
            request.url.path,
            duration_ms,
            exc,
        )
        traceback.print_exc()
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": str(exc)},
        )

    duration_ms = (time.perf_counter() - started) * 1000
    logger.info(
        "%s %s -> %d (%.1fms)",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
    )
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    logger.warning("422 Validation error on %s %s: %s", request.method, request.url.path, exc.errors())
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": exc.errors()},
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled exception on %s %s: %s", request.method, request.url.path, exc)
    traceback.print_exc()
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": str(exc)},
    )


def _normalize_uuid(value: str | None) -> str | None:
    """Return canonical UUID string if valid, otherwise None."""
    if not value:
        return None
    try:
        return str(uuid.UUID(value.strip()))
    except (ValueError, AttributeError):
        return None


def _init_supabase() -> Client | None:
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        logger.warning("SUPABASE_URL or SUPABASE_SERVICE_KEY missing in backend/.env")
        return None
    return create_client(url, key)


supabase: Client | None = _init_supabase()


def _require_supabase() -> Client:
    if supabase is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase client is not configured. Check backend/.env.",
        )
    return supabase


def get_current_user(
    authorization: str | None = Header(default=None),
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
) -> dict[str, Any]:
    """Validate Supabase JWT Bearer token, or fallback to X-User-Id when testing without a token."""
    if authorization:
        if not authorization.lower().startswith("bearer "):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid Authorization Bearer header.",
            )
        token = authorization.split(" ", 1)[1].strip()
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Empty bearer token.",
            )

        client = _require_supabase()
        try:
            user_resp = client.auth.get_user(token)
            user = getattr(user_resp, "user", None)
            if user is None:
                raise ValueError("User not found for token.")
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid or expired session token: {exc}",
            ) from exc

        return {
            "id": str(user.id),
            "email": getattr(user, "email", None),
            "phone": getattr(user, "phone", None),
        }

    valid_x_user = _normalize_uuid(x_user_id)
    if valid_x_user:
        return {"id": valid_x_user, "email": None, "phone": None}

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing Authorization Bearer header or X-User-Id.",
    )


def _decode_base64_image(raw: str) -> bytes:
    """Decode raw base64 or data-URI base64 image string into bytes."""
    payload = raw.split(",", 1)[1] if "," in raw and raw.startswith("data:") else raw
    try:
        return base64.b64decode(payload, validate=False)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid base64 image payload: {exc}",
        ) from exc


def _resolve_image_url(client: Client, path: str) -> str:
    """Resolve a private-photos storage key into a signed URL for rendering."""
    if not path or path.startswith(("http://", "https://", "data:", "file://", "content://")):
        return path
    storage_key = path.lstrip("/")
    if storage_key.startswith("private-photos/"):
        storage_key = storage_key[len("private-photos/") :]
    try:
        signed = client.storage.from_("private-photos").create_signed_url(
            storage_key, 60 * 60 * 24 * 7
        )
        if isinstance(signed, dict):
            return signed.get("signedURL") or signed.get("signedUrl") or path
    except Exception as exc:
        logger.warning("Could not sign private-photos key %s: %s", storage_key, exc)
    return path


def _hydrate_card(client: Client, card: dict[str, Any]) -> dict[str, Any]:
    if card.get("reference_image_path"):
        card = {
            **card,
            "reference_image_path": _resolve_image_url(client, card["reference_image_path"]),
        }
    return card


def _promote_image_to_public(
    client: Client,
    reference_image_path: str,
    owner_id: str | None,
) -> str:
    """Copy a private-photos object or data URI to the public-cards bucket."""
    if reference_image_path.startswith(("http://", "https://")):
        # Already an external URL or public Supabase URL unless it points to private-photos
        marker = "/private-photos/"
        if marker not in reference_image_path:
            return reference_image_path
        storage_key = reference_image_path.split(marker, 1)[1].split("?", 1)[0]
        image_bytes = client.storage.from_("private-photos").download(storage_key)
    elif reference_image_path.startswith("data:image/"):
        image_bytes = _decode_base64_image(reference_image_path)
    else:
        storage_key = reference_image_path.lstrip("/")
        if storage_key.startswith("private-photos/"):
            storage_key = storage_key[len("private-photos/") :]
        image_bytes = client.storage.from_("private-photos").download(storage_key)

    folder = owner_id or "public"
    dest_key = f"{folder}/{uuid.uuid4()}.jpg"
    client.storage.from_("public-cards").upload(
        dest_key,
        image_bytes,
        {"content-type": "image/jpeg"},
    )
    return client.storage.from_("public-cards").get_public_url(dest_key)


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------


@app.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    load_dotenv(dotenv_path=_env_path)
    gemini_configured = bool(os.getenv("GEMINI_API_KEY", "").strip())
    supabase_connected = False

    if supabase is not None:
        try:
            supabase.table("picture_cards").select("id").limit(1).execute()
            supabase_connected = True
        except Exception as exc:
            logger.warning("Health check Supabase query failed: %s", exc)

    return HealthResponse(
        status="ok",
        service="PHOTON API",
        model=ai_service.GEMINI_MODEL,
        gemini_configured=gemini_configured,
        supabase_connected=supabase_connected,
    )


# ---------------------------------------------------------------------------
# Picture Cards
# ---------------------------------------------------------------------------


@app.get("/cards", response_model=list[PictureCardResponse])
def list_cards(
    category: str | None = Query(default=None),
    featured: bool | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[dict[str, Any]]:
    client = _require_supabase()
    query = (
        client.table("picture_cards")
        .select("*")
        .eq("visibility", "public")
        .order("is_featured", desc=True)
        .order("created_at", desc=True)
        .limit(limit)
    )
    if category:
        query = query.eq("category", category)
    if featured is not None:
        query = query.eq("is_featured", featured)

    resp = query.execute()
    return resp.data or []


@app.get("/cards/received", response_model=list[SharedCardItem])
def get_received_cards(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Return Picture Cards sent directly to the logged-in user along with sender name."""
    client = _require_supabase()
    user_id = current_user["id"]

    try:
        shared_resp = (
            client.table("shared_cards")
            .select("id, sender_id, message, created_at, picture_cards(*)")
            .eq("recipient_id", user_id)
            .order("created_at", desc=True)
            .execute()
        )
        rows = [r for r in (shared_resp.data or []) if r.get("picture_cards")]
    except Exception:
        logger.exception("Failed to query shared_cards in /cards/received for user %s", user_id)
        traceback.print_exc()
        return []

    if not rows:
        return []

    sender_ids = list({r["sender_id"] for r in rows if r.get("sender_id")})
    sender_names: dict[str, str] = {}
    if sender_ids:
        try:
            prof_resp = (
                client.table("profiles")
                .select("id, full_name, email")
                .in_("id", sender_ids)
                .execute()
            )
            for prof in prof_resp.data or []:
                sender_names[prof["id"]] = (
                    prof.get("full_name") or prof.get("email") or "PHOTON Friend"
                )
        except Exception:
            logger.exception("Failed to resolve sender profiles in /cards/received")
            traceback.print_exc()

    return [
        {
            "share_id": row["id"],
            "sender_id": row["sender_id"],
            "sender_name": sender_names.get(row["sender_id"], "PHOTON Friend"),
            "message": row.get("message"),
            "shared_at": row.get("created_at"),
            "card": _hydrate_card(client, row["picture_cards"]),
        }
        for row in rows
    ]


def _normalize_phone_last10(phone: str | None) -> str | None:
    """Strip non-digits and return the last 10 digits for contact matching."""
    if not phone:
        return None
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 10:
        return None
    return digits[-10:]


@app.get("/users/discover", response_model=list[MatchedContact])
def discover_users(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Return up to 15 registered PHOTON profiles excluding the current user."""
    client = _require_supabase()
    try:
        resp = (
            client.table("profiles")
            .select("id, full_name, email, phone, avatar_url")
            .neq("id", current_user["id"])
            .limit(15)
            .execute()
        )
        return resp.data or []
    except Exception:
        logger.exception("Failed to discover users in /users/discover")
        traceback.print_exc()
        return []


@app.post("/contacts/match", response_model=list[MatchedContact])
def match_contacts(
    payload: ContactMatchRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Match device contact emails and last-10-digit phone numbers against profiles."""
    client = _require_supabase()
    target_emails = {
        email.strip().lower()
        for email in payload.emails
        if email and email.strip()
    }
    target_phones = {
        norm
        for p in payload.phones
        if (norm := _normalize_phone_last10(p)) is not None
    }

    if not target_emails and not target_phones:
        return []

    try:
        prof_resp = (
            client.table("profiles")
            .select("id, full_name, email, phone, avatar_url")
            .neq("id", current_user["id"])
            .execute()
        )
    except Exception:
        logger.exception("Failed to query profiles in /contacts/match")
        traceback.print_exc()
        return []

    matched: list[dict[str, Any]] = []
    for profile in prof_resp.data or []:
        prof_email = (profile.get("email") or "").strip().lower()
        prof_phone = _normalize_phone_last10(profile.get("phone"))
        if (prof_email and prof_email in target_emails) or (
            prof_phone and prof_phone in target_phones
        ):
            matched.append(profile)

    return matched


@app.get("/cards/{card_id}", response_model=PictureCardResponse)
def get_card(card_id: str) -> dict[str, Any]:
    client = _require_supabase()
    resp = (
        client.table("picture_cards")
        .select("*")
        .eq("id", card_id)
        .limit(1)
        .execute()
    )
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")
    return _hydrate_card(client, resp.data[0])


@app.post(
    "/cards",
    response_model=PictureCardResponse,
    status_code=status.HTTP_200_OK,
)
def create_card(
    payload: PictureCardCreate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Explicitly Save Privately or Publish a Picture Card for the authenticated user."""
    client = _require_supabase()
    owner_id = current_user["id"]
    image_path = payload.reference_image_path or ""

    if payload.image_base64 or image_path.startswith("data:image/"):
        raw_b64 = payload.image_base64 or image_path
        image_bytes = _decode_base64_image(raw_b64)
        compressed = ai_service.compress_image(image_bytes, max_dimension=1024, quality=85)
        bucket = "public-cards" if payload.visibility == "public" else "private-photos"
        dest_key = f"{owner_id}/{uuid.uuid4()}.jpg"
        try:
            client.storage.from_(bucket).upload(
                dest_key,
                compressed,
                {"content-type": "image/jpeg"},
            )
            image_path = (
                client.storage.from_("public-cards").get_public_url(dest_key)
                if bucket == "public-cards"
                else dest_key
            )
        except Exception as exc:
            logger.exception("Supabase storage upload failed in POST /cards")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to upload image to {bucket}: {exc}",
            ) from exc
    elif payload.visibility == "public" and image_path:
        try:
            image_path = _promote_image_to_public(client, image_path, owner_id)
        except Exception as exc:
            logger.warning("Could not promote image to public-cards: %s", exc)

    if not image_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either reference_image_path or image_base64 is required.",
        )

    record = {
        "owner_id": owner_id,
        "title": payload.title,
        "description": payload.description,
        "source_type": payload.source_type,
        "category": payload.category,
        "reference_image_path": image_path,
        "pose_details": payload.pose_details,
        "camera_settings": payload.camera_settings,
        "lighting_details": payload.lighting_details,
        "style_details": payload.style_details,
        "ai_instructions": (
            {"steps": payload.ai_instructions}
            if isinstance(payload.ai_instructions, list)
            else payload.ai_instructions
        ),
        "visibility": payload.visibility,
        "is_featured": payload.is_featured if payload.visibility == "public" else False,
    }
    try:
        resp = client.table("picture_cards").insert(record).execute()
    except Exception as exc:
        if "23503" in str(exc):
            fallback_record = {
                **record,
                "owner_id": None,
                "style_details": {
                    **(record["style_details"] or {}),
                    "device_owner_id": owner_id,
                },
            }
            resp = client.table("picture_cards").insert(fallback_record).execute()
        else:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create Picture Card: {exc}",
            ) from exc

    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create Picture Card",
        )
    return _hydrate_card(client, resp.data[0])


@app.delete("/cards/{card_id}", response_model=DeleteCardResponse)
def delete_card(
    card_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> DeleteCardResponse:
    """Delete a Picture Card only if owned by the authenticated user."""
    client = _require_supabase()
    existing = (
        client.table("picture_cards")
        .select("id, owner_id")
        .eq("id", card_id)
        .limit(1)
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")

    if existing.data[0].get("owner_id") != current_user["id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own Picture Cards.",
        )

    client.table("picture_cards").delete().eq("id", card_id).execute()
    return DeleteCardResponse(deleted=True, id=card_id)


@app.post("/cards/{card_id}/send", response_model=SendCardResponse)
def send_card_by_id(
    card_id: str,
    payload: SendCardToRecipientRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Send a Picture Card directly to a matched recipient_id."""
    return send_card_to_user(
        SendCardRequest(
            card_id=card_id,
            recipient_id=payload.recipient_id,
            message=payload.message,
        ),
        current_user=current_user,
    )


@app.post("/cards/send", response_model=SendCardResponse)
def send_card_to_user(
    payload: SendCardRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Send a Picture Card directly to another registered user by ID, email, or phone."""
    client = _require_supabase()
    sender_id = current_user["id"]

    card_resp = (
        client.table("picture_cards")
        .select("id, owner_id, visibility")
        .eq("id", payload.card_id)
        .limit(1)
        .execute()
    )
    if not card_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")

    card = card_resp.data[0]
    if card.get("visibility") != "public" and card.get("owner_id") != sender_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot share someone else's private Picture Card.",
        )

    recipient_id = _normalize_uuid(payload.recipient_id)
    if not recipient_id and payload.recipient_email:
        prof = (
            client.table("profiles")
            .select("id")
            .eq("email", payload.recipient_email.strip().lower())
            .limit(1)
            .execute()
        )
        if prof.data:
            recipient_id = prof.data[0]["id"]
    if not recipient_id and payload.recipient_phone:
        prof = (
            client.table("profiles")
            .select("id")
            .eq("phone", payload.recipient_phone.strip())
            .limit(1)
            .execute()
        )
        if prof.data:
            recipient_id = prof.data[0]["id"]

    if not recipient_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recipient user not found. Provide a valid recipient_id, email, or phone.",
        )

    resp = (
        client.table("shared_cards")
        .insert(
            {
                "sender_id": sender_id,
                "recipient_id": recipient_id,
                "card_id": payload.card_id,
                "message": payload.message,
            }
        )
        .execute()
    )
    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to send Picture Card.",
        )
    return resp.data[0]


@app.post("/cards/{card_id}/save", response_model=SaveCardResponse)
def save_card(
    card_id: str,
    payload: SaveCardRequest | None = None,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> SaveCardResponse:
    client = _require_supabase()
    user_id = current_user["id"]

    card_check = (
        client.table("picture_cards").select("id").eq("id", card_id).limit(1).execute()
    )
    if not card_check.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")

    client.table("saved_cards").upsert(
        {"user_id": user_id, "card_id": card_id},
        on_conflict="user_id,card_id",
    ).execute()

    try:
        client.table("card_interactions").insert(
            {
                "user_id": user_id,
                "card_id": card_id,
                "interaction_type": "save",
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to record save interaction: %s", exc)

    return SaveCardResponse(saved=True, card_id=card_id, user_id=user_id)


def _fetch_user_collection(client: Client, user_id: str) -> CollectionResponse:
    saved_cards: list[dict[str, Any]] = []
    try:
        saved_resp = (
            client.table("saved_cards")
            .select("card_id, picture_cards(*)")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .execute()
        )
        saved_cards = [
            _hydrate_card(client, row["picture_cards"])
            for row in (saved_resp.data or [])
            if row.get("picture_cards")
        ]
    except Exception:
        logger.exception("Failed to query saved_cards in /collection for user %s", user_id)
        traceback.print_exc()

    created_cards: list[dict[str, Any]] = []
    try:
        created_resp = (
            client.table("picture_cards")
            .select("*")
            .or_(f"owner_id.eq.{user_id},style_details->>device_owner_id.eq.{user_id}")
            .order("created_at", desc=True)
            .execute()
        )
        created_cards = [
            _hydrate_card(client, card) for card in (created_resp.data or [])
        ]
    except Exception:
        logger.exception("Failed to query picture_cards in /collection for user %s", user_id)
        traceback.print_exc()

    shared_cards: list[dict[str, Any]] = []
    try:
        shared_resp = (
            client.table("shared_cards")
            .select("id, sender_id, message, created_at, picture_cards(*)")
            .eq("recipient_id", user_id)
            .order("created_at", desc=True)
            .execute()
        )
        shared_cards = [
            {
                "share_id": row["id"],
                "sender_id": row["sender_id"],
                "message": row.get("message"),
                "shared_at": row.get("created_at"),
                "card": _hydrate_card(client, row["picture_cards"]),
            }
            for row in (shared_resp.data or [])
            if row.get("picture_cards")
        ]
    except Exception:
        logger.exception("Failed to query shared_cards in /collection for user %s", user_id)
        traceback.print_exc()

    return CollectionResponse(
        user_id=user_id,
        saved_cards=saved_cards,
        created_cards=created_cards,
        shared_cards=shared_cards,
    )


@app.get("/collection", response_model=CollectionResponse)
def get_my_collection(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> CollectionResponse:
    client = _require_supabase()
    return _fetch_user_collection(client, current_user["id"])


@app.get("/collection/{user_id}", response_model=CollectionResponse)
def get_collection(
    user_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> CollectionResponse:
    if user_id != current_user["id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only access your own collection.",
        )
    client = _require_supabase()
    return _fetch_user_collection(client, current_user["id"])


# ---------------------------------------------------------------------------
# AI Photo Analysis, Refinement & Live Coaching
# ---------------------------------------------------------------------------


@app.post("/analyse-photo", response_model=AnalysePhotoResponse)
async def analyse_photo_endpoint(
    file: UploadFile = File(...),
    goal: str = Form("recreate"),
    user_id: str | None = Form(default=None),
) -> AnalysePhotoResponse:
    """Analyse an uploaded photo and store a draft photo_session (never auto-saves a card)."""
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image file is empty.",
        )

    analysis = ai_service.analyse_photo(image_bytes=image_bytes, goal=goal)

    session_id = str(uuid.uuid4())
    image_path: str | None = None
    valid_user_id = _normalize_uuid(user_id)

    if supabase is not None:
        try:
            compressed = ai_service.compress_image(image_bytes, max_dimension=1024, quality=85)
            folder = valid_user_id or "drafts"
            storage_key = f"{folder}/{session_id}.jpg"
            supabase.storage.from_("private-photos").upload(
                storage_key,
                compressed,
                {"content-type": "image/jpeg"},
            )
            image_path = storage_key
        except Exception as exc:
            logger.warning("Draft image upload skipped: %s", exc)

        session_row = {
            "id": session_id,
            "user_id": valid_user_id,
            "mode": "recreate",
            "image_path": image_path,
            "analysis_result": analysis.model_dump(),
            "messages": [],
        }
        try:
            supabase.table("photo_sessions").insert(session_row).execute()
        except Exception as exc:
            # If device-scoped UUID is not in auth.users, persist draft with user_id=None
            if valid_user_id is not None:
                try:
                    supabase.table("photo_sessions").insert(
                        {**session_row, "user_id": None}
                    ).execute()
                except Exception as retry_exc:
                    logger.warning("Could not persist photo_session draft: %s", retry_exc)
            else:
                logger.warning("Could not persist photo_session draft: %s", exc)

    return AnalysePhotoResponse(
        session_id=session_id,
        image_path=image_path,
        analysis=analysis,
    )


@app.post("/refine-photo", response_model=RefinePhotoAPIResponse)
def refine_photo_endpoint(payload: RefinePhotoRequest) -> RefinePhotoAPIResponse:
    """Refine shooting instructions conversationally based on session context and style."""
    context: dict[str, Any] = dict(payload.context or {})
    existing_messages: list[dict[str, Any]] = []

    if payload.session_id and supabase is not None:
        try:
            resp = (
                supabase.table("photo_sessions")
                .select("analysis_result, messages")
                .eq("id", payload.session_id)
                .limit(1)
                .execute()
            )
            if resp.data:
                row = resp.data[0]
                if not context:
                    context = row.get("analysis_result") or {}
                existing_messages = row.get("messages") or []
        except Exception as exc:
            logger.warning("Could not fetch photo_session %s: %s", payload.session_id, exc)

    refinement = ai_service.refine_photo(
        context=context,
        selected_style=payload.selected_style,
        user_message=payload.message,
    )

    if payload.session_id and supabase is not None:
        try:
            updated_messages = [
                *existing_messages,
                {
                    "role": "user",
                    "content": payload.message,
                    "selected_style": payload.selected_style,
                },
                {
                    "role": "assistant",
                    "content": refinement.reply,
                    "refinement": refinement.model_dump(),
                },
            ]
            supabase.table("photo_sessions").update(
                {"messages": updated_messages}
            ).eq("id", payload.session_id).execute()
        except Exception as exc:
            logger.warning("Could not update photo_session %s: %s", payload.session_id, exc)

    return RefinePhotoAPIResponse(
        session_id=payload.session_id,
        refinement=refinement,
    )


@app.post("/guide-live-frame", response_model=LiveGuidanceResponse)
def guide_live_frame_endpoint(payload: GuideLiveFrameRequest) -> LiveGuidanceResponse:
    """Return a concise 1-sentence coaching instruction for a live camera frame."""
    frame_bytes = _decode_base64_image(payload.frame_base64)
    reference_card: dict[str, Any] | None = (
        payload.reference_card.model_dump() if payload.reference_card else None
    )

    if reference_card is None and payload.card_id and supabase is not None:
        try:
            resp = (
                supabase.table("picture_cards")
                .select(
                    "title, reference_image_path, pose_details, camera_settings, lighting_details, ai_instructions"
                )
                .eq("id", payload.card_id)
                .limit(1)
                .execute()
            )
            if resp.data:
                row = resp.data[0]
                hydrated = _hydrate_card(supabase, row)
                reference_card = {
                    "title": hydrated.get("title", "Reference Card"),
                    "reference_image_url": hydrated.get("reference_image_path"),
                    "pose_details": json.dumps(hydrated.get("pose_details") or {}),
                    "lighting_details": json.dumps(hydrated.get("lighting_details") or {}),
                    "camera_settings": json.dumps(hydrated.get("camera_settings") or {}),
                    "ai_instructions": json.dumps(hydrated.get("ai_instructions") or {}),
                }
        except Exception as exc:
            logger.warning("Could not load reference card %s: %s", payload.card_id, exc)

    return ai_service.guide_live_frame(
        frame_bytes=frame_bytes,
        reference_card=reference_card,
        previous_instructions=payload.previous_instructions,
    )
