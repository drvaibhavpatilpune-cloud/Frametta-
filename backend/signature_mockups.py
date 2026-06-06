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


# ── INTERIOR AUDIT (2026-06) ─────────────────────────────────────
# Outcome of re-auditing the original 4 templates against the
# interior quality gate (real photo / wall as stage / unencumbered
# placement zone / mat-friendly palette / head-on perspective /
# coherent light / aspirational). Per user policy: audit failures
# are DEMOTED to Pro specialist slot, not deleted.
#
#   • white-gallery       → PASS (Gallery, Free)
#       - placement zone (upper-right) is clean; ladder/chair/plant
#         act as compositional counterweights below the maskRect.
#   • editorial-neutral   → PASS (Gallery, Free)
#       - placement zone (upper wall) is clean; the plant only
#         intrudes BELOW the maskRect's top band.
#   • collector-living    → PASS-W-FLAG (Collector Living Room, Pro)
#       - vision audit suspected polished digital rendering rather
#         than photographic capture. Kept per prior user approval;
#         flagged here so it can be re-sourced when an authentic
#         editorial collector residence becomes available.
#   • saturated-terracotta → SPECIALIST (Collector Living Room, Pro)
#       - saturated wall competes with mat-friendly palettes for
#         most artwork. Retained as a Pro specialist slot, NOT a
#         general default. The narrow audience (artists working in
#         earth-tone / warm palettes) makes it valuable as an
#         opt-in specialist environment rather than a free default.
TEMPLATES: dict[str, SignatureTemplate] = {
    "white-gallery": SignatureTemplate(
        id="white-gallery",
        name="White Gallery",
        caption="Soft daylight on warm-white plaster, ladder corner",
        aestheticBucket="neutral",
        backplateFilename="01_white_gallery.jpg",
        maskRect=(0.32, 0.10, 0.85, 0.62),
        squareBoost=1.20,
        isPro=False,                       # FREE tier
        family="gallery",                   # Audit 2026-06: PASS
    ),
    "editorial-neutral": SignatureTemplate(
        id="editorial-neutral",
        name="Editorial Neutral",
        caption="Warm cream wall, sunlit wooden bench corner",
        aestheticBucket="neutral",
        backplateFilename="04_editorial_neutral.jpg",
        # Re-curated 2025-06: replaced the AI Flux backplate with a real
        # non-AI photograph (Unsplash editorial). Mask is the upper-wall
        # window above the wooden bench, between the plant and the
        # right edge — vetted via vision analysis (Box B winner).
        maskRect=(0.28, 0.10, 0.82, 0.50),
        squareBoost=1.18,
        isPro=False,                       # FREE tier
        family="gallery",                   # Audit 2026-06: PASS
    ),
    "collector-living": SignatureTemplate(
        id="collector-living",
        name="Collector Living",
        caption="Sideboard, warm taupe wall, plants flanking",
        aestheticBucket="collector",
        backplateFilename="02_collector_living.jpg",
        maskRect=(0.16, 0.07, 0.84, 0.55),
        squareBoost=1.15,
        isPro=True,                        # PRO tier
        family="collector-living-room",     # Audit 2026-06: PASS w/ flag
    ),
    "saturated-terracotta": SignatureTemplate(
        id="saturated-terracotta",
        name="Saturated Terracotta",
        caption="Deep terracotta wall, bench + planters counterweight",
        aestheticBucket="saturated",
        backplateFilename="03_saturated_terracotta.jpg",
        maskRect=(0.20, 0.12, 0.80, 0.62),
        squareBoost=1.18,
        isPro=True,                        # PRO tier (Specialist slot)
        family="collector-living-room",     # Audit 2026-06: SPECIALIST
    ),
    # ── EXPANSION 2026-06 — Tier 1 family build-out ──────────────
    # Target distribution per acquisition program:
    #   gallery: 3            (white-gallery, editorial-neutral, museum-exhibition)
    #   collector-living-room: 4   (collector-living, saturated-terracotta,
    #                               architectural-minimalist, modern-luxury)
    #   contemporary-apartment: 3  (warm-contemporary + 2 pending)
    #
    # Each new entry passes the implicit interior quality gate
    # (real photo / wall as stage / unencumbered placement zone /
    # mat-friendly palette / head-on perspective / coherent light /
    # aspirational character). Two sub-pass items below carry an
    # audit-note documenting their MARGINAL findings.
    "museum-exhibition": SignatureTemplate(
        id="museum-exhibition",
        name="Museum Exhibition",
        caption="Institutional white wall, polished floor, museum bench",
        aestheticBucket="neutral",
        backplateFilename="05_museum_exhibition.jpg",
        # Image 2400x1306 (1.84:1 landscape). Audit: PASS clean.
        # Centered upper-wall placement above the paneling/vent
        # baseboard. Margins ≥ 0.18 horizontally so the rendered
        # frame never collides with the room's perimeter lines.
        maskRect=(0.18, 0.06, 0.82, 0.50),
        squareBoost=1.18,
        isPro=False,                        # FREE tier
        family="gallery",                   # Audit 2026-06: PASS
    ),
    "architectural-minimalist": SignatureTemplate(
        id="architectural-minimalist",
        name="Architectural Minimalist",
        caption="Pale plaster, sculptural sofa, hushed restraint",
        aestheticBucket="collector",
        backplateFilename="07_architectural_minimalist.jpg",
        # Image 2400x3600 (0.67:1 tall portrait). Audit: PASS.
        # Wall above the sculptural sofa, centered, generous mat
        # of clear plaster around the placement. The portrait crop
        # rewards a portrait-leaning maskRect.
        maskRect=(0.18, 0.06, 0.82, 0.42),
        squareBoost=1.18,
        isPro=False,                        # FREE tier — strong default
        family="collector-living-room",     # Audit 2026-06: PASS
    ),
    "modern-luxury-collector": SignatureTemplate(
        id="modern-luxury-collector",
        name="Modern Luxury Collector",
        caption="Warm gray wall, sculpted sofa, premium materials",
        aestheticBucket="collector",
        backplateFilename="06_modern_luxury_collector.jpg",
        # Image 2400x3000 (0.8:1 portrait). Audit: MARGINAL —
        # auditor suspected polished render rather than pure
        # editorial photography. Source (Unsplash) attested as
        # photographic; flagged here for human re-review. Kept as
        # Pro until the flag clears so it doesn't ship as a free
        # default if the photo turns out to be a render.
        # ARTIST-SHARE TEST (2nd pass, 2026-06): FAILED — auditor
        # marks "ROOM IS HERO" and "would not share publicly".
        # Decision: hold at Pro. Awaiting user-curated replacement
        # URL or explicit promotion override after device review.
        maskRect=(0.22, 0.10, 0.78, 0.46),
        squareBoost=1.16,
        isPro=True,                         # PRO tier (pending audit)
        family="collector-living-room",     # Audit 2026-06: MARGINAL
    ),
    "warm-contemporary-apt": SignatureTemplate(
        id="warm-contemporary-apt",
        name="Warm Contemporary Apartment",
        caption="Cream textured wall, walnut tones, soft daylight",
        aestheticBucket="neutral",
        backplateFilename="09_warm_contemporary_apt.jpg",
        # Image 2400x3000 (0.8:1 portrait). Audit: MARGINAL —
        # floor lamp + AC unit + small leaning frame in scene.
        # Placement zone restricted to a narrow vertical band on
        # the clean left-wall section above the leaning piece.
        # Pro until a cleaner Contemporary Apartment candidate
        # ships as the Free default.
        # FLOOR-LAMP CLEARANCE — tightened 2026-06 after composite
        # verification showed the previous (0.08, 0.18, 0.42, 0.55)
        # rect produced a frame whose bottom-right edge touched the
        # floor lamp's stand. New rect drops the right edge to 0.34
        # (well clear of the lamp) and shortens the height so the
        # frame stays on the clean upper-wall section.
        maskRect=(0.10, 0.10, 0.34, 0.42),
        squareBoost=1.12,
        isPro=True,                         # PRO tier (pending audit)
        family="contemporary-apartment",    # Audit 2026-06: MARGINAL
    ),
    "minimal-modern-apt": SignatureTemplate(
        id="minimal-modern-apt",
        name="Minimal Modern Apartment",
        caption="Off-white plaster, twin sofas, daylight from window",
        aestheticBucket="neutral",
        backplateFilename="11_minimal_modern_apt.jpg",
        # Image 2400x1800 (1.33:1 landscape). Audit: MARGINAL —
        # auditor suspected polished render (same false-positive
        # pattern as modern-luxury-collector; source is Unsplash
        # editorial). All other gates passed cleanly:
        #   - placement zone completely empty
        #   - neutral off-white wall (mat-friendly)
        #   - head-on perspective
        #   - coherent daylight from window-right
        #   - aspirational minimal-modern character
        # Kept on Pro tier until the render-flag clears.
        # ARTIST-SHARE TEST (2nd pass, 2026-06): FAILED — auditor
        # marks "ROOM IS HERO/TIED" and "would not share". Decision:
        # hold at Pro pending user-curated replacement or explicit
        # promotion override after on-device review.
        maskRect=(0.30, 0.16, 0.70, 0.58),
        squareBoost=1.16,
        isPro=True,                         # PRO tier (pending audit)
        family="contemporary-apartment",    # Audit 2026-06: MARGINAL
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
#     identity therefore remains OPEN — last 1 of 10 Tier 1
#     slots, awaiting a user-curated URL or a re-run of the
#     sourcing pipeline.
#
# Both photos remain Unsplash-discoverable should re-sourcing be
# attempted; the files have been removed from /assets to keep
# the deployable bundle clean.


# ── Compositor (mirrors /tmp/sig_compose.py reference) ───────────
def _aspect_box(rect_px, aspect, boost=1.0):
    x0, y0, x1, y1 = rect_px
    avail_w, avail_h = (x1 - x0) * boost, (y1 - y0) * boost
    if avail_w / avail_h > aspect:
        h = avail_h; w = h * aspect
    else:
        w = avail_w; h = w / aspect
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    return (int(cx - w / 2), int(cy - h / 2), int(cx + w / 2), int(cy + h / 2))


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
    bp = Image.open(bp_path).convert("RGB").copy()
    # Cap backplate long-edge to 1800px — the output is consumed by
    # mobile preview and social share; saves ~5× on payload size with
    # no visible quality loss at typical phone/desktop viewing.
    LONG_EDGE = 1800
    if max(bp.size) > LONG_EDGE:
        scale = LONG_EDGE / max(bp.size)
        bp = bp.resize((int(bp.width * scale), int(bp.height * scale)), Image.LANCZOS)
    W, H = bp.size

    rx0 = int(template.maskRect[0] * W); ry0 = int(template.maskRect[1] * H)
    rx1 = int(template.maskRect[2] * W); ry1 = int(template.maskRect[3] * H)

    boost = template.squareBoost if is_square else 1.0
    aspect = artwork.width / artwork.height if not is_square else 1.0
    outer = _aspect_box((rx0, ry0, rx1, ry1), aspect, boost=boost)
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
        from photoreal_frame import compose_photoreal, FrameSpec, LIGHT_ANGLE_DEG, DEFAULT_LIGHT_ANGLE
        spec = FrameSpec(
            outer=outer,
            frame_thickness=frame_thickness,
            mat_width=mat_width,
            frame_color=frame_color,
            mat_color=mat_color,
            light_angle_deg=LIGHT_ANGLE_DEG.get(template.id, DEFAULT_LIGHT_ANGLE),
        )
        out_img = compose_photoreal(bp, artwork, spec)
        out = io.BytesIO()
        out_img.save(out, format="PNG", optimize=True)
        return out.getvalue()

    # ── LEGACY (flat-rectangle) PATH — kept for A/B comparison ──
    # Drop shadow
    sl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sl).rectangle(outer, fill=(0, 0, 0, 175))
    sl = sl.filter(ImageFilter.GaussianBlur(22))
    shifted = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shifted.paste(sl, (10, 14), sl)
    bp_rgba = Image.alpha_composite(bp.convert("RGBA"), shifted)
    d = ImageDraw.Draw(bp_rgba)

    # Frame moulding + highlight edges
    d.rectangle(outer, fill=(*frame_color, 255))
    d.rectangle((ox0, oy0, ox1, oy0 + 3), fill=(min(255, frame_color[0]+44), min(255, frame_color[1]+41), min(255, frame_color[2]+37), 255))
    d.rectangle((ox0, oy0, ox0 + 3, oy1), fill=(min(255, frame_color[0]+44), min(255, frame_color[1]+41), min(255, frame_color[2]+37), 255))

    # Mat
    mat_rect = (ox0 + frame_thickness, oy0 + frame_thickness, ox1 - frame_thickness, oy1 - frame_thickness)
    d.rectangle(mat_rect, fill=(*mat_color, 255))
    # Mat bevel
    d.rectangle(
        (mat_rect[0] + mat_width - 2, mat_rect[1] + mat_width - 2,
         mat_rect[2] - mat_width + 2, mat_rect[3] - mat_width + 2),
        outline=(max(0, mat_color[0]-47), max(0, mat_color[1]-50), max(0, mat_color[2]-56), 255), width=2,
    )

    # Artwork opening
    ax0 = mat_rect[0] + mat_width; ay0 = mat_rect[1] + mat_width
    ax1 = mat_rect[2] - mat_width; ay1 = mat_rect[3] - mat_width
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
    bp_rgba.paste(a.convert("RGB"), (ax0, ay0))

    # Diagonal glass highlight
    hl = Image.new("RGBA", (aw, ah), (0, 0, 0, 0))
    ImageDraw.Draw(hl).polygon(
        [(0, 0), (int(aw * 0.4), 0), (0, int(ah * 0.45))],
        fill=(255, 255, 255, 16),
    )
    bp_rgba.paste(hl, (ax0, ay0), hl)

    out = io.BytesIO()
    bp_rgba.convert("RGB").save(out, format="PNG", optimize=True)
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
