"""Automated end-to-end API tests for PHOTON FastAPI backend."""

from __future__ import annotations

import io
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import main  # noqa: E402

client = TestClient(main.app)


def test_health_returns_ok_and_dependencies() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["gemini_configured"] is True
    assert data["supabase_connected"] is True


def test_get_cards_returns_non_empty_list() -> None:
    response = client.get("/cards")
    assert response.status_code == 200
    cards = response.json()
    assert isinstance(cards, list)
    assert len(cards) > 0


def test_post_cards_requires_authorization() -> None:
    payload = {
        "title": "Unauthorized Test Card",
        "category": "Cinematic portraits",
        "reference_image_path": "https://images.unsplash.com/photo-1534528741775-53994a69daeb",
    }
    response = client.post("/cards", json=payload)
    assert response.status_code in (401, 422)


def test_analyse_photo_with_pillow_jpeg_returns_gemini_breakdown() -> None:
    img = Image.new("RGB", (200, 200), color=(42, 95, 160))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    buf.seek(0)

    response = client.post(
        "/analyse-photo",
        files={"file": ("test.jpg", buf, "image/jpeg")},
        data={"goal": "Cinematic Portrait"},
    )
    assert response.status_code == 200
    body = response.json()
    analysis = body["analysis"]

    assert analysis["lighting"]["current"]
    assert analysis["lighting"]["fix"]
    assert analysis["camera_metrics"]["iso"]
    assert len(analysis["pose_guide"]["steps"]) >= 3
    assert len(analysis["alternativeStyles"]) == 3
