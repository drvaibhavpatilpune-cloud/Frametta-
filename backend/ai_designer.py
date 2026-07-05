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

from constants.mat_colors import MAT_COLORS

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


# ── Sprint 2026-06-29 schema expansion (P2/P3) ────────────────────
# Companion advisor / layout payloads. All fields are optional on
# the wire so the existing v1 clients (which don't render these)
# keep working unchanged. The new prompt asks Gemini to populate
# them; the coercion layer below treats missing/garbage values as
# explicit `None` rather than 400-ing the whole response.
class CalibratedSpecs(BaseModel):
    """Recommended physical dimensions for the framed piece."""
    widthInches: Optional[float] = None
    heightInches: Optional[float] = None
    centerlineInches: Optional[float] = None


class GalleryWallSibling(BaseModel):
    """Single placeholder inside a multi-piece gallery wall layout.

    Coordinates are wall-relative in inches with the origin at the
    top-left of the wall. The companion artwork is implicitly the
    user's uploaded image — siblings are blank slots Gemini is
    suggesting the user fill later. Width/height are the frame
    dimensions including mat band."""
    wInches: float = 0.0
    hInches: float = 0.0
    xInches: float = 0.0
    yInches: float = 0.0


class GalleryWallSpec(BaseModel):
    """Top-level container for the multi-piece arrangement. Renders
    via the `GalleryWallLayout` component on the client."""
    isLayoutRecommendation: bool = False
    wallWidthInches: Optional[float] = None
    wallHeightInches: Optional[float] = None
    siblingCoordinates: List[GalleryWallSibling] = Field(default_factory=list)
    note: Optional[str] = None


class DesignerResponse(BaseModel):
    frames: List[FrameRec]
    mats: List[MatRec]
    layout: str  # "single" | "gallery-wall" | "diptych" | "triptych"
    furniture_style: str
    # Free-text one-paragraph rationale Gemini wrote to justify the
    # set as a whole. Used as the lead copy on the result screen.
    summary: str
    # ── New advisor fields (P2/P3). All optional — empty values
    # cause the client cards to gracefully render null. ──────────
    # 0–100 designer-tuned harmony score.
    harmonyScore: Optional[int] = None
    # Short prose paragraph: e.g. "Aim for 40x60 inches to balance
    # the low Japandi bed profile against the high ceiling."
    sizeAdvice: Optional[str] = None
    # Physical dimensions Gemini suggests for the framed piece.
    calibratedSpecs: Optional[CalibratedSpecs] = None
    # Multi-piece gallery wall layout (only populated when the
    # `layout` value is `gallery-wall` or `triptych`).
    galleryWall: Optional[GalleryWallSpec] = None
    # Convenience top-level mirrors of `calibratedSpecs` so the
    # client component can read either flat or nested. Kept for
    # SizeHarmonyAdvisor's permissive prop shape.
    widthInches: Optional[float] = None
    heightInches: Optional[float] = None
    centerlineInches: Optional[float] = None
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

    # ── Sprint 2026-06-29 P2/P3 advisor coercion ─────────────────
    # Every new field is treated as best-effort: bad / missing data
    # collapses to None so the v1 wire contract still parses while
    # the new SizeHarmonyAdvisor / GalleryWallLayout cards can
    # opportunistically render when Gemini does supply the fields.
    def _to_int(v: Any, lo: int, hi: int) -> Optional[int]:
        try:
            if isinstance(v, bool):
                return None
            n = int(round(float(v)))
            if n < lo or n > hi:
                return None
            return n
        except (TypeError, ValueError):
            return None

    def _to_float(v: Any, lo: float = 0.0, hi: float = 600.0) -> Optional[float]:
        try:
            if isinstance(v, bool):
                return None
            f = float(v)
            if f < lo or f > hi:
                return None
            return round(f, 2)
        except (TypeError, ValueError):
            return None

    harmony_score = _to_int(parsed.get("harmonyScore"), 1, 100)
    size_advice_raw = parsed.get("sizeAdvice")
    size_advice = (
        str(size_advice_raw).strip()
        if isinstance(size_advice_raw, str) and size_advice_raw.strip()
        else None
    )

    # `calibratedSpecs` can arrive nested or flattened — accept both.
    calib_in = parsed.get("calibratedSpecs") or {}
    if not isinstance(calib_in, dict):
        calib_in = {}
    width_in = _to_float(
        calib_in.get("widthInches") or parsed.get("widthInches"), 1.0, 240.0
    )
    height_in = _to_float(
        calib_in.get("heightInches") or parsed.get("heightInches"), 1.0, 240.0
    )
    centerline_in = _to_float(
        calib_in.get("centerlineInches") or parsed.get("centerlineInches"),
        1.0,
        300.0,
    )
    calibrated_specs: Optional[Dict[str, Any]]
    if width_in is not None or height_in is not None or centerline_in is not None:
        calibrated_specs = {
            "widthInches": width_in,
            "heightInches": height_in,
            "centerlineInches": centerline_in,
        }
    else:
        calibrated_specs = None

    # ── Gallery wall coercion (optional). Stays None when Gemini
    # decides a single piece is best (`isLayoutRecommendation: false`
    # or layout != gallery-wall/triptych) so the client skips render.
    gw_in = parsed.get("galleryWall") or {}
    gallery_wall: Optional[Dict[str, Any]] = None
    if isinstance(gw_in, dict):
        is_rec = bool(gw_in.get("isLayoutRecommendation"))
        siblings_raw = gw_in.get("siblingCoordinates") or []
        siblings: List[Dict[str, float]] = []
        if isinstance(siblings_raw, list):
            for s in siblings_raw[:12]:  # cap at 12 pieces
                if not isinstance(s, dict):
                    continue
                w = _to_float(s.get("wInches"), 1.0, 200.0)
                h = _to_float(s.get("hInches"), 1.0, 200.0)
                x = _to_float(s.get("xInches"), 0.0, 400.0)
                y = _to_float(s.get("yInches"), 0.0, 400.0)
                if w and h and x is not None and y is not None:
                    siblings.append(
                        {"wInches": w, "hInches": h, "xInches": x, "yInches": y}
                    )
        wall_w = _to_float(gw_in.get("wallWidthInches"), 12.0, 600.0)
        wall_h = _to_float(gw_in.get("wallHeightInches"), 12.0, 600.0)
        gw_note_raw = gw_in.get("note")
        gw_note = (
            str(gw_note_raw).strip()
            if isinstance(gw_note_raw, str) and gw_note_raw.strip()
            else None
        )
        if is_rec and siblings:
            gallery_wall = {
                "isLayoutRecommendation": True,
                "wallWidthInches": wall_w,
                "wallHeightInches": wall_h,
                "siblingCoordinates": siblings,
                "note": gw_note,
            }

    return {
        "frames": normalized_frames,
        "mats": normalized_mats,
        "layout": layout,
        "furniture_style": furniture_style,
        "summary": summary,
        "harmonyScore": harmony_score,
        "sizeAdvice": size_advice,
        "calibratedSpecs": calibrated_specs,
        "galleryWall": gallery_wall,
        # Flat mirrors for SizeHarmonyAdvisor's permissive props.
        "widthInches": width_in,
        "heightInches": height_in,
        "centerlineInches": centerline_in,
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
        '  "summary": "<1 paragraph (2-4 sentences) overall rationale>",\n'
        '\n'
        '  // ─── Designer telemetry (sprint 2026-06-29 P2/P3) ───\n'
        '  // Populate when the photos give you enough context. Use\n'
        '  // null where you genuinely cannot infer a value — never\n'
        '  // guess wildly. Width/height/centerline are in inches.\n'
        '  "harmonyScore": <integer 1-100, how cohesively this set '
        'reads against the room>,\n'
        '  "sizeAdvice": "<1-2 sentence physical-scale guidance, '
        'e.g. \'A 40x60 portrait keeps the eye line at 58 inches and '
        'balances the low Japandi bed.\'>",\n'
        '  "calibratedSpecs": {\n'
        '    "widthInches": <number>,\n'
        '    "heightInches": <number>,\n'
        '    "centerlineInches": <number>\n'
        '  },\n'
        '  "galleryWall": {\n'
        '    "isLayoutRecommendation": <true ONLY when '
        '"layout" is "gallery-wall" or "triptych">,\n'
        '    "wallWidthInches": <number>,\n'
        '    "wallHeightInches": <number>,\n'
        '    "siblingCoordinates": [ { "wInches": <n>, "hInches": <n>, '
        '"xInches": <n>, "yInches": <n> }, ... ],\n'
        '    "note": "<1 short sentence explaining the arrangement>"\n'
        '  }\n'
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
        "- `harmonyScore` is an integer 1-100. Reserve 90-100 for "
        "exceptional fit, 70-89 for strong, 50-69 for adequate, "
        "and below 50 only when the artwork genuinely fights the "
        "room. Always populate this.\n"
        "- `sizeAdvice` must reference VISIBLE scale cues from the "
        "wall photo (couch height, ceiling line, doorway) — do not "
        "invent measurements you cannot see.\n"
        "- `calibratedSpecs` is in inches. If you have low "
        "confidence on a dimension, return `null` for that field "
        "rather than guessing.\n"
        "- `galleryWall.isLayoutRecommendation` MUST be `false` "
        "unless `layout` is `gallery-wall` or `triptych`. When "
        "true, return EXACTLY the count of `siblingCoordinates` "
        "implied by the layout (triptych=3, gallery-wall=3-7). "
        "Coordinates are wall-relative inches with origin at the "
        "top-left of the wall, NEVER outside `wallWidthInches` × "
        "`wallHeightInches`.\n"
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


# ── Sprint 2026-07-02 — CI / E2E mock helpers ──────────────────────
# The Playwright / Detox specs and any local smoke run cannot afford
# to burn Emergent LLM credits on synthetic image payloads and must
# not surface 402/403 errors when the key balance is empty. These
# helpers gate a canned deterministic payload that satisfies the
# `DesignerResponse` schema and lets the client render its result
# screen end-to-end without a live Gemini call.
def _should_mock_llm() -> bool:
    """True when the process env asks us to bypass the real LLM.

    Two independent triggers, either sufficient:
      * `MOCK_LLM=true`      — explicit opt-in for local/CI runs
      * `NODE_ENV=test`      — mirrors the Node convention so the
                               same env var can drive both the
                               frontend Playwright config AND the
                               backend mock branch.
    """
    truthy = {"1", "true", "yes", "on"}
    if os.environ.get("MOCK_LLM", "").strip().lower() in truthy:
        return True
    if os.environ.get("NODE_ENV", "").strip().lower() == "test":
        return True
    return False


def _mock_designer_response(
    *,
    request_id: str,
    elapsed_ms: int,
    style_hint: Optional[str],
) -> DesignerResponse:
    """Deterministic, mathematically-balanced canned payload.

    Numbers chosen so the client-side layout engine has non-trivial
    but sensible values to render:
      * `harmonyScore = 82`  — inside the "Excellent" band
      * frame width = 24 in / height = 32 in — 3:4 portrait
      * centerline = 57 in — art-museum standard
      * 3-piece gallery wall — centre + two symmetrical siblings
        arranged around a 96×54 in wall so the client's
        SVG-based GalleryWallLayout has real geometry to draw.
    """
    frames = [
        FrameRec(id="modern-gallery-flagship", name="Modern Gallery Black",
                 reason="Slim matte-black profile with a bright-white mat — reads as a museum-grade anchor for the piece."),
        FrameRec(id="scandinavian-oak", name="Scandinavian Oak",
                 reason="Warm oak grain balances the cooler wall tone if the flagship black feels too heavy."),
        FrameRec(id="gallery-canvas-floater", name="Gallery Floating Canvas",
                 reason="If the artwork reads more as an oil/acrylic canvas, the floater channel is the correct hang."),
    ]
    mats = [
        MatRec(color_hex=MAT_COLORS["BRIGHT_WHITE"], name="Bright White",
               reason="Museum standard — pushes the artwork forward without competing."),
        MatRec(color_hex=MAT_COLORS["WARM_CREAM"], name="Warm Cream",
               reason="Softens crisp contrasts when the room palette leans warm."),
    ]
    gallery = GalleryWallSpec(
        isLayoutRecommendation=True,
        wallWidthInches=96.0,
        wallHeightInches=54.0,
        siblingCoordinates=[
            # Left sibling
            GalleryWallSibling(wInches=20.0, hInches=26.0, xInches=12.0, yInches=14.0),
            # Right sibling
            GalleryWallSibling(wInches=20.0, hInches=26.0, xInches=64.0, yInches=14.0),
        ],
        note="Symmetric triptych flanking the central uploaded piece.",
    )
    return DesignerResponse(
        frames=frames,
        mats=mats,
        layout="gallery-wall",
        furniture_style=style_hint or "modern",
        summary=(
            "MOCK RESPONSE — deterministic layout used because "
            "the server is running with `MOCK_LLM=true` or "
            "`NODE_ENV=test`. Numerical fields are chosen to "
            "exercise every downstream client-side layout engine "
            "(harmony gauge, size advisor, gallery-wall SVG)."
        ),
        harmonyScore=82,
        sizeAdvice="Aim for a 24×32 inch framed piece centred at 57 inches — that keeps the artwork within the golden viewing zone.",
        calibratedSpecs=CalibratedSpecs(widthInches=24.0, heightInches=32.0, centerlineInches=57.0),
        galleryWall=gallery,
        widthInches=24.0,
        heightInches=32.0,
        centerlineInches=57.0,
        request_id=request_id,
        model="mock-designer/v1",
        elapsed_ms=elapsed_ms,
    )


@router.post("/designer", response_model=DesignerResponse)
async def ai_designer(req: DesignerRequest) -> DesignerResponse:
    request_id = uuid.uuid4().hex[:12]
    started = time.perf_counter()
    logger.info("[ai_designer] %s — request received", request_id)

    wall_b64 = _validate_b64("wall_image_base64", req.wall_image_base64)
    art_b64 = _validate_b64("artwork_image_base64", req.artwork_image_base64)

    # ── Sprint 2026-07-02 — E2E / CI mock short-circuit ─────────────
    #   Playwright / Detox specs and CI-mode invocations don't have
    #   a warm Emergent LLM Key budget, and calling live Gemini from
    #   headless smoke tests would either hit a 402/403 credit wall
    #   OR burn real credits on synthetic pixel payloads. Bypass
    #   whenever `MOCK_LLM=true` or `NODE_ENV=test` is set on the
    #   server env — return a mathematically-balanced canned payload
    #   so the client-side layout engines, harmony gauge, and
    #   gallery-wall renderer can be exercised end-to-end without a
    #   live LLM. See `_mock_designer_response` for the schema.
    if _should_mock_llm():
        elapsed = int((time.perf_counter() - started) * 1000)
        logger.info(
            "[ai_designer] %s — MOCK short-circuit fired (elapsed=%dms)",
            request_id,
            elapsed,
        )
        return _mock_designer_response(
            request_id=request_id,
            elapsed_ms=elapsed,
            style_hint=req.style_hint,
        )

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
