"""
ai_interior_poc.py — Controlled-experiment endpoint for proving (or
disproving) whether AI image composition can dramatically outperform
the current Interior Visualization architecture.

SCOPE — DELIBERATELY MINIMAL.
This is a one-shot proof-of-concept. Per user mandate:
    "I do not want a full implementation yet.
     I want a proof-of-concept that demonstrates whether AI can
     fundamentally outperform the current interior architecture."

No persistence. No retries. No multi-room support. No fallback chain.
One endpoint, one model, one prompt, brutally honest first-pass output.

Pipeline:
    1. Receive the user's FRAMED-ARTWORK PNG (base64). This is the
       <FramedPhoto> render of the user's chosen frame + mat + photo,
       captured client-side.
    2. Fetch the room backplate. We use the SAME backplate as the
       current shipped UX (living-room-hero) so the comparison is
       apples-to-apples — only the rendering system changes.
    3. Send both images + an installation-realism prompt to Gemini
       Nano Banana (gemini-3.1-flash-image-preview).
    4. Return the composited PNG (base64) + timing + the room photo
       we used so the frontend can stack them as LEFT vs RIGHT.

The prompt is intentionally written for ONE-SHOT realism — the user
explicitly prohibited "run multiple attempts and only show the
winner". Whatever the model returns on the first call is what gets
returned.
"""

import asyncio
import base64
import logging
import os
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
import httpx
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/ai", tags=["ai-poc"])

# ── Reference room photograph ─────────────────────────────────────
# Same backplate the live Interior Visualization uses for the
# "living-room-hero" frame-replacement environment. Using the SAME
# photo eliminates room-choice as a confounding variable in the A/B.
#
# Source: Unsplash photo-1585264550248-1778be3b6368 (Spacejoy collection).
ROOM_BACKPLATE_URL = (
    "https://images.unsplash.com/photo-1585264550248-1778be3b6368?q=85&fm=jpg&w=1600"
)

# Gemini 2.5 Flash Image (Nano Banana) — chosen for multi-image
# composition quality. The "3.1-flash-image-preview" id is per the
# emergent playbook for the current Nano Banana model.
# Frame style reference photograph.
# We give Gemini a real photo of a Scandinavian/natural-oak frame with
# a cream archival mat so it constructs the user's CHOSEN frame style
# faithfully instead of inventing a frame from a text description. This
# is what makes the comparison meaningful — concern #1 ("chosen frame
# doesn't match") is exactly what the AI must defeat. If the model can
# faithfully reproduce this frame style on the room wall, the AI path
# clears the bar; if it invents a different frame, the AI path fails
# the same test the current architecture fails.
FRAME_STYLE_REFERENCE_URL = (
    "https://images.unsplash.com/photo-1554188248-986adbb73be4?w=1200&q=85"
)

# Inner-photo URL (the photograph that goes inside the frame).
# A landscape mountain photo — same source the frontend renders into
# the current pipeline so both sides are testing the same artwork.
DEFAULT_INNER_PHOTO_URL = (
    "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85"
)

# Gemini 2.5 Flash Image (Nano Banana) — chosen for multi-image
# composition quality. The "3.1-flash-image-preview" id is per the
# emergent playbook for the current Nano Banana model.
GEMINI_MODEL_ID = "gemini-3.1-flash-image-preview"


class InteriorPocRequest(BaseModel):
    """POC inputs.

    For the smallest-possible-test (per user mandate), every input is
    optional and defaults to a hardcoded reference setup. Posting an
    empty body `{}` runs the canonical experiment:
      • room        = living-room-hero backplate (current shipped UX)
      • inner photo = landscape mountain photograph
      • frame style = Scandinavian / natural oak with archival cream mat
    """
    inner_photo_url: str | None = Field(
        None,
        description="Override the inner photograph URL (defaults to the mountain landscape)",
    )
    frame_style_url: str | None = Field(
        None,
        description="Override the frame-style reference URL (defaults to Scandinavian oak)",
    )
    prompt_extras: str | None = Field(
        None,
        description="Optional supplementary instruction (kept opt-in for baseline parity)",
    )


class InteriorPocResponse(BaseModel):
    """Composite PNG + diagnostic timing."""
    composite_png_base64: str
    text_response: str | None
    elapsed_ms: int
    model_id: str
    room_url: str
    inner_photo_url: str
    frame_style_url: str


async def _fetch_b64(http: httpx.AsyncClient, url: str, label: str) -> str:
    """Fetch a URL and return its base64-encoded body. Surfaces a 502
    immediately on network failure so the caller knows precisely which
    of the three inputs failed."""
    try:
        resp = await http.get(url)
        resp.raise_for_status()
        return base64.b64encode(resp.content).decode("utf-8")
    except httpx.HTTPError as e:
        logger.error("[ai-poc] %s fetch failed: %s", label, e)
        raise HTTPException(502, detail=f"Could not fetch {label}: {e}") from e


@router.post("/interior-poc", response_model=InteriorPocResponse)
async def interior_poc(req: InteriorPocRequest) -> InteriorPocResponse:
    """One-shot Gemini Nano Banana composition.

    Brutally honest — whatever the model returns on the first call is
    what the user sees. No retries, no curation."""
    t0 = time.time()

    inner_url = req.inner_photo_url or DEFAULT_INNER_PHOTO_URL
    frame_url = req.frame_style_url or FRAME_STYLE_REFERENCE_URL

    # ── 1. Fetch all three inputs in parallel ─────────────────────
    async with httpx.AsyncClient(timeout=20.0) as http:
        room_b64, inner_b64, frame_b64 = await asyncio.gather(
            _fetch_b64(http, ROOM_BACKPLATE_URL, "room backplate"),
            _fetch_b64(http, inner_url, "inner photo"),
            _fetch_b64(http, frame_url, "frame style reference"),
        )

    # ── 2. Build the prompt ────────────────────────────────────────
    # Three images, one task. Each clause defends against a specific
    # failure of the current architecture:
    #
    #   • IMAGE 1 = the room (preserved verbatim)
    #   • IMAGE 2 = the photograph that goes inside the new frame
    #               (concern #2: artwork must look INSTALLED, not pasted)
    #   • IMAGE 3 = the frame style the user CHOSE (concern #1: the
    #               chosen frame must actually appear in the render)
    #
    # The prompt explicitly disallows the AI from inventing a different
    # frame or different artwork. Per user's "do not retouch / do not
    # run multiple attempts" mandate, we don't sanity-check the output
    # client-side — the first generation is what gets evaluated.
    base_prompt = (
        "You are an interior-design retoucher producing a single "
        "photographic image.\n\n"
        "IMAGE 1 is a living-room photograph with an existing framed "
        "artwork on the wall above the gray sofa.\n\n"
        "IMAGE 2 is the PHOTOGRAPH that must go inside the new frame "
        "on the wall.\n\n"
        "IMAGE 3 is the FRAME STYLE REFERENCE: a natural light-oak "
        "wooden frame with a cream archival mat. The new frame must "
        "match this style.\n\n"
        "TASK: Produce a new version of IMAGE 1 in which the existing "
        "framed artwork above the sofa is REPLACED by a new framed "
        "artwork. The new framed artwork must be constructed from "
        "IMAGE 2 (as the photograph) and IMAGE 3 (as the frame and "
        "mat style).\n\n"
        "Hard requirements:\n"
        "  • Preserve every element of the original room exactly: "
        "    the gray sofa, cream pillows, dark mid-century floor lamp, "
        "    styled vase, wall colour, floor, console, and overall "
        "    lighting.\n"
        "  • Replace ONLY the framed picture on the wall above the "
        "    sofa. Nothing else in the room changes.\n"
        "  • The new frame must be a natural light-oak wooden moulding "
        "    with a generous cream archival mat — matching IMAGE 3. "
        "    Do NOT use the original black frame from IMAGE 1.\n"
        "  • The photograph inside the frame must be the landscape in "
        "    IMAGE 2 (mountain landscape). Do not invent a different "
        "    image.\n"
        "  • The new frame's scale on the wall should be similar to "
        "    the original — a normal framed print above a sofa.\n"
        "  • Add a soft natural cast shadow behind the frame, matching "
        "    the room's existing lighting direction.\n"
        "  • The oak moulding should pick up the room's warm ambient "
        "    light naturally. Do not recolour the photograph inside.\n"
        "  • Output one photographic image. No captions, no text, no "
        "    watermarks, no borders, no UI overlays."
    )

    if req.prompt_extras:
        prompt = base_prompt + "\n\nAdditional notes:\n" + req.prompt_extras.strip()
    else:
        prompt = base_prompt

    # ── 3. Call Gemini Nano Banana ─────────────────────────────────
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
    except ImportError as e:
        logger.error("[ai-poc] emergentintegrations missing: %s", e)
        raise HTTPException(
            500,
            detail="emergentintegrations not installed",
        ) from e

    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(500, detail="EMERGENT_LLM_KEY missing in backend env")

    session_id = f"interior-poc-{int(t0 * 1000)}"
    chat = (
        LlmChat(
            api_key=api_key,
            session_id=session_id,
            system_message="You are an expert photo retoucher.",
        )
        .with_model("gemini", GEMINI_MODEL_ID)
        .with_params(modalities=["image", "text"])
    )

    # File order must match prompt's IMAGE 1 / IMAGE 2 / IMAGE 3 refs.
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
    except Exception as e:  # noqa: BLE001 — POC, surface any failure
        logger.exception("[ai-poc] Gemini call failed")
        raise HTTPException(502, detail=f"Gemini call failed: {e}") from e

    if not images:
        raise HTTPException(
            502,
            detail=f"Gemini returned no image. Text response: {(text or '(empty)')[:300]}",
        )

    out_b64 = images[0]["data"]
    elapsed_ms = int((time.time() - t0) * 1000)
    logger.info(
        "[ai-poc] generated composite in %sms, mime=%s",
        elapsed_ms,
        images[0].get("mime_type"),
    )

    return InteriorPocResponse(
        composite_png_base64=out_b64,
        text_response=text,
        elapsed_ms=elapsed_ms,
        model_id=GEMINI_MODEL_ID,
        room_url=ROOM_BACKPLATE_URL,
        inner_photo_url=inner_url,
        frame_style_url=frame_url,
    )
