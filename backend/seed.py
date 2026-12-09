#!/usr/bin/env python3
"""Idempotent seed script for PHOTON's curated Explore Picture Cards."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from supabase import Client, create_client

CURATED_CARDS: list[dict[str, Any]] = [
    {
        "title": "Neon Rain Film Noir",
        "description": "Moody night portrait lit by wet pavement reflections and dual-tone neon signage.",
        "source_type": "explore",
        "category": "Cinematic portraits",
        "reference_image_path": "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Three-quarter turn away from camera, shoulders relaxed",
            "head_angle": "Chin slightly raised, turning back toward the key neon sign",
            "gaze": "Direct, calm eye contact with the lens",
            "hands": "Tucked casually into coat collar or pockets",
            "framing": "Chest-up medium close-up with headroom on the left third",
        },
        "camera_settings": {
            "focal_length_mm": 85,
            "aperture": "f/1.4",
            "shutter_speed": "1/160s",
            "iso": 800,
            "aspect_ratio": "4:5",
            "composition": "Rule of thirds, shallow depth of field with foreground bokeh",
        },
        "lighting_details": {
            "key_light": "Warm magenta/amber storefront neon at 45 degrees off-axis",
            "fill_light": "Cool cyan ambient bounce from wet street",
            "rim_light": "Soft backlight from passing headlights or streetlamp",
            "contrast_ratio": "High (4:1) for dramatic shadow falloff",
        },
        "style_details": {
            "color_palette": ["Deep Teal", "Magenta", "Warm Amber", "Charcoal"],
            "mood": "Cinematic, brooding, nocturnal",
            "film_emulation": "CineStill 800T halation aesthetic",
            "wardrobe_notes": "Dark structured trench coat or leather jacket",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Turn your shoulders 30 degrees away and look back over your front shoulder.",
                "Angle your face toward the brightest neon source so your eyes catch a clean specular highlight.",
                "Relax your jaw and keep your chin slightly forward to define the jawline.",
            ],
            "avoid": ["Harsh overhead white streetlamps", "Flat front-facing flash"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Window Shadow Chiaroscuro",
        "description": "Intimate indoor cinematic portrait sculpted by a single directional window beam.",
        "source_type": "explore",
        "category": "Cinematic portraits",
        "reference_image_path": "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Seated leaning slightly forward on a low stool",
            "head_angle": "Tilted 10 degrees toward the window light",
            "gaze": "Softly off-camera toward the window frame",
            "hands": "One hand resting lightly under the chin or on the knee",
            "framing": "Tight head-and-shoulders portrait",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/1.8",
            "shutter_speed": "1/250s",
            "iso": 200,
            "aspect_ratio": "4:5",
            "composition": "Center-weighted with negative space on the shadow side",
        },
        "lighting_details": {
            "key_light": "Natural north-facing window at 90 degrees (Rembrandt pattern)",
            "fill_light": "Minimal — dark room walls preserve deep shadows",
            "rim_light": "None",
            "contrast_ratio": "High (6:1)",
        },
        "style_details": {
            "color_palette": ["Warm Ivory", "Espresso Brown", "Muted Slate"],
            "mood": "Introspective, timeless, dramatic",
            "film_emulation": "Kodak Portra 400 pushed +1 stop",
            "wardrobe_notes": "Solid matte knitwear in earth or charcoal tones",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Step two feet back from the window so the light wraps softly instead of blowing out highlights.",
                "Turn your nose slightly toward the light until a small triangle of light appears on your shadow cheek.",
                "Keep your shoulders dropped and breathe out before the shutter.",
            ],
            "avoid": ["Overhead room lights turned on", "Direct midday sunbeam on the nose"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Backlit Meadow Halo",
        "description": "Warm golden-hour portrait with sun-kissed hair rim light and creamy lens flare.",
        "source_type": "explore",
        "category": "Golden-hour",
        "reference_image_path": "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Standing casually in tall grass, weight shifted to back hip",
            "head_angle": "Slight tilt toward the sun",
            "gaze": "Warm, candid half-smile toward the lens",
            "hands": "Brushing a stray strand of hair behind the ear",
            "framing": "Waist-up three-quarter portrait",
        },
        "camera_settings": {
            "focal_length_mm": 85,
            "aperture": "f/2.0",
            "shutter_speed": "1/1000s",
            "iso": 100,
            "aspect_ratio": "4:5",
            "composition": "Subject positioned to partially block the low sun behind the shoulder",
        },
        "lighting_details": {
            "key_light": "Open sky / golden ground bounce in front of subject",
            "fill_light": "Natural warm bounce from tall dry grass",
            "rim_light": "Low setting sun (15 degrees above horizon) behind subject",
            "contrast_ratio": "Soft (2:1)",
        },
        "style_details": {
            "color_palette": ["Honey Gold", "Warm Peach", "Sage Green"],
            "mood": "Dreamy, nostalgic, radiant",
            "film_emulation": "Kodak Gold 200",
            "wardrobe_notes": "Flowy linen or cream cotton textures that catch backlight",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Place the sun just behind your left shoulder so it rims your hair without hitting the lens dead-on.",
                "Lift your chin slightly to catch the warm sky bounce across your cheekbones.",
                "Move slowly between frames for natural hair motion.",
            ],
            "avoid": ["Squinting into direct sunlight", "Heavy shade that cools skin tones"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Rooftop Sunset Silhouette",
        "description": "Urban golden-hour frame balancing warm sunset glow with clean architectural lines.",
        "source_type": "explore",
        "category": "Golden-hour",
        "reference_image_path": "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Leaning sideways against a concrete parapet",
            "head_angle": "Turned 45 degrees toward the golden horizon",
            "gaze": "Looking past the camera into the sunset",
            "hands": "Forearms resting loosely on the ledge",
            "framing": "Medium shot with skyline bokeh in background",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/2.2",
            "shutter_speed": "1/640s",
            "iso": 160,
            "aspect_ratio": "4:5",
            "composition": "Diagonal leading line from the parapet into the subject",
        },
        "lighting_details": {
            "key_light": "Warm directional sunset side-light at 60 degrees",
            "fill_light": "Cool twilight sky fill on shadow side",
            "rim_light": "Golden edge highlight along hair and jacket",
            "contrast_ratio": "Medium (3:1)",
        },
        "style_details": {
            "color_palette": ["Burnt Orange", "Warm Sand", "Dusk Blue"],
            "mood": "Effortless, warm, contemporary",
            "film_emulation": "Fujifilm Classic Chrome",
            "wardrobe_notes": "Oversized blazer or denim jacket over neutral tee",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Lean your hip into the railing and angle your torso toward the warm light.",
                "Keep your eyes relaxed and look toward the brightest part of the horizon.",
                "Drop your front shoulder so your neck looks long and natural.",
            ],
            "avoid": ["Cropping directly at the wrists or elbows", "Tilted horizon line"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Modern Executive Headshot",
        "description": "Approachable, crisp LinkedIn portrait with soft studio-grade window wrap and clean background.",
        "source_type": "explore",
        "category": "Professional LinkedIn",
        "reference_image_path": "https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Standing upright, torso angled 20 degrees from camera",
            "head_angle": "Square to the lens, chin slightly forward and down",
            "gaze": "Confident, warm eye contact with genuine micro-smile",
            "hands": "Relaxed at sides or lightly clasped below frame",
            "framing": "Head-and-shoulders crop with eyes on the upper third line",
        },
        "camera_settings": {
            "focal_length_mm": 85,
            "aperture": "f/2.8",
            "shutter_speed": "1/200s",
            "iso": 100,
            "aspect_ratio": "1:1",
            "composition": "Centered portrait with clean, uncluttered architectural background",
        },
        "lighting_details": {
            "key_light": "Large diffused window or softbox at 30 degrees",
            "fill_light": "White wall/reflector bounce on opposite side",
            "rim_light": "Subtle separation light from behind",
            "contrast_ratio": "Low-medium (2:1) for flattering skin texture",
        },
        "style_details": {
            "color_palette": ["Navy", "Crisp White", "Neutral Gray"],
            "mood": "Trustworthy, polished, approachable",
            "film_emulation": "Clean digital color science with true-to-life skin tones",
            "wardrobe_notes": "Tailored blazer or structured collared shirt without busy patterns",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Angle your shoulders slightly away, then turn just your head toward the lens.",
                "Push your forehead slightly toward the camera and drop your chin a fraction to sharpen the jawline.",
                "Think of greeting a colleague you like right before the shutter clicks.",
            ],
            "avoid": ["Wide-angle distortion close to the face", "Cluttered background behind the head"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Creative Founder Portrait",
        "description": "Relaxed, modern professional portrait in a sunlit studio workspace.",
        "source_type": "explore",
        "category": "Professional LinkedIn",
        "reference_image_path": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Seated forward at a desk or standing with arms loosely crossed",
            "head_angle": "Slight 5-degree tilt conveying attentiveness",
            "gaze": "Direct, engaged eye contact",
            "hands": "Lightly folded or resting on table edge",
            "framing": "Mid-torso environmental headshot",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/2.2",
            "shutter_speed": "1/250s",
            "iso": 200,
            "aspect_ratio": "4:5",
            "composition": "Rule of thirds with soft-focus studio plants and daylight depth",
        },
        "lighting_details": {
            "key_light": "Broad diffused daylight from glass facade",
            "fill_light": "Soft ambient interior bounce",
            "rim_light": "Natural daylight edge on hair",
            "contrast_ratio": "Low (2:1)",
        },
        "style_details": {
            "color_palette": ["Warm Beige", "Olive", "Soft White"],
            "mood": "Authentic, capable, modern",
            "film_emulation": "Clean editorial digital",
            "wardrobe_notes": "Smart-casual monochrome layers",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Sit tall without stiffening your shoulders; lean 10% toward the camera.",
                "Keep your crossed arms loose—don't tuck your hands tightly under your biceps.",
                "Hold a relaxed smile with your eyes.",
            ],
            "avoid": ["Mixed fluorescent + daylight color casts", "Stiff passport-photo posture"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Crosswalk Motion Candid",
        "description": "Dynamic street portrait capturing mid-stride movement with crisp subject isolation.",
        "source_type": "explore",
        "category": "Street",
        "reference_image_path": "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Mid-stride walking toward camera at a slight diagonal",
            "head_angle": "Glancing naturally to the side or back toward lens",
            "gaze": "Candid unposed look across the street",
            "hands": "Natural walking swing or holding a coffee/bag strap",
            "framing": "Full-body or knee-up environmental street frame",
        },
        "camera_settings": {
            "focal_length_mm": 35,
            "aperture": "f/2.0",
            "shutter_speed": "1/500s",
            "iso": 400,
            "aspect_ratio": "4:5",
            "composition": "Crosswalk stripes leading toward subject, low camera angle",
        },
        "lighting_details": {
            "key_light": "Open shade between tall buildings",
            "fill_light": "Reflected light from concrete and glass facades",
            "rim_light": "Sliver of afternoon sun at street intersection",
            "contrast_ratio": "Medium (3:1)",
        },
        "style_details": {
            "color_palette": ["Asphalt Gray", "Mustard", "Denim Blue"],
            "mood": "Energetic, urban, spontaneous",
            "film_emulation": "Kodak Tri-X / Portra 800 street punch",
            "wardrobe_notes": "Layered streetwear, relaxed trousers, clean sneakers",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Walk at a steady, relaxed pace toward the camera—don't freeze when you hear the shutter.",
                "Look slightly past the photographer toward the opposite sidewalk for an effortless candid feel.",
                "Keep your stride natural and arms loose.",
            ],
            "avoid": ["Stiffly stopping mid-step", "Distracting bright signs directly behind the head"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Subway Platform Stillness",
        "description": "Atmospheric urban street portrait framed by leading transit lines and cool fluorescent tones.",
        "source_type": "explore",
        "category": "Street",
        "reference_image_path": "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Standing still against a tiled pillar while surroundings move",
            "head_angle": "Level, composed",
            "gaze": "Steady, unhurried stare into the lens",
            "hands": "Resting in jacket pockets",
            "framing": "Waist-up symmetrical street portrait",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/1.8",
            "shutter_speed": "1/125s",
            "iso": 1600,
            "aspect_ratio": "4:5",
            "composition": "Central symmetry with platform perspective lines receding behind",
        },
        "lighting_details": {
            "key_light": "Overhead station light strip slightly ahead of subject",
            "fill_light": "Ambient tile bounce",
            "rim_light": "Warm train headlight or distant platform glow",
            "contrast_ratio": "Medium-high (4:1)",
        },
        "style_details": {
            "color_palette": ["Cool Mint", "Steel Gray", "Warm Tungsten"],
            "mood": "Quiet, cinematic, observant",
            "film_emulation": "CineStill 800T",
            "wardrobe_notes": "Structured wool coat or dark overshirt",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Stand two steps forward of the overhead light so it illuminates your eyes instead of casting dark brow shadows.",
                "Keep your expression calm and neutral.",
                "Hold completely still while background commuters add subtle motion.",
            ],
            "avoid": ["Standing directly beneath a harsh downlight", "Crooked vertical pillars"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Golden Walk Together",
        "description": "Warm, candid couple portrait capturing genuine laughter while walking hand-in-hand.",
        "source_type": "explore",
        "category": "Couple",
        "reference_image_path": "https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Walking side-by-side, shoulders brushing",
            "head_angle": "Turned inward toward each other mid-laugh",
            "gaze": "Mutual eye contact, not looking at camera",
            "hands": "Fingers loosely interlaced, free arm relaxed",
            "framing": "Thigh-up wide portrait with room to walk into",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/2.0",
            "shutter_speed": "1/640s",
            "iso": 100,
            "aspect_ratio": "4:5",
            "composition": "Centered couple framed by natural trees or coastal horizon",
        },
        "lighting_details": {
            "key_light": "Soft late-afternoon sun at 3/4 back angle",
            "fill_light": "Open sky wrap",
            "rim_light": "Golden hair and shoulder outline",
            "contrast_ratio": "Low (2:1)",
        },
        "style_details": {
            "color_palette": ["Warm Cream", "Terracotta", "Soft Gold"],
            "mood": "Joyful, intimate, unscripted",
            "film_emulation": "Kodak Portra 400",
            "wardrobe_notes": "Complementary earth tones without matching outfits",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Walk slowly toward the camera while whispering something funny to each other.",
                "Keep your shoulders angled inward so there is no awkward gap between you.",
                "Focus on each other rather than the lens.",
            ],
            "avoid": ["Both partners staring stiffly at the camera", "Tightly gripping hands"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Monochrome Studio Sculpture",
        "description": "High-fashion black-and-white editorial portrait emphasizing silhouette, posture, and crisp contrast.",
        "source_type": "explore",
        "category": "Editorial",
        "reference_image_path": "https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Asymmetric high-fashion posture, one shoulder raised",
            "head_angle": "Profile or 3/4 turn with elongated neck",
            "gaze": "Fierce, poised look slightly above the lens",
            "hands": "Angular wrist placement near collarbone",
            "framing": "Tight bust-up editorial crop",
        },
        "camera_settings": {
            "focal_length_mm": 85,
            "aperture": "f/4.0",
            "shutter_speed": "1/200s",
            "iso": 100,
            "aspect_ratio": "4:5",
            "composition": "Bold geometric negative space against seamless backdrop",
        },
        "lighting_details": {
            "key_light": "Hard beauty dish or snooted strobe at 45 degrees",
            "fill_light": "Negative fill (black V-flat) on shadow side",
            "rim_light": "Crisp edge kicker separating dark hair from backdrop",
            "contrast_ratio": "High (8:1)",
        },
        "style_details": {
            "color_palette": ["Pure Black", "Silver Gray", "Crisp White"],
            "mood": "Editorial, sculptural, timeless",
            "film_emulation": "Ilford HP5 Plus 400 monochrome",
            "wardrobe_notes": "Minimalist architectural tailoring or bare shoulders",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Lengthen your neck and push your chin slightly forward toward the key light.",
                "Create an intentional angle with your collarbone and wrist—avoid flat symmetry.",
                "Keep your lips relaxed and eyes sharp.",
            ],
            "avoid": ["Soft flat lighting that hides bone structure", "Busy jewelry"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Color-Blocked Editorial Frame",
        "description": "Bold magazine-style portrait pairing saturated wardrobe with clean architectural geometry.",
        "source_type": "explore",
        "category": "Editorial",
        "reference_image_path": "https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Standing off-center with weight on one leg, strong posture",
            "head_angle": "Chin level, slight turn toward key light",
            "gaze": "Self-assured direct gaze",
            "hands": "One hand resting on hip or adjusting lapel",
            "framing": "Waist-up editorial portrait",
        },
        "camera_settings": {
            "focal_length_mm": 50,
            "aperture": "f/2.8",
            "shutter_speed": "1/320s",
            "iso": 160,
            "aspect_ratio": "4:5",
            "composition": "Graphic color-block wall lines dividing the frame cleanly",
        },
        "lighting_details": {
            "key_light": "Crisp late-afternoon directional sun or large bounce",
            "fill_light": "Neutral reflector fill to preserve vibrant garment color",
            "rim_light": "Clean separation from background wall",
            "contrast_ratio": "Medium (3:1)",
        },
        "style_details": {
            "color_palette": ["Cobalt Blue", "Crimson", "Warm Sand"],
            "mood": "Confident, graphic, fashion-forward",
            "film_emulation": "Kodak Ektar 100",
            "wardrobe_notes": "One bold statement color contrasted against a clean backdrop",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Align your posture with the vertical lines of the wall behind you.",
                "Keep your fingers relaxed and elongated if your hand is visible.",
                "Hold a calm, editorial expression—no forced grin.",
            ],
            "avoid": ["Clashing background clutter", "Wrinkled statement fabrics"],
        },
        "visibility": "public",
        "is_featured": True,
    },
    {
        "title": "Cliffside Horizon Wanderer",
        "description": "Sense-of-place travel portrait balancing human scale against dramatic coastal scenery.",
        "source_type": "explore",
        "category": "Travel",
        "reference_image_path": "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=1200&q=85",
        "pose_details": {
            "stance": "Standing on a scenic overlook, facing 3/4 toward the vista",
            "head_angle": "Looking out over the landscape or glancing back",
            "gaze": "Contemplative gaze toward the horizon",
            "hands": "Holding a camera strap, hat, or resting on backpack straps",
            "framing": "Wide environmental portrait placing subject in lower third",
        },
        "camera_settings": {
            "focal_length_mm": 35,
            "aperture": "f/4.0",
            "shutter_speed": "1/500s",
            "iso": 100,
            "aspect_ratio": "4:5",
            "composition": "Subject on lower-left intersection with sweeping coastline ahead",
        },
        "lighting_details": {
            "key_light": "Soft morning coastal sunlight at 45 degrees",
            "fill_light": "Bright sky and ocean mist bounce",
            "rim_light": "Subtle sun edge along jacket and hair",
            "contrast_ratio": "Medium (3:1)",
        },
        "style_details": {
            "color_palette": ["Ocean Slate", "Moss Green", "Ochre"],
            "mood": "Adventurous, serene, expansive",
            "film_emulation": "Fujifilm Velvia / Classic Neg travel look",
            "wardrobe_notes": "Weather-ready earth-tone jacket or knit sweater",
        },
        "ai_instructions": {
            "coaching_cues": [
                "Step out toward the edge of the trail so your silhouette separates cleanly against the ocean or sky.",
                "Face into the breeze and look toward the open horizon to give the frame breathing room.",
                "Keep the horizon line completely level.",
            ],
            "avoid": ["Standing dead-center blocking the view", "Shooting at f/1.4 where the landscape disappears"],
        },
        "visibility": "public",
        "is_featured": True,
    },
]


def get_supabase_client() -> Client:
    """Load backend/.env and initialize an authenticated Supabase client."""
    env_path = Path(__file__).resolve().parent / ".env"
    load_dotenv(dotenv_path=env_path)

    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()

    if not url or not key:
        print(
            "Error: SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in backend/.env",
            file=sys.stderr,
        )
        sys.exit(1)

    return create_client(url, key)


def seed_curated_cards(client: Client) -> None:
    """Insert curated explore Picture Cards idempotently (skipping existing titles)."""
    existing_resp = (
        client.table("picture_cards")
        .select("title")
        .eq("source_type", "explore")
        .execute()
    )
    existing_titles = {row["title"] for row in (existing_resp.data or [])}

    to_insert = [card for card in CURATED_CARDS if card["title"] not in existing_titles]

    if not to_insert:
        print(
            f"All {len(CURATED_CARDS)} curated Picture Cards already exist. Nothing to insert."
        )
        return

    client.table("picture_cards").insert(to_insert).execute()
    print(
        f"Inserted {len(to_insert)} curated Picture Cards "
        f"({len(CURATED_CARDS) - len(to_insert)} already existed)."
    )


def main() -> None:
    client = get_supabase_client()
    seed_curated_cards(client)


if __name__ == "__main__":
    main()
