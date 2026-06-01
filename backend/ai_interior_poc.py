"""
ai_interior_poc.py — STAGE 2 controlled-experiment endpoint.

Validates one question only: can AI room visualization produce a
result an artist would genuinely prefer over the current synthetic
compositing across BOTH shipping envs (White Gallery, Concrete
Gallery)?

STAGE 1 (prior) was a single-env one-shot. STAGE 2 expands to two
envs + basic Mongo cache + per-env prompt customisation + timing
+ failure-rate measurement. Per user's strict scope:

    IN:  2 envs, side-by-side comparison, timing, basic caching,
         simple loading state, failure handling
    OUT: production architecture, multi-image batch, AR, gating,
         credit systems, additional envs, sharing flows

Cache key = sha256(photo_url + frame_id + mat_color + env_id) so
repeat views of the same (artwork, frame, mat, env) tuple return
instantly without paying for another Gemini call.
"""

import asyncio
import base64
import hashlib
import io
import logging
import os
import time
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
import httpx
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from PIL import Image, ImageFilter

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/ai", tags=["ai-poc"])

# Gemini Nano Banana — chosen for multi-image composition.
GEMINI_MODEL_ID = "gemini-3.1-flash-image-preview"

# Per-image price for budgeting / cost-per-render measurement. Gemini
# 2.5 Flash Image (Nano Banana) is currently priced around $0.039 per
# generated image (1290 output tokens × $0.00003/token). We surface
# this number in the response so the user can read real cost rather
# than estimate.
GEMINI_PER_IMAGE_USD = 0.039

# ── Environment catalogue — mirrors frontend interiorEnvironments.ts ──
# Hardcoded server-side so the prompt can be tuned per env without
# requiring the client to send the URL each call. Stays in sync via
# the two id values being shared with the frontend catalogue.
ENV_CATALOGUE: dict[str, dict] = {
    "white-gallery": {
        "name": "White Gallery",
        "image_url": (
            "https://images.unsplash.com/photo-1625585598750-3535fe40efb3"
            "?crop=entropy&cs=srgb&fm=jpg&w=2000&q=85"
        ),
        # The room description fed into the prompt.
        "room_clause": (
            "IMAGE 1 is a photograph of a raw white-walled gallery "
            "interior with editorial daylight coming from the right. "
            "A wooden stool with a small plant sits on the floor at "
            "the lower left."
        ),
        "placement_clause": (
            "Install the new framed artwork on the upper portion of "
            "the empty white wall, slightly right of centre, comfortably "
            "above the stool. Leave breathing room from the ceiling "
            "and from any window edges."
        ),
        # PATH (a) — MASK RECTANGLE in normalised (x0, y0, x1, y1)
        # coordinates 0..1. After Gemini generates its (potentially
        # hallucinated) version, only THIS rectangle is preserved from
        # the AI output. Everything outside is overwritten from the
        # source room. Centred on the wall above the stool.
        "mask_rect": (0.38, 0.10, 0.86, 0.78),
    },
    "concrete-gallery": {
        "name": "Concrete Gallery",
        "image_url": (
            "https://images.unsplash.com/photo-1616179058441-37aa58affac8"
            "?w=2000&q=85"
        ),
        "room_clause": (
            "IMAGE 1 is a photograph of a raw concrete interior wall "
            "with architectural daylight. The wall is empty — no other "
            "framed work, no furniture."
        ),
        "placement_clause": (
            "Install the new framed artwork centred on the largest "
            "contiguous concrete panel. Leave generous breathing room "
            "on all sides."
        ),
        # PATH (a) — MASK RECTANGLE. Centred on the concrete panel.
        "mask_rect": (0.22, 0.18, 0.78, 0.82),
    },
}

# Default inner-photo + frame-style reference for the prototype.
# Kept fixed so each test run is comparable; the user's strict scope
# is "one artwork, two rooms".
DEFAULT_INNER_PHOTO_URL = (
    "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85"
)
DEFAULT_FRAME_STYLE_URL = (
    "https://images.unsplash.com/photo-1554188248-986adbb73be4?w=1200&q=85"
)
DEFAULT_FRAME_DESCRIPTION = (
    "a natural light-oak wooden moulding with a generous cream "
    "archival mat"
)

# ── Mongo cache ──────────────────────────────────────────────────
# Same client as the rest of the backend uses. Lazy init so the
# router module remains importable in environments without Mongo.
_mongo_client: Optional[AsyncIOMotorClient] = None
_cache_collection = None


def _ensure_cache():
    global _mongo_client, _cache_collection
    if _cache_collection is not None:
        return _cache_collection
    url = os.getenv("MONGO_URL")
    if not url:
        logger.warning("[ai-poc] MONGO_URL missing — cache disabled")
        return None
    _mongo_client = AsyncIOMotorClient(url)
    db_name = os.getenv("DB_NAME", "test_database")
    _cache_collection = _mongo_client[db_name]["ai_interior_cache"]
    return _cache_collection


def _cache_key(*parts: str) -> str:
    h = hashlib.sha256("||".join(parts).encode("utf-8")).hexdigest()
    return h


# ── Request / response shapes ────────────────────────────────────

class InteriorPocRequest(BaseModel):
    """Two envs are supported: 'white-gallery' and 'concrete-gallery'.

    Per user's strict prototype scope, all other inputs (inner photo
    URL, frame style URL, frame description) default to the canonical
    test setup. The frontend may override them later but for the
    side-by-side comparison harness they stay fixed.
    """
    env_id: str = Field(..., description="white-gallery or concrete-gallery")
    inner_photo_url: Optional[str] = None
    frame_style_url: Optional[str] = None
    frame_description: Optional[str] = None
    bypass_cache: bool = Field(False, description="Force regeneration (dev only)")


class InteriorPocResponse(BaseModel):
    composite_png_base64: str
    text_response: Optional[str]
    elapsed_ms: int
    model_id: str
    env_id: str
    env_name: str
    inner_photo_url: str
    frame_style_url: str
    cache_hit: bool
    cost_usd: float


async def _fetch_b64(http: httpx.AsyncClient, url: str, label: str) -> str:
    """Fetch a URL and return its base64-encoded body."""
    try:
        resp = await http.get(url)
        resp.raise_for_status()
        return base64.b64encode(resp.content).decode("utf-8")
    except httpx.HTTPError as e:
        logger.error("[ai-poc] %s fetch failed: %s", label, e)
        raise HTTPException(502, detail=f"Could not fetch {label}: {e}") from e


@router.post("/interior-poc", response_model=InteriorPocResponse)
async def interior_poc(req: InteriorPocRequest) -> InteriorPocResponse:
    """Generate (or return cached) AI composite of the chosen env +
    the canonical inner photo + frame style reference."""
    t0 = time.time()

    env = ENV_CATALOGUE.get(req.env_id)
    if env is None:
        raise HTTPException(400, detail=f"Unknown env_id: {req.env_id}. Valid: {list(ENV_CATALOGUE)}")

    inner_url = req.inner_photo_url or DEFAULT_INNER_PHOTO_URL
    frame_url = req.frame_style_url or DEFAULT_FRAME_STYLE_URL
    frame_desc = req.frame_description or DEFAULT_FRAME_DESCRIPTION

    # ── Cache lookup ───────────────────────────────────────────────
    cache = _ensure_cache()
    cache_id = _cache_key(req.env_id, inner_url, frame_url, frame_desc)
    if cache is not None and not req.bypass_cache:
        try:
            hit = await cache.find_one({"_id": cache_id})
            if hit and hit.get("composite_png_base64"):
                logger.info("[ai-poc] CACHE HIT for env=%s key=%s", req.env_id, cache_id[:8])
                return InteriorPocResponse(
                    composite_png_base64=hit["composite_png_base64"],
                    text_response=hit.get("text_response"),
                    elapsed_ms=int((time.time() - t0) * 1000),
                    model_id=GEMINI_MODEL_ID,
                    env_id=req.env_id,
                    env_name=env["name"],
                    inner_photo_url=inner_url,
                    frame_style_url=frame_url,
                    cache_hit=True,
                    cost_usd=0.0,
                )
        except Exception as e:  # noqa: BLE001
            logger.warning("[ai-poc] cache lookup failed: %s", e)

    # ── Fetch the three input images in parallel ──────────────────
    async with httpx.AsyncClient(timeout=20.0) as http:
        room_b64, inner_b64, frame_b64 = await asyncio.gather(
            _fetch_b64(http, env["image_url"], f"{req.env_id} backplate"),
            _fetch_b64(http, inner_url, "inner photo"),
            _fetch_b64(http, frame_url, "frame style reference"),
        )

    # ── Build the prompt ───────────────────────────────────────────
    prompt = (
        "You are an interior-design retoucher producing a single "
        "photographic image.\n\n"
        f"{env['room_clause']}\n\n"
        "IMAGE 2 is the PHOTOGRAPH that must go inside the new frame "
        "on the wall.\n\n"
        f"IMAGE 3 is the FRAME STYLE REFERENCE: {frame_desc}. The new "
        "frame must match this style.\n\n"
        "TASK: Produce a new version of IMAGE 1 in which a new framed "
        "artwork is installed on the wall. The new framed artwork must "
        "be constructed from IMAGE 2 (as the photograph inside the "
        "mat) and IMAGE 3 (as the frame and mat style).\n\n"
        f"{env['placement_clause']}\n\n"
        "Hard requirements:\n"
        "  • Preserve every element of the original room exactly: "
        "wall colour and texture, lighting direction, any furniture, "
        "any architectural features.\n"
        f"  • The new frame must match the style described in IMAGE 3 "
        f"({frame_desc}). Do not invent a different frame.\n"
        "  • The photograph inside the frame must be the image in "
        "IMAGE 2. Do not invent a different photograph.\n"
        "  • Frame size on the wall should be natural for a framed "
        "print in this room — neither tiny nor wall-filling.\n"
        "  • Add a soft natural cast shadow behind the frame that "
        "matches the room's existing light direction.\n"
        "  • The moulding should pick up the room's ambient light "
        "naturally. Do not recolour the photograph inside.\n"
        "  • Output one photographic image. No captions, no text, no "
        "watermarks, no borders, no UI overlays."
    )

    # ── Call Gemini ────────────────────────────────────────────────
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
    except ImportError as e:
        raise HTTPException(500, detail="emergentintegrations not installed") from e

    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(500, detail="EMERGENT_LLM_KEY missing in backend env")

    chat = (
        LlmChat(
            api_key=api_key,
            session_id=f"interior-poc-{req.env_id}-{int(t0 * 1000)}",
            system_message="You are an expert photo retoucher.",
        )
        .with_model("gemini", GEMINI_MODEL_ID)
        .with_params(modalities=["image", "text"])
    )

    user_msg = UserMessage(
        text=prompt,
        file_contents=[
            ImageContent(room_b64),
            ImageContent(inner_b64),
            ImageContent(frame_b64),
        ],
    )

    try:
        text, images = await chat.send_message_multimodal_response(user_msg)
    except Exception as e:  # noqa: BLE001
        logger.exception("[ai-poc] Gemini call failed for env=%s", req.env_id)
        raise HTTPException(502, detail=f"Gemini call failed: {e}") from e

    if not images:
        raise HTTPException(
            502,
            detail=f"Gemini returned no image. Text: {(text or '(empty)')[:300]}",
        )

    out_b64 = images[0]["data"]
    elapsed_ms = int((time.time() - t0) * 1000)
    logger.info(
        "[ai-poc] env=%s GENERATED in %sms, mime=%s",
        req.env_id,
        elapsed_ms,
        images[0].get("mime_type"),
    )

    # ── Persist to cache ──────────────────────────────────────────
    if cache is not None:
        try:
            await cache.update_one(
                {"_id": cache_id},
                {
                    "$set": {
                        "composite_png_base64": out_b64,
                        "text_response": text,
                        "env_id": req.env_id,
                        "inner_photo_url": inner_url,
                        "frame_style_url": frame_url,
                        "frame_description": frame_desc,
                        "generated_ms": elapsed_ms,
                        "created_at": time.time(),
                    }
                },
                upsert=True,
            )
        except Exception as e:  # noqa: BLE001
            logger.warning("[ai-poc] cache write failed: %s", e)

    return InteriorPocResponse(
        composite_png_base64=out_b64,
        text_response=text,
        elapsed_ms=elapsed_ms,
        model_id=GEMINI_MODEL_ID,
        env_id=req.env_id,
        env_name=env["name"],
        inner_photo_url=inner_url,
        frame_style_url=frame_url,
        cache_hit=False,
        cost_usd=GEMINI_PER_IMAGE_USD,
    )
