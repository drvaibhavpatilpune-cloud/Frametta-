"""
ai_designer.py — AI Interior Designer (sprint 2026-06-23-x).

Powered by Gemini 3.1 Pro (preview) via the Emergent universal LLM
key. The user supplies two photographs:
  1. wall_image_base64    — a snapshot of the empty wall they want
                            to decorate (couch / sofa / sideboard
                            usually visible for scale).
  2. artwork_image_base64 — the artwork they intend to print and
                            hang on that wall.

Gemini reads both and returns a STRICT JSON object describing how
the artwork should be framed and arranged in that specific room:

    {
      "frames":  [ {id, name, reason}, … 3 entries ],
      "mats":    [ {color_hex, name, reason}, … 3 entries ],
      "layout":  "single" | "gallery-wall" | "diptych" | "triptych",
      "furniture_style":  "<short search string for matching decor>"
    }

The frame `id` values are drawn from the live `/api/frames` catalog
so the recommendation cards can deep-link the user straight back
into Mockup Studio with the suggested frame preselected.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
import logging
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("ai_designer")
logger.setLevel(logging.INFO)

router = APIRouter(prefix="/api/ai", tags=["ai-designer"])

# ── Request / response wire types ───────────────────────────────


class DesignerRequest(BaseModel):
    wall_image_base64: str = Field(
        ...,
        description=(
            "Base64-encoded JPEG/PNG/WEBP of the empty wall. No "
            "`data:` prefix — just the raw base64 payload."
        ),
    )
    artwork_image_base64: str = Field(
        ...,
        description=(
            "Base64-encoded JPEG/PNG/WEBP of the artwork to frame. "
            "No `data:` prefix."
        ),
    )
    # Optional hint string ("modern", "boho", "minimalist"…) — when
    # present, prepended to the prompt as a stylistic anchor so the
    # designer leans into the user's stated taste.
    style_hint: Optional[str] = Field(
        default=None,
        max_length=160,
        description="Optional free-text style hint from the user.",
    )


class FrameRec(BaseModel):
    id: str
    name: str
    reason: str


class MatRec(BaseModel):
    color_hex: str
    name: str
    reason: str


class DesignerResponse(BaseModel):
    frames: List[FrameRec]
    mats: List[MatRec]
    layout: str  # "single" | "gallery-wall" | "diptych" | "triptych"
    furniture_style: str
    # Free-text one-paragraph rationale Gemini wrote to justify the
    # set as a whole. Used as the lead copy on the result screen.
    summary: str
    request_id: str
    model: str
    elapsed_ms: int


# ── Helpers ─────────────────────────────────────────────────────


def _strip_data_url(payload: str) -> str:
    """Tolerate `data:image/png;base64,XXXX` style payloads."""
    if not isinstance(payload, str):
        return payload
    p = payload.strip()
    if p.startswith("data:") and "," in p:
        return p.split(",", 1)[1]
    return p


def _validate_b64(label: str, payload: str) -> str:
    payload = _strip_data_url(payload)
    if not payload or len(payload) < 100:
        raise HTTPException(
            status_code=400,
            detail=f"{label}: base64 payload missing or too small.",
        )
    try:
        # decode just enough to validate — don't keep the bytes.
        # `validate=True` rejects payloads containing non-alphabet
        # characters (the default behaviour silently strips them and
        # would let "not-base64!!!" sail through as 135 garbage bytes,
        # surfacing later as a 502 from Gemini instead of a clean 400).
        base64.b64decode(payload[:2048], validate=True)
    except (binascii.Error, ValueError) as err:
        raise HTTPException(
            status_code=400,
            detail=f"{label}: invalid base64 payload ({err}).",
        ) from err
    return payload


def _extract_json_blob(text: str) -> Dict[str, Any]:
    """Pull the first JSON object out of an LLM text response.

    Gemini occasionally wraps its JSON in ```json fences or includes
    a short preface ("Sure, here's …"). We strip both, then locate
    the outermost `{ … }` block and `json.loads` it.
    """
    if not text:
        raise ValueError("empty LLM response")

    # 1. drop ``` fences
    fenced = re.search(r"```(?:json)?\s*([\s\S]+?)```", text, re.IGNORECASE)
    candidate = fenced.group(1).strip() if fenced else text.strip()

    # 2. locate outermost { … }
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start < 0 or end < 0 or end <= start:
        raise ValueError("no JSON object detected in LLM output")
    blob = candidate[start : end + 1]
    return json.loads(blob)


def _coerce_response(
    parsed: Dict[str, Any], known_frame_ids: List[str]
) -> Dict[str, Any]:
    """Normalize Gemini's JSON to our wire schema.

    - clamps `frames` and `mats` to exactly 3 entries each
    - rewrites unknown frame ids → nearest known id
    - normalizes layout to the 4 enumerated values
    """
    frames = parsed.get("frames") or []
    mats = parsed.get("mats") or []

    def _take3(items: List[Any]) -> List[Any]:
        clean = [x for x in items if isinstance(x, dict)]
        return (clean + [None, None, None])[:3]

    # Frames — coerce id to known catalog entry
    normalized_frames: List[Dict[str, str]] = []
    for f in _take3(frames):
        if not f:
            f = {}
        raw_id = str(f.get("id") or "").strip()
        if raw_id not in known_frame_ids and known_frame_ids:
            # naive nearest-match by substring inclusion, falls back
            # to first known id so the UI always has a working link.
            match = next(
                (
                    fid
                    for fid in known_frame_ids
                    if raw_id and raw_id.lower() in fid.lower()
                ),
                None,
            )
            if not match:
                match = next(
                    (
                        fid
                        for fid in known_frame_ids
                        if fid.lower() in raw_id.lower()
                    ),
                    None,
                )
            raw_id = match or known_frame_ids[0]
        normalized_frames.append(
            {
                "id": raw_id or (known_frame_ids[0] if known_frame_ids else ""),
                "name": str(f.get("name") or raw_id or "Recommended frame"),
                "reason": str(f.get("reason") or ""),
            }
        )

    # Mats — coerce color_hex to a #RRGGBB string
    hex_re = re.compile(r"^#[0-9A-Fa-f]{6}$")
    normalized_mats: List[Dict[str, str]] = []
    for m in _take3(mats):
        if not m:
            m = {}
        raw_hex = str(m.get("color_hex") or "").strip()
        if not hex_re.match(raw_hex):
            # also accept rgb() / 3-digit hex — strip to neutral cream
            shorthand = re.match(r"^#([0-9A-Fa-f]{3})$", raw_hex)
            if shorthand:
                triple = shorthand.group(1)
                raw_hex = "#" + "".join(c + c for c in triple)
            else:
                raw_hex = "#F5F2E9"
        normalized_mats.append(
            {
                "color_hex": raw_hex.upper(),
                "name": str(m.get("name") or "Recommended mat"),
                "reason": str(m.get("reason") or ""),
            }
        )

    # Layout — normalize
    layout_raw = str(parsed.get("layout") or "single").lower().strip()
    allowed = {"single", "gallery-wall", "diptych", "triptych"}
    layout = layout_raw if layout_raw in allowed else "single"

    furniture_style = str(parsed.get("furniture_style") or "modern minimalist")
    summary = str(parsed.get("summary") or "")

    return {
        "frames": normalized_frames,
        "mats": normalized_mats,
        "layout": layout,
        "furniture_style": furniture_style,
        "summary": summary,
    }


def _build_prompt(
    known_frame_ids: List[str], style_hint: Optional[str]
) -> str:
    style_line = (
        f"User stylistic preference: {style_hint.strip()}.\n"
        if style_hint and style_hint.strip()
        else ""
    )
    frame_options = ", ".join(known_frame_ids[:30])
    return (
        "You are an expert interior designer specializing in framing and "
        "wall art curation. You will be shown two images:\n"
        "  1. The first image is an EMPTY WALL in a user's room (any "
        "visible furniture, light, and palette are relevant cues).\n"
        "  2. The second image is the ARTWORK the user wants to frame "
        "and hang on that wall.\n\n"
        f"{style_line}"
        "Recommend the optimal framing, matting, and arrangement for "
        "this specific wall and artwork. Return STRICT JSON ONLY — no "
        "prose, no markdown fences. The JSON object must conform to "
        "this exact schema:\n"
        "{\n"
        '  "frames": [\n'
        '    {"id": "<frame-id from the catalog list below>",\n'
        '     "name": "<human-readable frame name>",\n'
        '     "reason": "<1 short sentence explaining the fit>"},\n'
        "    … exactly 3 entries\n"
        "  ],\n"
        '  "mats": [\n'
        '    {"color_hex": "#RRGGBB",\n'
        '     "name": "<short mat name e.g. Soft Cream>",\n'
        '     "reason": "<1 short sentence>"},\n'
        "    … exactly 3 entries\n"
        "  ],\n"
        '  "layout": "single" | "gallery-wall" | "diptych" | "triptych",\n'
        '  "furniture_style": "<3-6 word search string for matching decor, '
        'e.g. \'walnut mid-century console\'>",\n'
        '  "summary": "<1 paragraph (2-4 sentences) overall rationale>"\n'
        "}\n\n"
        "CONSTRAINTS:\n"
        f"- Pick frame `id` values ONLY from this catalog list: {frame_options}.\n"
        "- Mats must complement the artwork's dominant tones AND the "
        "wall's surrounding colors. Avoid mat colors that clash with "
        "visible furniture upholstery or wall paint.\n"
        "- The `layout` choice should reflect the wall proportions. "
        "Wide blank walls → consider gallery-wall or triptych; narrow "
        "or accent walls → single is usually best.\n"
        "- `furniture_style` should be specific enough to search a "
        "home-decor marketplace (Wayfair / West Elm style).\n"
        "- Output ONLY the JSON object. No commentary, no fences."
    )


# ── Frame catalog access ────────────────────────────────────────


def _known_frame_ids() -> List[str]:
    """Pull the current frame catalog ids — best-effort, falls back
    to a small hand-picked default set if catalogue is uninitialised."""
    try:
        # `catalogue` is the same module server.py uses.
        import catalogue  # type: ignore

        frames = []
        if hasattr(catalogue, "get_frames"):
            frames = catalogue.get_frames() or []
        elif hasattr(catalogue, "FRAMES"):
            frames = getattr(catalogue, "FRAMES", []) or []
        ids = [f.get("id") for f in frames if isinstance(f, dict) and f.get("id")]
        if ids:
            return ids
    except Exception as err:  # pragma: no cover — defensive
        logger.warning("ai_designer: catalogue fallback (%s)", err)
    return [
        "gallery-black",
        "gallery-black-wide",
        "charcoal-black",
        "gallery-white",
        "warm-white",
        "natural-oak",
        "walnut-classic",
        "champagne-gold",
        "matte-silver",
        "floating-walnut",
    ]


# ── Route ───────────────────────────────────────────────────────


@router.post("/designer", response_model=DesignerResponse)
async def ai_designer(req: DesignerRequest) -> DesignerResponse:
    request_id = uuid.uuid4().hex[:12]
    started = time.perf_counter()
    logger.info("[ai_designer] %s — request received", request_id)

    wall_b64 = _validate_b64("wall_image_base64", req.wall_image_base64)
    art_b64 = _validate_b64("artwork_image_base64", req.artwork_image_base64)

    api_key = os.environ.get("EMERGENT_LLM_KEY") or ""
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="EMERGENT_LLM_KEY is not configured on the server.",
        )

    # Lazy import so the backend boots even if the SDK is bumped.
    try:
        from emergentintegrations.llm.chat import (  # type: ignore
            LlmChat,
            UserMessage,
            ImageContent,
        )
    except Exception as err:
        logger.exception("[ai_designer] %s — emergentintegrations import failed", request_id)
        raise HTTPException(
            status_code=500,
            detail=f"emergentintegrations not available: {err}",
        ) from err

    known_ids = _known_frame_ids()
    prompt_text = _build_prompt(known_ids, req.style_hint)

    chat = LlmChat(
        api_key=api_key,
        session_id=f"ai-designer-{request_id}",
        system_message=(
            "You are a senior gallery curator and interior designer. "
            "You output strict JSON only — never prose."
        ),
    ).with_model("gemini", "gemini-3.1-pro-preview")

    user_message = UserMessage(
        text=prompt_text,
        file_contents=[
            ImageContent(image_base64=wall_b64),
            ImageContent(image_base64=art_b64),
        ],
    )

    # Single-shot non-streaming call: we want one structured JSON
    # blob back, not a token stream for UI rendering.
    #
    # Upstream timeout guard (sprint 2026-06-23-x): wrap the Gemini
    # call in `asyncio.wait_for` with a 55 s hard ceiling. The Pro
    # vision model usually returns in 8 – 25 s; anything longer means
    # an upstream bottleneck (slow cellular, Gemini queue, etc).
    # Returning a clean 504 keeps the client UX predictable instead
    # of letting the request hang for the full 60 s frontend fetch
    # budget and surface as a vague network error.
    try:
        response_text = await asyncio.wait_for(
            chat.send_message(user_message),
            timeout=55.0,
        )
    except asyncio.TimeoutError:
        logger.error(
            "[ai_designer] %s — Gemini call exceeded 55s upstream timeout",
            request_id,
        )
        raise HTTPException(
            status_code=504,
            detail="Upstream design analysis timed out. Please retry.",
        )
    except Exception as err:
        logger.exception("[ai_designer] %s — Gemini call failed", request_id)
        raise HTTPException(
            status_code=502,
            detail=f"Gemini call failed: {err}",
        ) from err

    if not isinstance(response_text, str):
        response_text = str(response_text)

    try:
        parsed = _extract_json_blob(response_text)
    except Exception as err:
        logger.error(
            "[ai_designer] %s — JSON parse failed: %s\nraw=%s",
            request_id,
            err,
            response_text[:600],
        )
        raise HTTPException(
            status_code=502,
            detail=f"LLM returned malformed JSON: {err}",
        ) from err

    normalized = _coerce_response(parsed, known_ids)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    logger.info(
        "[ai_designer] %s — ok (%d ms, layout=%s, frames=%d, mats=%d)",
        request_id,
        elapsed_ms,
        normalized["layout"],
        len(normalized["frames"]),
        len(normalized["mats"]),
    )

    return DesignerResponse(
        **normalized,
        request_id=request_id,
        model="gemini-3.1-pro-preview",
        elapsed_ms=elapsed_ms,
    )


@router.get("/designer/health")
async def ai_designer_health() -> Dict[str, Any]:
    """Lightweight health probe — confirms the env key + import path
    without burning an LLM call."""
    api_key_set = bool(os.environ.get("EMERGENT_LLM_KEY"))
    try:
        import emergentintegrations  # noqa: F401  # type: ignore
        sdk_ok = True
    except Exception:
        sdk_ok = False
    return {
        "ok": api_key_set and sdk_ok,
        "emergent_llm_key": api_key_set,
        "emergentintegrations": sdk_ok,
        "model": "gemini-3.1-pro-preview",
        "catalog_size": len(_known_frame_ids()),
    }
