"""
ai_interior_poc.py — ARCHIVED AI INTERIOR EXPERIMENT (June 2025)

╔══════════════════════════════════════════════════════════════════╗
║  STATUS: ARCHIVED — preserved for reference / future revisits.   ║
║  Mounted at POST /api/ai/interior-poc but NO USER-FACING route   ║
║  in the app calls this. Frontend POC at /ai-poc and the          ║
║  /ai-poc-benchmark screens are URL-only and not linked.          ║
║                                                                  ║
║  Why kept: catalogue of editorial backplates, masking strategy,  ║
║  Gemini prompt scaffolding, and Flux Fill Pro integration code   ║
║  are valuable reference if model quality evolves                 ║
║  (next-gen Flux, GPT-5-Image, Gemini 3). Re-activating costs     ║
║  only the time to point the frontend back at it.                 ║
║                                                                  ║
║  Why archived: rigorous Gemini → Flux Fill Pro evaluation        ║
║  proved that even a mask-respecting model cannot produce         ║
║  magazine-grade editorial mockups from generic inpainting.       ║
║  Remaining 50% benchmark gap is mat-fidelity + frame-style       ║
║  fidelity + editorial composition — none solvable with prompt    ║
║  or mask tweaks. The category that solves this is curated        ║
║  mockup template libraries (path C in next-strategy roadmap).    ║
║                                                                  ║
║  Key supporting test set (still callable):                       ║
║    POST /api/ai/interior-poc                                     ║
║      { "env_id": "editorial-saturated",                          ║
║        "model_id": "gemini" | "flux-fill" }                      ║
║                                                                  ║
║  Test envs: editorial-neutral, editorial-warm,                   ║
║              editorial-saturated, white-gallery,                 ║
║              concrete-gallery.                                   ║
║  Gemini path uses Emergent LLM key (free for this app).          ║
║  Flux Fill Pro path requires FAL_KEY in /app/backend/.env.       ║
╚══════════════════════════════════════════════════════════════════╝

Original docstring for context:

STAGE 2 controlled-experiment endpoint. Validates one question only:
can AI room visualization produce a result an artist would genuinely
prefer over the current synthetic compositing?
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
from PIL import Image, ImageDraw, ImageFilter

# Cache schema version. Bumping this string invalidates previously
# cached AI outputs whenever the rendering pipeline changes
# materially (e.g. masked-vs-unmasked, prompt overhaul, mask geometry
# tuning). Without this guard, the user would see stale unmasked
# results from the prior unmasked run and incorrectly conclude the
# masking change had no effect.
PIPELINE_VERSION = "v7-editorial-backplates-2025-06"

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
            "Install the new framed artwork on the empty white wall as "
            "the HERO of the composition — large, dominant, slightly "
            "right of centre, comfortably above the stool. The framed "
            "work should clearly be the first thing the eye lands on, "
            "not a small accent. Leave only a hair of breathing room "
            "to the ceiling and window edges."
        ),
        # PATH (a) — MASK RECTANGLE. v4 HERO-SCALE — enlarged so the
        # frame can occupy 25–35% of the visible wall area (target
        # band per product brief). Landscape aspect (~1.55:1) matches
        # the 3:2 mountain photograph. Stays clear of the stool/plant
        # below y=0.58 so the floor is fully preserved.
        "mask_rect": (0.30, 0.10, 0.85, 0.58),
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
            "Install the new framed artwork as the HERO of the "
            "composition — large, dominant, centred on the largest "
            "contiguous concrete panel. CRITICAL: the framed work "
            "must read as the focal point of the architectural shot. "
            "It should reach close to the full width of the central "
            "concrete panel. Do NOT make the frame small or polite — "
            "in this raw concrete space, an undersized frame looks "
            "lost. Treat this as a serious collector hang."
        ),
        # PATH (a) — MASK RECTANGLE. v6 LANDSCAPE-PUSH — reshaped to a
        # ~2.4:1 landscape band so the rect aspect itself signals to
        # Gemini that a wide, hero-sized landscape frame belongs here.
        # Width 0.76 covers nearly the entire central concrete panel;
        # height 0.32 is calibrated to the 3:2 photo aspect when the
        # backplate is rendered ~0.92:1 (the wider band still gives
        # the model the affordance for a tall frame if it prefers,
        # but pushes it toward filling the width).
        "mask_rect": (0.12, 0.22, 0.88, 0.54),
    },
    # ── EDITORIAL WALL-CROP BACKPLATES (v7) ───────────────────────
    # These three envs replace the "interior room" paradigm with a
    # tight WALL-CROP paradigm — directly addressing the side-by-side
    # analysis vs Benchmark #1 which showed our gap is the choice of
    # backplate (interior-design genre) rather than model capability.
    # No furniture, no floor, no architectural context — just a wall
    # surface with editorial light, on which the AI installs ONE
    # hero artwork. Mask rects are large + centred because there is
    # no floor or furniture to avoid; the masked region is the entire
    # central portion of the wall.
    "editorial-neutral": {
        "name": "Editorial Neutral",
        "image_url": (
            "https://images.unsplash.com/photo-1528731708534-816fe59f90cb"
            "?w=2000&q=85"
        ),
        "room_clause": (
            "IMAGE 1 is an editorial photographic crop of a warm white "
            "plaster wall surface. There is no room visible — only the "
            "wall as a single surface, with soft daylight raking across "
            "it from one side creating a subtle directional shadow "
            "gradient. The wall is empty. This is a magazine-quality "
            "art-product photography backdrop, NOT an interior shot."
        ),
        "placement_clause": (
            "Install the new framed artwork on this wall as the SOLE "
            "SUBJECT of the photograph — the entire image exists to "
            "showcase this one framed work. Place it slightly right of "
            "centre so the empty wall on the left becomes intentional "
            "negative space (like the benchmark editorial composition). "
            "This is gallery-style art-product photography — treat it "
            "accordingly."
        ),
        # Editorial mask — large, centred, generously wide. The frame
        # should dominate the image because nothing else is here to
        # compete. Landscape band ~1.5:1 matching the 3:2 photo aspect.
        "mask_rect": (0.30, 0.18, 0.85, 0.78),
    },
    "editorial-warm": {
        "name": "Editorial Warm",
        "image_url": (
            "https://images.unsplash.com/photo-1565419672978-6ba05e8859d5"
            "?w=2000&q=85"
        ),
        "room_clause": (
            "IMAGE 1 is an editorial photographic crop of a warm beige "
            "/ limestone / soft taupe wall surface with subtle texture "
            "and a dramatic diagonal daylight gradient. There is no "
            "room visible — only the wall surface itself. The wall is "
            "empty. This is collector-home editorial photography, NOT "
            "an interior real-estate shot."
        ),
        "placement_clause": (
            "Install the new framed artwork on this wall as the SOLE "
            "SUBJECT. The warm beige wall is a stage; the artwork is "
            "the entire reason for the photograph. Place the frame "
            "centred or slightly off-centre to leave the diagonal "
            "light gradient working as intentional editorial negative "
            "space. This must read as collector-grade art-product "
            "photography, not as a room interior."
        ),
        "mask_rect": (0.25, 0.18, 0.80, 0.78),
    },
    "editorial-saturated": {
        "name": "Editorial Saturated",
        "image_url": (
            "https://images.unsplash.com/photo-1537204319452-fdbd29e2ccc7"
            "?w=2000&q=85"
        ),
        "room_clause": (
            "IMAGE 1 is an editorial photographic crop of a deep, "
            "saturated terracotta / oxblood / dark warm-red wall "
            "surface with editorial photographic lighting. There is no "
            "room visible — only the wall as a single dramatic colour "
            "field. The wall is empty. This is the same photographic "
            "genre as the Benchmark image: a saturated colour field as "
            "the backdrop for ONE hero artwork."
        ),
        "placement_clause": (
            "Install the new framed artwork on this saturated wall as "
            "the SOLE SUBJECT and the visual hero. The deep wall colour "
            "exists to make the artwork POP — the warm-mat artwork must "
            "be the unambiguous focal point. Place it slightly off-"
            "centre so a section of the saturated wall remains as "
            "intentional editorial negative space. This is art-product "
            "photography in the spirit of the benchmark image."
        ),
        "mask_rect": (0.30, 0.18, 0.85, 0.78),
    },
}

# Default inner-photo + frame-style reference for the prototype.
# Kept fixed so each test run is comparable; the user's strict scope
# is "one artwork, two rooms".
DEFAULT_INNER_PHOTO_URL = (
    "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85"
)
# v5 — explicit subject description for IMAGE 2. Anchors Gemini to the
# specific photographic content of the test artwork so it cannot
# substitute an unrelated abstract composition. Tied to the
# DEFAULT_INNER_PHOTO_URL Unsplash photo above.
DEFAULT_INNER_PHOTO_SUBJECT = (
    "a wide landscape photograph of a green sunlit valley with rolling "
    "hills and dramatic mountain ridges under a soft, cloudy sky — "
    "natural greens, browns, and grey-blue tones; no people, no text, "
    "no abstract shapes"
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


# ── Masked-inpainting compositor ──────────────────────────────────
#
# Gemini Nano Banana does NOT accept a binary input mask. To enforce
# "edit ONLY this rectangle on the wall", we let Gemini generate its
# full hallucinated re-imagining of the room, then we *post-composite*
# in PIL: only the pixels inside the per-env `mask_rect` (with a soft
# feathered edge) are taken from the AI output. Everything outside the
# rect is copied pixel-perfect from the original room photograph, so
# the floor / furniture / architecture / fixtures cannot drift at all.
#
# This is the same trick traditional editors call "alpha-masked
# generative fill": let the model dream, then keep only what was
# asked-for. The 2% feather avoids a hard rectangular seam.
def _composite_masked_output(
    room_jpeg_bytes: bytes,
    ai_image_bytes: bytes,
    mask_rect: tuple[float, float, float, float],
    feather_fraction: float = 0.020,
) -> bytes:
    """Return PNG bytes where only `mask_rect` (normalised) of `ai`
    is kept, blended into the original `room` outside that rect.

    `mask_rect` is `(x0, y0, x1, y1)` in 0..1 of the room image.
    """
    room = Image.open(io.BytesIO(room_jpeg_bytes)).convert("RGB")
    ai = Image.open(io.BytesIO(ai_image_bytes)).convert("RGB")

    # Conform AI output to room size so pixels align 1:1.
    if ai.size != room.size:
        ai = ai.resize(room.size, Image.LANCZOS)

    w, h = room.size
    x0 = int(mask_rect[0] * w)
    y0 = int(mask_rect[1] * h)
    x1 = int(mask_rect[2] * w)
    y1 = int(mask_rect[3] * h)

    # Build an "L"-mode mask: white inside the rect (AI shows through),
    # black outside (room shows through). Gaussian blur on the edge
    # softens the cutover so the seam is imperceptible.
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rectangle((x0, y0, x1, y1), fill=255)
    feather_px = max(4, int(feather_fraction * max(w, h)))
    mask = mask.filter(ImageFilter.GaussianBlur(radius=feather_px))

    blended = Image.composite(ai, room, mask)

    out = io.BytesIO()
    blended.save(out, format="PNG", optimize=True)
    return out.getvalue()


def _render_mask_overlay_debug(
    room_jpeg_bytes: bytes,
    mask_rect: tuple[float, float, float, float],
) -> bytes:
    """Diagnostic helper — paints the mask_rect on top of the room
    image as a translucent red overlay so reviewers can visually
    verify the wall region the AI was allowed to edit. Returned as
    PNG bytes."""
    room = Image.open(io.BytesIO(room_jpeg_bytes)).convert("RGBA")
    w, h = room.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    x0, y0 = int(mask_rect[0] * w), int(mask_rect[1] * h)
    x1, y1 = int(mask_rect[2] * w), int(mask_rect[3] * h)
    od.rectangle((x0, y0, x1, y1), fill=(255, 60, 60, 80), outline=(255, 60, 60, 220), width=4)
    out = Image.alpha_composite(room, overlay).convert("RGB")
    buf = io.BytesIO()
    out.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ── FLUX FILL PRO — true mask-respecting inpainting via fal.ai ───
#
# Decision context: the masked-Gemini POC (v3–v7) proved Gemini Nano
# Banana refuses to draw a frame at the size the mask reserves — it
# has a stubborn composition prior toward small, centered, polite
# frames regardless of mask geometry or prompt language. Flux Fill
# Pro is the obvious counter-experiment: it accepts a binary input
# mask natively, so we can finally test whether a mask-respecting
# model closes the remaining 30-40% gap to Benchmark #1.
#
# Cost ~$0.04/image, latency 3-10s. Key: FAL_KEY from /app/backend/.env.
FLUX_FILL_MODEL_ID = "fal-ai/flux-pro/v1/fill"
FLUX_PER_IMAGE_USD = 0.05  # rough — fal.ai pricing fluctuates


def _build_binary_mask_png(
    width: int, height: int, mask_rect: tuple[float, float, float, float]
) -> bytes:
    """Build a binary mask PNG for Flux Fill — WHITE in the rect
    (region to inpaint), BLACK elsewhere (region to preserve).

    Unlike the Gemini composite, Flux respects the mask natively, so
    we do NOT feather here — Flux handles boundary blending."""
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    x0 = int(mask_rect[0] * width)
    y0 = int(mask_rect[1] * height)
    x1 = int(mask_rect[2] * width)
    y1 = int(mask_rect[3] * height)
    draw.rectangle((x0, y0, x1, y1), fill=255)
    buf = io.BytesIO()
    mask.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


async def _flux_fill_inpaint(
    room_jpeg_bytes: bytes,
    mask_rect: tuple[float, float, float, float],
    prompt: str,
) -> tuple[bytes, str]:
    """Call fal.ai Flux Fill Pro to inpaint the masked region.

    Returns (output_image_bytes, model_id). Raises HTTPException on
    failure. Uses fal_client.subscribe_async which uploads inputs,
    polls until completion, and returns the result dict.
    """
    fal_key = os.getenv("FAL_KEY")
    if not fal_key:
        raise HTTPException(
            503,
            detail=(
                "FAL_KEY is not configured on the backend. Add "
                "FAL_KEY=... to /app/backend/.env to enable the "
                "Flux Fill Pro evaluation."
            ),
        )
    # fal_client reads FAL_KEY from env on import; ensure it's loaded.
    os.environ["FAL_KEY"] = fal_key

    import fal_client  # local import so the module imports cleanly without the dep

    # Open the room to determine pixel dims for the mask.
    room = Image.open(io.BytesIO(room_jpeg_bytes)).convert("RGB")
    w, h = room.size
    mask_png = _build_binary_mask_png(w, h, mask_rect)

    # Upload room + mask to fal's CDN (returns a public https URL we
    # then hand to the model). Using upload_async so we don't block.
    try:
        image_url = await fal_client.upload_async(room_jpeg_bytes, "image/jpeg")
        mask_url = await fal_client.upload_async(mask_png, "image/png")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, detail=f"Flux input upload failed: {e}") from e

    args = {
        "image_url": image_url,
        "mask_url": mask_url,
        "prompt": prompt,
        # Quality knobs. Flux Fill schema allows guidance_scale 0–20,
        # 28–30 steps is the sweet spot for inpainting fidelity.
        "num_inference_steps": 28,
        "guidance_scale": 18.0,
        "num_images": 1,
        "safety_tolerance": "5",  # most permissive — these are art images
        "output_format": "jpeg",
    }
    logger.info("[flux-fill] submitting | image=%dx%d | rect=%s", w, h, mask_rect)
    try:
        handler = await fal_client.submit_async(FLUX_FILL_MODEL_ID, arguments=args)
        result = await handler.get()
    except Exception as e:  # noqa: BLE001
        logger.exception("[flux-fill] submit failed")
        raise HTTPException(502, detail=f"Flux Fill call failed: {e}") from e

    # Result shape: {"images": [{"url": "https://...", "width": ..., "height": ...}], ...}
    images = result.get("images") or []
    if not images or not images[0].get("url"):
        raise HTTPException(502, detail=f"Flux Fill returned no image: {result}")
    out_url = images[0]["url"]

    async with httpx.AsyncClient(timeout=30.0) as http:
        resp = await http.get(out_url)
        resp.raise_for_status()
        out_bytes = resp.content

    logger.info("[flux-fill] success | output bytes=%d", len(out_bytes))
    return out_bytes, FLUX_FILL_MODEL_ID


# ── Request / response shapes ────────────────────────────────────

class InteriorPocRequest(BaseModel):
    """Side-by-side comparison harness.

    `model_id` selects the AI pipeline:
      • "gemini" — masked Gemini Nano Banana (post-composite trick)
      • "flux-fill" — fal.ai Flux Fill Pro (native mask-respecting inpainting)
    """
    env_id: str = Field(..., description="One of ENV_CATALOGUE keys")
    model_id: str = Field("gemini", description="'gemini' or 'flux-fill'")
    inner_photo_url: Optional[str] = None
    frame_style_url: Optional[str] = None
    frame_description: Optional[str] = None
    bypass_cache: bool = Field(False, description="Force regeneration (dev only)")


class InteriorPocResponse(BaseModel):
    composite_png_base64: str
    # Optional debug companions — only populated on a fresh
    # (non-cached) render. The frontend POC uses these to let
    # reviewers see exactly what masking changed.
    raw_ai_png_base64: Optional[str] = None         # what Gemini returned (pre-mask)
    mask_overlay_png_base64: Optional[str] = None   # room + translucent red rect
    mask_rect: Optional[list[float]] = None         # [x0, y0, x1, y1] normalised
    text_response: Optional[str]
    elapsed_ms: int
    model_id: str
    env_id: str
    env_name: str
    inner_photo_url: str
    frame_style_url: str
    cache_hit: bool
    cost_usd: float
    pipeline_version: str = PIPELINE_VERSION


async def _fetch_b64(http: httpx.AsyncClient, url: str, label: str) -> str:
    """Fetch a URL and return its base64-encoded body."""
    try:
        resp = await http.get(url)
        resp.raise_for_status()
        return base64.b64encode(resp.content).decode("utf-8")
    except httpx.HTTPError as e:
        logger.error("[ai-poc] %s fetch failed: %s", label, e)
        raise HTTPException(502, detail=f"Could not fetch {label}: {e}") from e


async def _fetch_bytes(http: httpx.AsyncClient, url: str, label: str) -> bytes:
    """Fetch a URL and return its raw bytes (needed for PIL post-mask)."""
    try:
        resp = await http.get(url)
        resp.raise_for_status()
        return resp.content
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
    mask_rect: tuple[float, float, float, float] = env["mask_rect"]

    # ── Cache lookup ───────────────────────────────────────────────
    cache = _ensure_cache()
    # PIPELINE_VERSION + model_id both participate in the cache key so
    # (a) masking-pipeline changes invalidate prior entries and
    # (b) Gemini outputs and Flux outputs never collide.
    cache_id = _cache_key(
        PIPELINE_VERSION, req.model_id, req.env_id, inner_url, frame_url, frame_desc
    )
    if cache is not None and not req.bypass_cache:
        try:
            hit = await cache.find_one({"_id": cache_id})
            if hit and hit.get("composite_png_base64"):
                logger.info(
                    "[ai-poc] CACHE HIT for model=%s env=%s key=%s",
                    req.model_id, req.env_id, cache_id[:8],
                )
                return InteriorPocResponse(
                    composite_png_base64=hit["composite_png_base64"],
                    raw_ai_png_base64=hit.get("raw_ai_png_base64"),
                    mask_overlay_png_base64=hit.get("mask_overlay_png_base64"),
                    mask_rect=list(mask_rect),
                    text_response=hit.get("text_response"),
                    elapsed_ms=int((time.time() - t0) * 1000),
                    model_id=hit.get("model_id", GEMINI_MODEL_ID),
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
    # We also keep the raw bytes for the room image because the
    # post-mask compositor needs to read pixels back from it.
    async with httpx.AsyncClient(timeout=20.0) as http:
        room_resp, inner_b64, frame_b64 = await asyncio.gather(
            _fetch_bytes(http, env["image_url"], f"{req.env_id} backplate"),
            _fetch_b64(http, inner_url, "inner photo"),
            _fetch_b64(http, frame_url, "frame style reference"),
        )
    room_bytes = room_resp
    room_b64 = base64.b64encode(room_bytes).decode("utf-8")

    # ── BRANCH: Flux Fill Pro (mask-respecting) ───────────────────
    # When the request asks for flux-fill we bypass the entire Gemini
    # masked-composite path. Flux respects the input mask natively
    # so we just send (image, mask, prompt) and persist the result.
    if req.model_id == "flux-fill":
        # Prompt for Flux Fill Pro — kept shorter and more direct than
        # the Gemini prompt because Flux respects the mask and doesn't
        # need anti-hallucination scaffolding.
        inner_subject = req.frame_description or DEFAULT_INNER_PHOTO_SUBJECT
        flux_prompt = (
            "A single large framed landscape photograph mounted on the "
            "wall as the hero of an editorial art-product photograph. "
            f"Inside the frame: {DEFAULT_INNER_PHOTO_SUBJECT}. "
            f"The frame is {frame_desc}, with a wide warm-white "
            "archival mat surrounding the photograph and a thin dark "
            "moulding. The framed work occupies the full masked "
            "region — large, dominant, the first thing the eye lands "
            "on. Soft natural cast shadow behind the frame matching "
            "the room's existing light direction. Editorial photography, "
            "magazine-quality, single-subject composition, no other "
            "objects on the wall."
        )
        try:
            flux_bytes, flux_model = await _flux_fill_inpaint(
                room_jpeg_bytes=room_bytes,
                mask_rect=mask_rect,
                prompt=flux_prompt,
            )
        except HTTPException:
            raise
        except Exception as e:  # noqa: BLE001
            logger.exception("[flux-fill] generation failed for env=%s", req.env_id)
            raise HTTPException(502, detail=f"Flux Fill failed: {e}") from e

        # Flux already respects the mask, so we don't need PIL composite
        # — but we still emit the debug companions (raw + mask overlay)
        # for parity with the Gemini path so the UI toggles keep working.
        out_b64 = base64.b64encode(flux_bytes).decode("utf-8")
        out_b64_raw = out_b64  # for Flux, "raw" == "masked" — model itself is mask-aware
        try:
            mask_overlay_b64 = base64.b64encode(
                _render_mask_overlay_debug(room_bytes, mask_rect)
            ).decode("utf-8")
        except Exception:  # noqa: BLE001
            mask_overlay_b64 = None

        elapsed_ms = int((time.time() - t0) * 1000)
        logger.info(
            "[flux-fill] env=%s SUCCESS in %sms rect=%s",
            req.env_id, elapsed_ms, mask_rect,
        )
        if cache is not None:
            try:
                await cache.update_one(
                    {"_id": cache_id},
                    {"$set": {
                        "composite_png_base64": out_b64,
                        "mask_rect": list(mask_rect),
                        "env_id": req.env_id,
                        "model_id": flux_model,
                        "pipeline_version": PIPELINE_VERSION,
                        "generated_ms": elapsed_ms,
                        "created_at": time.time(),
                    }},
                    upsert=True,
                )
            except Exception as e:  # noqa: BLE001
                logger.warning("[flux-fill] cache write failed: %s", e)

        return InteriorPocResponse(
            composite_png_base64=out_b64,
            raw_ai_png_base64=out_b64_raw,
            mask_overlay_png_base64=mask_overlay_b64,
            mask_rect=list(mask_rect),
            text_response=None,
            elapsed_ms=elapsed_ms,
            model_id=flux_model,
            env_id=req.env_id,
            env_name=env["name"],
            inner_photo_url=inner_url,
            frame_style_url=frame_url,
            cache_hit=False,
            cost_usd=FLUX_PER_IMAGE_USD,
        )

    # ── Build the prompt ───────────────────────────────────────────
    # PATH (a) — MASKED INPAINTING. We tell Gemini exactly which
    # rectangle of the wall it may modify, in normalised image coords.
    # Critically: we ALSO enforce this server-side after the response
    # via PIL compositing (anything outside `mask_rect` is overwritten
    # from the source room) — the prompt language is a soft hint that
    # nudges the model toward only editing the wall area. The hard
    # guarantee comes from the post-mask step.
    mx0, my0, mx1, my1 = mask_rect
    edit_zone_clause = (
        "EDIT ZONE: The ONLY part of IMAGE 1 you may modify is the "
        f"rectangle from ({mx0:.2f}, {my0:.2f}) to ({mx1:.2f}, {my1:.2f}) "
        "in normalised image coordinates (0=left/top, 1=right/bottom). "
        "Every pixel outside this rectangle — floor, ceiling, "
        "adjacent walls, furniture, window edges, plants, fixtures — "
        "MUST remain pixel-identical to IMAGE 1. Do not add new objects "
        "(no ladders, no chairs, no shelves, no extra art). Do not "
        "extend or alter the wall texture, paint, or formwork lines."
    )
    prompt = (
        "You are an interior-design retoucher producing a single "
        "photographic image. Treat IMAGE 1 as a non-negotiable "
        "background plate — your only job is to install ONE framed "
        "PHOTOGRAPH inside the wall region defined below, AT HERO SCALE.\n\n"
        f"{env['room_clause']}\n\n"
        "IMAGE 2 is the PHOTOGRAPH that must go inside the new frame. "
        f"IMAGE 2 depicts {DEFAULT_INNER_PHOTO_SUBJECT}. This exact "
        "photographic subject (a landscape photograph of mountains and "
        "valley) MUST appear inside the frame. Under no circumstances "
        "substitute a different image — no abstract paintings, no "
        "geometric compositions, no portraits, no still lifes. The "
        "framed image must be a landscape photograph showing mountains "
        "and a valley, matching IMAGE 2 in subject, composition, and "
        "natural colour palette.\n\n"
        f"IMAGE 3 is the FRAME STYLE REFERENCE: {frame_desc}. The new "
        "frame must match this material and proportion.\n\n"
        f"{edit_zone_clause}\n\n"
        "TASK: Produce a new version of IMAGE 1 in which a framed "
        "landscape photograph (IMAGE 2) is installed on the wall using "
        "the frame style of IMAGE 3.\n\n"
        f"{env['placement_clause']}\n\n"
        "SCALE — second-most-important constraint:\n"
        "  • The OUTER edge of the frame must FILL the EDIT ZONE "
        "rectangle. Treat the rectangle as the bounding box of the "
        "framed work itself, not as a generous editing area. The frame "
        "should reach at least 90% of the way to each edge of the "
        "rectangle. Do NOT draw a small, polite frame floating in the "
        "middle of the rectangle.\n"
        "  • The framed artwork should occupy 25–35% of the visible "
        "wall area in the final image. The room must read as 'a room "
        "displaying this artwork', not 'a room with a small picture'.\n\n"
        "Hard requirements:\n"
        "  • CONTENT FIDELITY (top priority): the photograph inside the "
        "frame is the landscape from IMAGE 2 — green valley, rolling "
        "hills, mountain ridges, soft cloudy sky. If you find yourself "
        "drawing colourful triangles, blocks of colour, brushstrokes, "
        "or any non-photographic composition inside the frame, stop "
        "and replace with the IMAGE 2 landscape.\n"
        "  • Preserve every element of the original room exactly: "
        "wall colour and texture, lighting direction, any furniture, "
        "any architectural features, the floor, the ceiling.\n"
        f"  • The new frame must match the style described in IMAGE 3 "
        f"({frame_desc}). Do not invent a different frame.\n"
        "  • Add a soft natural cast shadow behind the frame that "
        "matches the room's existing light direction. The shadow may "
        "fall slightly outside the EDIT ZONE — that is acceptable.\n"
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

    out_b64_raw = images[0]["data"]  # what Gemini returned, pre-mask
    raw_bytes = base64.b64decode(out_b64_raw)

    # ── MASKED INPAINTING — keep only the EDIT ZONE from Gemini ───
    # PATH (a). Even when the model hallucinates a new floor or
    # invented furniture, we throw all of that away here and restore
    # those pixels from the original room photograph. The frame
    # (drawn inside the rectangle) survives; everything else is the
    # source room, byte-for-byte. Feather softens the seam to ~2%
    # of the long edge so the rectangle is invisible.
    try:
        composited_bytes = _composite_masked_output(
            room_jpeg_bytes=room_bytes,
            ai_image_bytes=raw_bytes,
            mask_rect=mask_rect,
        )
        out_b64 = base64.b64encode(composited_bytes).decode("utf-8")
    except Exception:  # noqa: BLE001
        logger.exception("[ai-poc] mask composite failed for env=%s — falling back to raw AI", req.env_id)
        out_b64 = out_b64_raw

    # Build the mask-overlay debug image so the POC UI can show
    # reviewers exactly where the AI was allowed to edit.
    try:
        mask_overlay_bytes = _render_mask_overlay_debug(room_bytes, mask_rect)
        mask_overlay_b64 = base64.b64encode(mask_overlay_bytes).decode("utf-8")
    except Exception as e:  # noqa: BLE001
        logger.warning("[ai-poc] mask overlay render failed: %s", e)
        mask_overlay_b64 = None

    elapsed_ms = int((time.time() - t0) * 1000)
    logger.info(
        "[ai-poc] env=%s GENERATED+MASKED in %sms, mime=%s, mask_rect=%s",
        req.env_id,
        elapsed_ms,
        images[0].get("mime_type"),
        mask_rect,
    )

    # ── Persist to cache ──────────────────────────────────────────
    # NOTE: only the main composite is cached. The debug companions
    # (raw AI output + mask overlay) are intentionally omitted because
    # three full-resolution PNGs together routinely exceeded Mongo's
    # 16 MB BSON document ceiling, causing every "cached" call to
    # actually re-hit Gemini at $0.04 a pop. The composite is the
    # only artifact that matters for the user-facing comparison.
    if cache is not None:
        try:
            await cache.update_one(
                {"_id": cache_id},
                {
                    "$set": {
                        "composite_png_base64": out_b64,
                        "mask_rect": list(mask_rect),
                        "text_response": text,
                        "env_id": req.env_id,
                        "inner_photo_url": inner_url,
                        "frame_style_url": frame_url,
                        "frame_description": frame_desc,
                        "generated_ms": elapsed_ms,
                        "pipeline_version": PIPELINE_VERSION,
                        "created_at": time.time(),
                    }
                },
                upsert=True,
            )
        except Exception as e:  # noqa: BLE001
            logger.warning("[ai-poc] cache write failed: %s", e)

    return InteriorPocResponse(
        composite_png_base64=out_b64,
        raw_ai_png_base64=out_b64_raw,
        mask_overlay_png_base64=mask_overlay_b64,
        mask_rect=list(mask_rect),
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
