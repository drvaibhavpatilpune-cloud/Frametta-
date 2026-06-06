"""
signature_mockups.py — production Signature Mockups compositor.

Phase 1 (backend-only) scope:
  • Static catalogue of 4 curated head-on wall backplates
  • Deterministic PIL composite of the user's frame + mat + photo
    onto the chosen backplate
  • Per-template mask_rect + square-aspect boost calibrated against
    the validated /tmp/sig_compose.py reference renderer
  • REST endpoints (no UI in this phase):
      GET  /api/signature-mockups/templates
      POST /api/signature-mockups/render
  • No AI at runtime. No caching layer yet (will add in P2 if needed).
"""

from __future__ import annotations

import base64
import io
import logging
import math
import os
from typing import Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field
from PIL import Image, ImageDraw, ImageFilter
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("signature_mockups")
router = APIRouter(prefix="/api/signature-mockups", tags=["signature-mockups"])

# ── Asset paths ──────────────────────────────────────────────────
ASSETS_DIR = os.path.join(os.path.dirname(__file__), "assets", "signature_mockups")


# ── Template registry ────────────────────────────────────────────
class SignatureTemplate(BaseModel):
    id: str
    name: str
    caption: str
    aestheticBucket: str           # "neutral" | "collector" | "saturated"
    backplateFilename: str
    maskRect: tuple[float, float, float, float]
    squareBoost: float = 1.18
    isPro: bool = False
    # CATALOG HYGIENE (2026-06) — optional descriptive grouping ONLY.
    # No recommendation, weighting, ranking, scope, or publication
    # impact. Allowed values match the approved interior taxonomy:
    #   gallery | collector-living-room | contemporary-apartment |
    #   scandinavian | luxury-office | museum-space | hotel-lobby |
    #   exhibition-wall
    family: Optional[str] = None


# ── INTERIOR AUDIT & PRUNE (2026-06) ─────────────────────────────
# Two-pass curation outcome on the Tier 1 expansion attempt.
#
# KEEP (5 templates — all currently shipping):
#   • white-gallery              (Gallery, Free)  — eye-test PASS
#   • editorial-neutral          (Gallery, Free)  — eye-test PASS
#   • architectural-minimalist   (Collector, Free)— eye-test PASS
#   • museum-exhibition          (Gallery, Free)  — eye-test KEEP-TEMP
#   • collector-living           (Collector, Pro) — eye-test KEEP-TEMP
#
# REMOVED on user eye-test 2026-06 (artist-share principle):
#   • saturated-terracotta        — fails hero test; room dominates
#                                    artwork; violates presentation
#                                    charter. NO replacement planned.
#   • modern-luxury-collector     — fails artwork-first principle;
#                                    reads as stock render; artwork
#                                    looks pasted. AWAITING replacement.
#   • warm-contemporary-apt       — same render/pasted-artwork failure.
#                                    AWAITING replacement.
#   • minimal-modern-apt          — same render/pasted-artwork failure.
#                                    AWAITING replacement.
#
# Stricter placement criteria now in force for any future addition:
#   - believable hanging height
#   - realistic scale relative to room
#   - artwork visually INTEGRATED into the room composition
#   - environment SUPPORTS artwork rather than competes with it
#
# Catalog count is intentionally below the original 10 target. Quality
# precedes count: catalog will NOT expand until replacements demonstrably
# exceed the surviving five.
TEMPLATES: dict[str, SignatureTemplate] = {
    "white-gallery": SignatureTemplate(
        id="white-gallery",
        name="White Gallery",
        caption="Soft daylight on warm-white plaster, ladder corner",
        aestheticBucket="neutral",
        backplateFilename="01_white_gallery.jpg",
        # PLACEMENT-PASS-2 (2026-06): user feedback "overlap fixed,
        # raise artwork slightly". Lifted the rect upward — top
        # 0.06→0.04, bottom 0.34→0.28 — and narrowed slightly to
        # avoid the frame drifting right toward the window. Center
        # Y is now 0.16 (was 0.20) — clearly raised, still well
        # above the ladder top at 0.37.
        maskRect=(0.34, 0.04, 0.66, 0.28),
        squareBoost=1.00,
        isPro=False,
        family="gallery",
    ),
    "editorial-neutral": SignatureTemplate(
        id="editorial-neutral",
        name="Editorial Neutral",
        caption="Warm cream wall, sunlit wooden bench corner",
        aestheticBucket="neutral",
        backplateFilename="04_editorial_neutral.jpg",
        # PLACEMENT-PASS-2 (2026-06): user feedback "reduce ~10%".
        # Shrunk rect by ~10% around its center (0.55, 0.30):
        # width 0.54→0.486, height 0.40→0.34. Still right of the
        # plant (X≥0.31) and above the bench (Y≤0.47).
        maskRect=(0.31, 0.13, 0.79, 0.47),
        squareBoost=1.00,
        isPro=False,
        family="gallery",
    ),
    "museum-exhibition": SignatureTemplate(
        id="museum-exhibition",
        name="Museum Exhibition",
        caption="Institutional white wall, polished floor, museum bench",
        aestheticBucket="neutral",
        backplateFilename="05_museum_exhibition.jpg",
        # PLACEMENT-PASS-2 (2026-06): user feedback "frame still
        # oversized, reduce 15-20%, increase breathing room,
        # recalibrate hanging height". Shrunk rect by ~18% around
        # its center, plus lifted center Y from 0.28→0.26 for a
        # more believable museum hang. Still above the wainscoting
        # at Y=0.515.
        maskRect=(0.26, 0.08, 0.74, 0.44),
        squareBoost=1.00,
        isPro=False,
        family="gallery",
    ),
    "collector-living": SignatureTemplate(
        id="collector-living",
        name="Collector Living",
        caption="Sideboard, warm taupe wall, right of styled console",
        aestheticBucket="collector",
        backplateFilename="02_collector_living.jpg",
        # PLACEMENT-PASS-2 (2026-06): user reported CRITICAL BUG
        # "artwork exceeds viewport bounds". The right-strip mask
        # is preserved (the only safe wall zone given two existing
        # wall artworks + sideboard), and an explicit canvas clamp
        # has been added in the render path so the OUTER rect can
        # NEVER escape the maskRect or the canvas bounds. Per user
        # rule: a render that would exceed bounds is now silently
        # clamped to the safe interior — not allowed to overflow.
        maskRect=(0.70, 0.12, 0.92, 0.50),
        squareBoost=1.00,
        isPro=True,
        family="collector-living-room",
    ),
    "architectural-minimalist": SignatureTemplate(
        id="architectural-minimalist",
        name="Architectural Minimalist",
        caption="Pale plaster, hushed restraint, centered in arch",
        aestheticBucket="collector",
        backplateFilename="07_architectural_minimalist.jpg",
        # PLACEMENT-PASS-2 (2026-06): user feedback "artwork too
        # small, increase size substantially, center within
        # architectural opening, artwork remains visual focal
        # point". REVERSED the prior right-strip decision —
        # placing artwork on the visible back wall INSIDE the
        # archway opening is now treated as the intended hang.
        # Centered horizontally (X=0.32→0.68 = 36% width),
        # vertically positioned above the sofa+tables but below
        # the arch crown — center Y at 0.36, well above the sofa
        # top at 0.58 and below the arch crown.
        # PLACEMENT-PASS-3 (2026-06): expanded the mask so the
        # target coverage (24%) actually fits without being
        # clamped to a smaller area. Was (0.32, 0.16, 0.68, 0.55)
        # = max coverage 14%; new rect (0.24, 0.12, 0.76, 0.62)
        # = max coverage ~26%, comfortable headroom for the 20-28%
        # target band. Still inside the archway opening; the back
        # wall is treated as the intended hang surface per user
        # decision in the prior turn.
        maskRect=(0.24, 0.12, 0.76, 0.62),
        squareBoost=1.00,
        isPro=False,
        family="collector-living-room",
    ),
}


# ── REJECTION LOG (interior acquisition, June 2026) ──────────────
# Candidate backplates considered and REJECTED during the 2026-06
# Tier 1 expansion pass. Kept inline (no separate governance file
# per acquisition-mode directive) so future curators can avoid
# re-sourcing the same dead-ends.
#
#   • 08_minimal_modern_apt (Unsplash 1738168279272-c08d6dd22002):
#     REJECTED — the focal wall is a saturated TEAL accent wall
#     plus a competing circular mirror. Wall palette would force
#     unintended hue shift on every mat preset; mirror eats the
#     placement zone. Not salvageable as a Free default; not
#     diverse enough versus saturated-terracotta to be useful
#     even as a saturated specialist.
#
#   • 10_urban_premium_apt (Unsplash 1649429710616-dad56ce9a076):
#     REJECTED — an existing framed picture occupies the
#     placement zone on the only viable wall; the rest of the
#     image is dominated by plant shadows and a side-table that
#     intrudes into the lower zone. Would have shipped as a
#     "frame replacement" Option B candidate, but Signature
#     Mockups uses the additive PIL pipeline, not frame
#     replacement.
#
#   • Urban Premium Apartment slot (Wave 1.5, third sourcing call):
#     vision_expert_agent returned a DUPLICATE of the
#     1724582586458-a51791349977 photo already serving as
#     modern-luxury-collector. The Urban Premium Apartment
#     identity therefore remains OPEN — the slot is intentionally
#     left empty until a genuinely strong, user-curated candidate
#     appears.
#
# ── REMOVALS on user eye-test (2026-06) ──────────────────────────
# All four below were live in the registry briefly and then pulled
# by user decision after the artist-share eye-test pass. The
# rationale is recorded here so they are NEVER re-introduced under
# the same identity without a meaningfully different asset:
#
#   • saturated-terracotta (03_saturated_terracotta.jpg)
#     REMOVED — fails the hero test. The saturated terracotta
#     wall dominates any artwork hung on it and violates the
#     presentation charter (artwork must be the hero). No
#     replacement is planned for this identity.
#
#   • modern-luxury-collector (06_modern_luxury_collector.jpg)
#     REMOVED — reads as a stock render rather than authentic
#     editorial photography; artwork appears pasted rather than
#     naturally presented. AWAITING user-curated replacement
#     under the Luxury Collector identity.
#
#   • warm-contemporary-apt (09_warm_contemporary_apt.jpg)
#     REMOVED — same render/pasted-artwork failure mode.
#     AWAITING user-curated replacement under the Contemporary
#     Apartment identity.
#
#   • minimal-modern-apt (11_minimal_modern_apt.jpg)
#     REMOVED — same render/pasted-artwork failure mode.
#     AWAITING user-curated replacement under the Contemporary
#     Apartment identity.
#
# Stricter acceptance criteria now apply to any future addition:
#   - believable hanging height
#   - realistic scale relative to room
#   - artwork visually INTEGRATED into the room composition
#   - environment SUPPORTS artwork rather than competing with it
#
# Both photos remain Unsplash-discoverable should re-sourcing be
# attempted; the files have been removed from /assets to keep
# the deployable bundle clean.


# ── ROOM-SPECIFIC ARTWORK COVERAGE (R-PLACEMENT, 2026-06) ────────
# Target artwork coverage of the canvas, per template, per user
# spec. The compositor uses these to scale the OUTER rect (frame +
# mat together) so the artwork hits the desired share of the
# visible canvas instead of always filling whatever maskRect allows.
# This is what makes a museum render feel like a museum hang and a
# collector hang feel intimate — without changing the maskRect's
# foreground-clearance properties.
#
# Values are mid-points of the user's specified ranges:
#   white-gallery       18-25%  → 0.215
#   editorial-neutral   20-30%  → 0.25
#   museum-exhibition   25-35%  → 0.30
#   collector-living    15-25%  → 0.20
#   architectural-minimalist 20-28% → 0.24
TARGET_COVERAGE: dict[str, float] = {
    "white-gallery":              0.215,
    "editorial-neutral":          0.250,
    "museum-exhibition":          0.300,
    "collector-living":           0.200,
    "architectural-minimalist":   0.240,
}
DEFAULT_TARGET_COVERAGE = 0.225


# ── BACKPLATE CACHE (R-PERF, 2026-06) ────────────────────────────
# Each render previously re-opened the backplate JPEG and re-ran
# the LANCZOS downscale every request. On a 2400×1306 source that's
# ~200-400ms of pure I/O+decode wasted per request. Cache the
# downscaled RGB Image instance per template (immutable input —
# safe to share across threads since PIL Image operations on this
# cached source never mutate it; downstream code calls .copy() if
# it needs to draw).
_BACKPLATE_CACHE: dict[str, Image.Image] = {}
_BACKPLATE_LONG_EDGE = 1400  # was 1800 — smaller canvas = ~40%
                              # less work in every blur + composite.

def _get_cached_backplate(bp_path: str) -> Image.Image:
    """Return a shared (read-only) PIL.Image for the backplate at
    bp_path. Loads + downscales on first access; subsequent calls
    are O(1). The returned image MUST be treated as immutable —
    callers that draw on it should .copy() first."""
    cached = _BACKPLATE_CACHE.get(bp_path)
    if cached is not None:
        return cached
    img = Image.open(bp_path).convert("RGB")
    if max(img.size) > _BACKPLATE_LONG_EDGE:
        scale = _BACKPLATE_LONG_EDGE / max(img.size)
        img = img.resize(
            (int(img.width * scale), int(img.height * scale)),
            Image.LANCZOS,
        )
    _BACKPLATE_CACHE[bp_path] = img
    return img


# ── Compositor (mirrors /tmp/sig_compose.py reference) ───────────
def _aspect_box(rect_px, aspect, boost=1.0):
    x0, y0, x1, y1 = rect_px
    avail_w, avail_h = (x1 - x0) * boost, (y1 - y0) * boost
    if avail_w / avail_h > aspect:
        h = avail_h; w = h * aspect
    else:
        w = avail_w; h = w / aspect
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    ox0, oy0, ox1, oy1 = (int(cx - w / 2), int(cy - h / 2), int(cx + w / 2), int(cy + h / 2))
    # PLACEMENT CLAMP (2026-06): never let the outer frame escape the
    # source maskRect on any side.
    return (max(x0, ox0), max(y0, oy0), min(x1, ox1), min(y1, oy1))


def _apply_target_coverage(
    outer: tuple[int, int, int, int],
    mask_rect_px: tuple[int, int, int, int],
    canvas_size: tuple[int, int],
    target: float,
) -> tuple[int, int, int, int]:
    """Scale the outer rect (around its center) so its area equals
    `target × canvas_area`, then clamp to the maskRect. If the
    current outer is already smaller than target, we ENLARGE it
    (within maskRect bounds) — this is exactly what fixes the
    "Architectural Minimalist too small" complaint without changing
    the maskRect's foreground-clearance contract."""
    W, H = canvas_size
    target_area = target * W * H
    cur_w = outer[2] - outer[0]
    cur_h = outer[3] - outer[1]
    cur_area = cur_w * cur_h
    if cur_area <= 0:
        return outer
    scale = (target_area / cur_area) ** 0.5
    new_w = int(cur_w * scale)
    new_h = int(cur_h * scale)
    cx = (outer[0] + outer[2]) // 2
    cy = (outer[1] + outer[3]) // 2
    ox0 = cx - new_w // 2
    oy0 = cy - new_h // 2
    ox1 = ox0 + new_w
    oy1 = oy0 + new_h
    # Clamp to mask — coverage is best-effort within placement bounds.
    return (
        max(mask_rect_px[0], ox0),
        max(mask_rect_px[1], oy0),
        min(mask_rect_px[2], ox1),
        min(mask_rect_px[3], oy1),
    )

# ── REALISM HELPERS (2026-06 placement-realism pass) ─────────────
# Per-template directional light. The angle is the direction the
# SHADOW falls, measured CLOCKWISE from 12-o'clock. So 135° means
# light from upper-left, shadow falls toward lower-right.
LIGHT_ANGLE_DEG: dict[str, float] = {
    "white-gallery":              115.0,   # window light from the right
    "editorial-neutral":          150.0,   # daylight from upper-left
    "museum-exhibition":          135.0,   # diffused museum overhead
    "collector-living":           135.0,   # symmetric ambient warm
    "architectural-minimalist":   145.0,   # window light from left-ish
}
DEFAULT_LIGHT_ANGLE = 135.0


# ── ROOM LIGHTING PROFILES (R3, 2026-06) ─────────────────────────
# Per-template shadow / ambient signature so the SAME artwork
# renders subtly differently in each interior. User spec: subtle
# differences only — no dramatic effects.
#
# Field meanings:
#   castAlpha          — soft cast shadow opacity (out of 255).
#                        12-18% of 255 = ~30-46.
#   castBlurFrac       — cast shadow gaussian blur as a fraction of
#                        the short side. 0.035-0.060 typical.
#   castOffsetFrac     — cast shadow offset as fraction of short
#                        side, along the light angle. 0.018-0.030.
#   contactAlpha       — tight contact-line shadow opacity (gravity
#                        pull under the bottom edge). 160-210.
#   contactBlurFrac    — contact-shadow blur. 0.006-0.014.
#   contactOffsetFrac  — contact-shadow downward offset. 0.005-0.012.
#   penumbraAlpha      — broad wall-darkening ring beneath the frame
#                        (anchors the artwork to the wall). 40-90.
#   penumbraBlurFrac   — penumbra blur. 0.020-0.040.
#   ambientChromaRim   — fraction of the wall's chromatic deviation
#                        that bleeds onto the FRAME outer rim. 0.40-1.00.
#                        Higher = warmer/cooler rim depending on wall.
#   ambientChromaMat   — same blend for the MAT face. 0.15-0.50.
#
# Each profile reflects real lighting characteristics of the room:
#   - white-gallery:      bright daylight from right; soft long shadow
#   - editorial-neutral:  warm afternoon side-light; medium shadow
#   - museum-exhibition:  diffused overhead; short, soft shadow
#   - collector-living:   warm ambient indoor; medium-strong contact
#   - architectural-minimalist: clean cool side-light; defined shadow
RoomLightingProfile = dict[str, float]
ROOM_LIGHTING_PROFILES: dict[str, RoomLightingProfile] = {
    "white-gallery": {
        "castAlpha": 95,        # 37% of 255 — bright daylight = visible cast
        "castBlurFrac": 0.055,
        "castOffsetFrac": 0.028,
        "contactAlpha": 175,
        "contactBlurFrac": 0.009,
        "contactOffsetFrac": 0.007,
        "penumbraAlpha": 55,
        "penumbraBlurFrac": 0.028,
        "ambientChromaRim": 0.50,  # neutral wall — chroma is near-zero
        "ambientChromaMat": 0.22,
    },
    "editorial-neutral": {
        "castAlpha": 110,
        "castBlurFrac": 0.048,
        "castOffsetFrac": 0.024,
        "contactAlpha": 185,
        "contactBlurFrac": 0.010,
        "contactOffsetFrac": 0.008,
        "penumbraAlpha": 70,
        "penumbraBlurFrac": 0.030,
        "ambientChromaRim": 0.85,  # warm cream wall — strong rim warmth
        "ambientChromaMat": 0.40,
    },
    "museum-exhibition": {
        "castAlpha": 85,        # diffused overhead = minimal cast
        "castBlurFrac": 0.060,   # softest blur
        "castOffsetFrac": 0.018,  # smallest offset
        "contactAlpha": 165,
        "contactBlurFrac": 0.008,
        "contactOffsetFrac": 0.006,
        "penumbraAlpha": 45,
        "penumbraBlurFrac": 0.026,
        "ambientChromaRim": 0.40,
        "ambientChromaMat": 0.18,
    },
    "collector-living": {
        "castAlpha": 105,
        "castBlurFrac": 0.045,
        "castOffsetFrac": 0.026,
        "contactAlpha": 200,
        "contactBlurFrac": 0.012,
        "contactOffsetFrac": 0.010,
        "penumbraAlpha": 80,
        "penumbraBlurFrac": 0.034,
        "ambientChromaRim": 0.95,  # warmest interior — strong warmth on rim
        "ambientChromaMat": 0.45,
    },
    "architectural-minimalist": {
        "castAlpha": 120,        # crisp light = darker cast
        "castBlurFrac": 0.040,    # less blur = harder edge
        "castOffsetFrac": 0.030,
        "contactAlpha": 195,
        "contactBlurFrac": 0.010,
        "contactOffsetFrac": 0.008,
        "penumbraAlpha": 60,
        "penumbraBlurFrac": 0.024,
        "ambientChromaRim": 0.55,
        "ambientChromaMat": 0.25,
    },
}
DEFAULT_LIGHTING_PROFILE: RoomLightingProfile = {
    "castAlpha": 110,
    "castBlurFrac": 0.045,
    "castOffsetFrac": 0.025,
    "contactAlpha": 195,
    "contactBlurFrac": 0.010,
    "contactOffsetFrac": 0.008,
    "penumbraAlpha": 70,
    "penumbraBlurFrac": 0.030,
    "ambientChromaRim": 0.70,
    "ambientChromaMat": 0.35,
}


def _profile_for(template_id: str) -> RoomLightingProfile:
    """Per-template lighting recipe. Falls back to a neutral default
    if the template hasn't been profiled yet (e.g., future templates
    pending acquisition). Subtle by spec — every value clusters
    around defaults; the differences are felt across rooms but
    never dramatic in any single one."""
    return ROOM_LIGHTING_PROFILES.get(template_id, DEFAULT_LIGHTING_PROFILE)


def _sample_wall_ambient(
    bp: Image.Image,
    outer: tuple[int, int, int, int],
    margin_px: int = 60,
) -> tuple[int, int, int]:
    """Return the average RGB of the wall around (outside) the frame
    placement zone. Used to give the frame outer edge a faint tint of
    the room — the single largest improvement to 'this artwork is in
    this room' realism. Falls back to neutral warm-gray if no usable
    surrounding strip exists."""
    W, H = bp.size
    ox0, oy0, ox1, oy1 = outer
    strips: list[Image.Image] = []
    pad = 6
    # Above
    if oy0 - margin_px - pad >= 0:
        strips.append(bp.crop((ox0, max(0, oy0 - margin_px - pad), ox1, oy0 - pad)))
    # Below
    if oy1 + margin_px + pad <= H:
        strips.append(bp.crop((ox0, oy1 + pad, ox1, min(H, oy1 + margin_px + pad))))
    # Left
    if ox0 - margin_px - pad >= 0:
        strips.append(bp.crop((max(0, ox0 - margin_px - pad), oy0, ox0 - pad, oy1)))
    # Right
    if ox1 + margin_px + pad <= W:
        strips.append(bp.crop((ox1 + pad, oy0, min(W, ox1 + margin_px + pad), oy1)))
    if not strips:
        return (200, 195, 188)  # neutral warm-gray fallback
    total = [0, 0, 0]
    count = 0
    for s in strips:
        tiny = s.resize((6, 6), Image.BILINEAR)
        for px in tiny.getdata():
            total[0] += px[0]; total[1] += px[1]; total[2] += px[2]
            count += 1
    if count == 0:
        return (200, 195, 188)
    return (total[0] // count, total[1] // count, total[2] // count)




def _composite(
    template: SignatureTemplate,
    artwork: Image.Image,
    frame_color_hex: str,
    mat_color_hex: str,
    is_square: bool,
    frame_thickness_frac: float = 0.045,
    mat_width_frac: float = 0.13,
    style: str = "photoreal",
) -> bytes:
    """Render one full-resolution composite. Returns PNG bytes.

    style="photoreal" (default, TIER 1 — June 2025) routes the frame
    rendering through the new multi-bevel photoreal compositor with
    directional light, glass overlay, ambient occlusion, and lip
    shadow on the mat. style="legacy" preserves the original flat
    rectangle rendering for A/B comparison.

    frame_thickness_frac / mat_width_frac let callers tune visual
    weight (used by the validation matrix to exercise thin/medium/
    thick moulding widths against every template).
    """
    bp_path = os.path.join(ASSETS_DIR, template.backplateFilename)
    # PERF (2026-06): cache the OPENED + DOWNSCALED backplate
    # PIL image per template so we never re-decode the JPEG on
    # subsequent requests. Saves ~200-400ms per render.
    bp = _get_cached_backplate(bp_path)
    W, H = bp.size

    rx0 = int(template.maskRect[0] * W); ry0 = int(template.maskRect[1] * H)
    rx1 = int(template.maskRect[2] * W); ry1 = int(template.maskRect[3] * H)

    boost = template.squareBoost if is_square else 1.0
    aspect = artwork.width / artwork.height if not is_square else 1.0
    outer = _aspect_box((rx0, ry0, rx1, ry1), aspect, boost=boost)
    # R-PLACEMENT (2026-06): scale outer to hit per-template target
    # artwork coverage. The maskRect still enforces foreground
    # clearance; coverage only adjusts SCALE within those bounds.
    target_cov = TARGET_COVERAGE.get(template.id, DEFAULT_TARGET_COVERAGE)
    outer = _apply_target_coverage(
        outer, (rx0, ry0, rx1, ry1), (W, H), target_cov
    )
    ox0, oy0, ox1, oy1 = outer
    ow, oh = ox1 - ox0, oy1 - oy0
    short = min(ow, oh)
    frame_thickness = max(8, int(short * frame_thickness_frac))
    mat_width = max(10, int(short * mat_width_frac))

    frame_color = tuple(int(frame_color_hex.lstrip("#")[i:i+2], 16) for i in (0, 2, 4))
    mat_color = tuple(int(mat_color_hex.lstrip("#")[i:i+2], 16) for i in (0, 2, 4))

    # ── CM PHOTOREAL PATH (Tier 1 A2 — real photographed frame) ──
    if style == "cm_photoreal":
        from frame_sticker import compose_cm_photoreal
        out_img = compose_cm_photoreal(
            bp,
            artwork,
            outer=outer,
            moulding_w=frame_thickness,
            mat_w=mat_width,
            mat_color=mat_color,
        )
        out = io.BytesIO()
        out_img.save(out, format="PNG", optimize=True)
        return out.getvalue()

    # ── PHOTOREAL PATH (Tier 1 — procedural multi-bevel) ──────────
    if style == "photoreal":
        from photoreal_frame import (
            compose_photoreal,
            FrameSpec,
            LIGHT_ANGLE_DEG as PR_LIGHT_ANGLE_DEG,
            DEFAULT_LIGHT_ANGLE as PR_DEFAULT_LIGHT_ANGLE,
        )
        spec = FrameSpec(
            outer=outer,
            frame_thickness=frame_thickness,
            mat_width=mat_width,
            frame_color=frame_color,
            mat_color=mat_color,
            light_angle_deg=PR_LIGHT_ANGLE_DEG.get(template.id, PR_DEFAULT_LIGHT_ANGLE),
        )
        out_img = compose_photoreal(bp, artwork, spec)
        out = io.BytesIO()
        out_img.save(out, format="PNG", optimize=True)
        return out.getvalue()

    # ── LEGACY+REALISM (default shipping path) ────────────────────
    # Phase-1 flat-rectangle frame compositor with realism upgrades
    # (2026-06): two-layer shadow with light direction, wall-ambient
    # color sampling for frame edge bleed, micro-soft outer edge.
    # The objective is "the artwork was naturally photographed in
    # the room", not a perfect physical render. We are still using
    # a procedural moulding, not a photographed frame sticker.

    # ── R3 LIGHTING PROFILE LOOKUP (2026-06) — per-template
    # shadow/ambient signature so the SAME artwork renders subtly
    # differently across rooms. Falls back to neutral defaults for
    # templates that haven't been profiled yet.
    profile = _profile_for(template.id)

    # 1) Sample the wall's local ambient color near (but outside)
    #    the placement zone. Used to (a) tint the frame's outer
    #    edge ring and (b) very lightly tint the mat. This is what
    #    keeps the frame from reading as a perfect color island
    #    pasted onto the room.
    wall_ambient = _sample_wall_ambient(bp, outer, margin_px=int(short * 0.30))

    # 2) Render frame + mat + artwork onto an isolated RGBA layer.
    #    We composite it onto the backplate AFTER the shadows so
    #    the shadow geometry can fall on the wall, not on the frame.
    frame_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame_layer)

    # Outer 5-px rim picks up the wall's CHROMATIC deviation (i.e.
    # only the wall's warmth/coolness, not its luminance). The
    # earlier flat (frame*0.78 + wall*0.22) mix worked on warm
    # interiors but grayed-out dark frames against bright white
    # walls — a true premium black moulding has to stay black. By
    # extracting wall_chroma = (R-L, G-L, B-L) where L is the wall's
    # mean luminance, and adding (chroma × strength) to the frame
    # color, we get:
    #   • warm taupe wall → visibly warm rim on a dark frame
    #   • bright white wall → near-zero shift (white has no chroma)
    # which is exactly the artist-share behaviour we want.
    wl = (wall_ambient[0] + wall_ambient[1] + wall_ambient[2]) / 3.0
    wall_chroma = (
        wall_ambient[0] - wl,
        wall_ambient[1] - wl,
        wall_ambient[2] - wl,
    )
    CHROMA_RIM = profile["ambientChromaRim"]   # per-template (R3)
    edge_color = tuple(
        max(0, min(255, int(frame_color[i] + wall_chroma[i] * CHROMA_RIM)))
        for i in range(3)
    )
    fd.rectangle(outer, fill=(*edge_color, 255))
    fd.rectangle(
        (ox0 + 5, oy0 + 5, ox1 - 5, oy1 - 5),
        fill=(*frame_color, 255),
    )
    # Subtle top + left highlights on the moulding face (toned down
    # from the original +44 lift to +28 — over-lift was reading as
    # a CG sheen on dark frames).
    hl_color = (
        min(255, frame_color[0] + 28),
        min(255, frame_color[1] + 26),
        min(255, frame_color[2] + 24),
        255,
    )
    fd.rectangle((ox0 + 5, oy0 + 5, ox1 - 5, oy0 + 7), fill=hl_color)
    fd.rectangle((ox0 + 5, oy0 + 5, ox0 + 7, oy1 - 5), fill=hl_color)

    # Mat — pick up the wall's CHROMA only (same trick) at 35%
    # strength. This way a cream mat in a warm room reads slightly
    # warmer; a cream mat in a cool room reads slightly cooler;
    # against a neutral white wall it stays cream.
    CHROMA_MAT = profile["ambientChromaMat"]   # per-template (R3)
    mat_ambient = tuple(
        max(0, min(255, int(mat_color[i] + wall_chroma[i] * CHROMA_MAT)))
        for i in range(3)
    )
    mat_rect = (
        ox0 + frame_thickness,
        oy0 + frame_thickness,
        ox1 - frame_thickness,
        oy1 - frame_thickness,
    )
    fd.rectangle(mat_rect, fill=(*mat_ambient, 255))
    # Mat inner bevel
    fd.rectangle(
        (
            mat_rect[0] + mat_width - 2,
            mat_rect[1] + mat_width - 2,
            mat_rect[2] - mat_width + 2,
            mat_rect[3] - mat_width + 2,
        ),
        outline=(
            max(0, mat_color[0] - 47),
            max(0, mat_color[1] - 50),
            max(0, mat_color[2] - 56),
            255,
        ),
        width=2,
    )

    # 3) Artwork — resize-and-crop to fit the mat opening exactly.
    ax0 = mat_rect[0] + mat_width
    ay0 = mat_rect[1] + mat_width
    ax1 = mat_rect[2] - mat_width
    ay1 = mat_rect[3] - mat_width
    aw, ah = ax1 - ax0, ay1 - ay0
    src_aspect = artwork.width / artwork.height
    target_aspect = aw / ah
    if src_aspect > target_aspect:
        scale = ah / artwork.height
        nw = int(artwork.width * scale)
        a = artwork.resize((nw, ah), Image.LANCZOS)
        cx = (nw - aw) // 2
        a = a.crop((cx, 0, cx + aw, ah))
    else:
        scale = aw / artwork.width
        nh = int(artwork.height * scale)
        a = artwork.resize((aw, nh), Image.LANCZOS)
        cy = (nh - ah) // 2
        a = a.crop((0, cy, aw, cy + ah))
    frame_layer.paste(a.convert("RGB"), (ax0, ay0))

    # 4) Diagonal glass highlight (toned down from alpha=16 → 11; the
    #    sheen should be barely-there, not the dominant cue).
    hl = Image.new("RGBA", (aw, ah), (0, 0, 0, 0))
    ImageDraw.Draw(hl).polygon(
        [(0, 0), (int(aw * 0.35), 0), (0, int(ah * 0.40))],
        fill=(255, 255, 255, 11),
    )
    frame_layer.paste(hl, (ax0, ay0), hl)

    # 5) Soften the outer frame alpha by ~0.8px so the frame doesn't
    #    read as razor-sharp Photoshop paste. We extract the alpha,
    #    Gaussian-blur it, and put it back. The interior of the
    #    frame stays opaque; only the silhouette gets micro-soft.
    alpha = frame_layer.split()[3]
    soft_alpha = alpha.filter(ImageFilter.GaussianBlur(0.8))
    frame_layer.putalpha(soft_alpha)

    # 6) Two-layer shadow. Light direction comes from per-template
    #    LIGHT_ANGLE_DEG (angle the SHADOW falls, measured CW from
    #    12 o'clock). The cast shadow respects this direction. The
    #    contact shadow is a tight gravity-pulled line under the
    #    frame's bottom edge — physics, not light.
    angle = LIGHT_ANGLE_DEG.get(template.id, DEFAULT_LIGHT_ANGLE)
    rad = math.radians(angle)
    # PIL y grows downward; angle 0 = up (so dy negative)
    dx = math.sin(rad)
    dy = -math.cos(rad)

    cast_blur = max(8, int(short * profile["castBlurFrac"]))
    cast_off = max(4, int(short * profile["castOffsetFrac"]))
    cast = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(cast).rectangle(outer, fill=(0, 0, 0, int(profile["castAlpha"])))
    cast = cast.filter(ImageFilter.GaussianBlur(cast_blur))
    cast_shifted = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cast_shifted.paste(cast, (int(dx * cast_off), int(dy * cast_off)), cast)

    # WALL-DARKENING PENUMBRA — per-template (R3). Each room has a
    # different penumbra strength based on its real lighting.
    penumbra_blur = max(10, int(short * profile["penumbraBlurFrac"]))
    penumbra = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(penumbra).rectangle(outer, fill=(0, 0, 0, int(profile["penumbraAlpha"])))
    penumbra = penumbra.filter(ImageFilter.GaussianBlur(penumbra_blur))

    # CONTACT SHADOW — per-template (R3). Stronger in warmer
    # interiors where wall-frame separation has to read despite
    # softer ambient cast. Gravity-only direction (no light angle).
    # Absolute minimums lifted 2026-06 (3→8 px) so the shadow is
    # always visible at typical hero render sizes (~480 px short).
    contact_blur = max(8, int(short * profile["contactBlurFrac"]))
    contact_off = max(8, int(short * profile["contactOffsetFrac"]))
    contact = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(contact).rectangle(outer, fill=(0, 0, 0, int(profile["contactAlpha"])))
    contact = contact.filter(ImageFilter.GaussianBlur(contact_blur))
    contact_shifted = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    contact_shifted.paste(contact, (0, contact_off), contact)

    # 7) Final composite: backplate → penumbra (wall-darkening) →
    #    cast (directional) → contact (gravity) → frame.
    bp_rgba = bp.convert("RGBA")
    bp_rgba = Image.alpha_composite(bp_rgba, penumbra)
    bp_rgba = Image.alpha_composite(bp_rgba, cast_shifted)
    bp_rgba = Image.alpha_composite(bp_rgba, contact_shifted)
    bp_rgba = Image.alpha_composite(bp_rgba, frame_layer)

    out = io.BytesIO()
    bp_rgba.convert("RGB").save(out, format="JPEG", quality=88, optimize=False)
    return out.getvalue()


# ── Endpoints ────────────────────────────────────────────────────
@router.get("/templates")
async def list_templates():
    """Public catalogue of available signature mockup templates."""
    return {"templates": [t.model_dump() for t in TEMPLATES.values()]}


class RenderRequest(BaseModel):
    template_id: str
    # EITHER provide a project_id (we'll look up frame+mat+photo from
    # MongoDB) OR provide inline artwork data for testing.
    project_id: Optional[str] = None
    # Inline-test path (curl-friendly): provide a photo URL and the
    # frame/mat directly. Mutually exclusive with project_id; if both
    # are provided, project_id wins.
    photo_base64: Optional[str] = None
    photo_url: Optional[str] = None
    frame_color: str = Field("#1A1817", description="Frame moulding color hex")
    mat_color: str = Field("#F2EAD6", description="Mat color hex")
    is_square: bool = Field(False, description="Use square-aspect boost")
    frame_thickness_frac: float = Field(0.045, ge=0.015, le=0.10, description="Frame moulding width as fraction of frame's short side")
    mat_width_frac: float = Field(0.13, ge=0.04, le=0.22, description="Mat width as fraction of frame's short side")
    style: str = Field(
        "legacy",
        description=(
            "Frame rendering pipeline. "
            "'legacy'       — Phase-1 flat-rectangle compositor. CURRENTLY SERVED. "
            "'photoreal'    — Tier-1 V1/V2 procedural multi-bevel + optional real "
            "                  wood-texture modulation + 2× supersampling. ARCHIVED — "
            "                  failed the artist-eyeball test (see /app/memory/"
            "                  signature_mockups_state.md). Available via param for "
            "                  reference only. "
            "'cm_photoreal' — Tier-1 A2 9-slice pipeline driven by a photographed "
            "                  donor frame at assets/signature_mockups/frames/"
            "                  cm_frame_v1.png. ARCHIVED — the bundled donor was a "
            "                  marketing layout, not a clean studio shot, and the "
            "                  surrounding context bled into the output. The 9-slice "
            "                  pipeline itself is correct and PRESERVED for when a "
            "                  clean donor PNG is provided per the user's final-"
            "                  validation protocol."
        ),
    )


@router.post("/render")
async def render_composite(
    req: RenderRequest,
    x_device_id: Optional[str] = Header(None),
):
    template = TEMPLATES.get(req.template_id)
    if not template:
        raise HTTPException(404, detail=f"Unknown template_id: {req.template_id}")

    # ── Source the artwork ───────────────────────────────────────
    artwork: Optional[Image.Image] = None
    frame_color = req.frame_color
    mat_color = req.mat_color

    if req.project_id and x_device_id:
        # Pull from MongoDB
        mongo_url = os.getenv("MONGO_URL", "mongodb://localhost:27017")
        client = AsyncIOMotorClient(mongo_url)
        db = client["framecraft"]
        proj = await db["projects"].find_one({"id": req.project_id, "deviceId": x_device_id})
        if not proj:
            raise HTTPException(404, detail="Project not found")
        if proj.get("photoBase64"):
            artwork = Image.open(io.BytesIO(base64.b64decode(proj["photoBase64"]))).convert("RGB")
        # Override frame/mat from project
        if proj.get("frameColorOverride"):
            frame_color = proj["frameColorOverride"]
        else:
            # Resolve from frames catalogue
            frame = await db["frames"].find_one({"id": proj.get("frameId")})
            if frame:
                frame_color = frame.get("color", frame_color)
        mat_color = proj.get("matColor", mat_color)
    elif req.photo_base64:
        artwork = Image.open(io.BytesIO(base64.b64decode(req.photo_base64))).convert("RGB")
    elif req.photo_url:
        import urllib.request
        with urllib.request.urlopen(req.photo_url, timeout=15) as r:
            artwork = Image.open(io.BytesIO(r.read())).convert("RGB")
    else:
        raise HTTPException(400, detail="Provide project_id+x-device-id, photo_base64, or photo_url")

    if req.is_square:
        side = min(artwork.size)
        sx = (artwork.width - side) // 2
        sy = (artwork.height - side) // 2
        artwork = artwork.crop((sx, sy, sx + side, sy + side))

    png_bytes = _composite(
        template,
        artwork,
        frame_color,
        mat_color,
        req.is_square,
        frame_thickness_frac=req.frame_thickness_frac,
        mat_width_frac=req.mat_width_frac,
        style=req.style,
    )
    return {
        "template_id": template.id,
        "composite_png_base64": base64.b64encode(png_bytes).decode("utf-8"),
        "size_bytes": len(png_bytes),
    }


# ── Backplate preview ────────────────────────────────────────────
from fastapi.responses import StreamingResponse  # noqa: E402


@router.get("/backplate/{template_id}")
async def get_backplate(template_id: str, w: int = 800):
    """Return a JPEG-encoded thumbnail of a template's raw backplate
    (no composited frame). Used by the picker UI to preview the wall
    before the user has supplied artwork. `w` clamps long-edge width."""
    template = TEMPLATES.get(template_id)
    if not template:
        raise HTTPException(404, detail=f"Unknown template_id: {template_id}")
    bp_path = os.path.join(ASSETS_DIR, template.backplateFilename)
    im = Image.open(bp_path).convert("RGB")
    w = max(120, min(2000, w))
    scale = w / max(im.width, im.height)
    if scale < 1.0:
        im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    out = io.BytesIO()
    im.save(out, format="JPEG", quality=82, optimize=True)
    out.seek(0)
    return StreamingResponse(out, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})
