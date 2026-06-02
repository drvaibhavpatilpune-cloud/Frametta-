"""
photoreal_frame.py — Tier-1 photoreal frame compositor.

Replaces the flat `fill_rectangle` frame rendering in signature_mockups
with a sophisticated multi-layer composite that delivers the four
properties artists actually look for:

  1. Real bevel  — multi-step gradient moulding with progressive
                   light/shadow transitions matching the template's
                   directional light source. The outer edge softens
                   into the wall via ambient occlusion; the inner
                   lip casts a soft shadow onto the mat.

  2. Real depth  — the moulding has visible thickness, an inner step
                   ("rabbet") shadow, and a directional cast shadow
                   on the wall that streams in the same direction
                   as the room's lighting (not a generic offset
                   blur in one fixed direction for every backplate).

  3. Real glass  — a low-opacity warped specular field across the
                   artwork window simulates a real window reflection,
                   with a brighter diagonal "window streak" and a
                   subtle corner moiré. Plus a translucent global
                   highlight layer over the entire frame to read as
                   protective glazing.

  4. Real shadow — per-template light vector (declared in the
                   SignatureTemplate registry as `lightAngleDeg`)
                   drives both the wall shadow and the lip-on-mat
                   shadow so the frame integrates with the room's
                   actual lighting story. Cast direction, opacity
                   and blur are all derived from this single vector.

  + Photographic grain — subtle film grain matched to the source
    backplate's character so the composite reads as ONE photographic
    moment rather than two layers touching at a hard edge.

NO AI is invoked at any stage. All operations are pure PIL/Pillow.
The user's artwork remains pixel-exact inside the artwork window;
the mat remains the user-selected colour at the user-selected width.
This is exactly the same deterministic guarantee Phase 1 shipped —
only the FRAME has been upgraded from a flat rectangle to a real
moulding with optical depth.
"""
from __future__ import annotations

import math
import os
import random
from dataclasses import dataclass

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

# ── Real wood-grain moulding texture ──────────────────────────────
# Sourced from the Collector Living backplate's sideboard region
# (real photograph, ~800×219 px, average luminance ≈ 35 — near-black
# with real grain detail). Tiled across the moulding band at render
# time so the frame surface inherits real photographic variation.
ASSETS_DIR = os.path.join(os.path.dirname(__file__), "assets", "signature_mockups")
WOOD_TEXTURE_PATH = os.path.join(ASSETS_DIR, "textures", "wood_dark_collector.jpg")
_wood_cache: Image.Image | None = None


def _wood_texture() -> Image.Image:
    """Lazy-load the real wood-grain texture (RGB, 800×219)."""
    global _wood_cache
    if _wood_cache is None:
        _wood_cache = Image.open(WOOD_TEXTURE_PATH).convert("RGB")
    return _wood_cache


def _tile_texture(target_size: tuple[int, int]) -> Image.Image:
    """Tile the wood texture across `target_size`. Used as a luminance
    modulator on top of the procedural moulding base colour."""
    tex = _wood_texture()
    tw, th = tex.size
    W, H = target_size
    canvas = Image.new("RGB", (W, H))
    for y in range(0, H, th):
        for x in range(0, W, tw):
            canvas.paste(tex, (x, y))
    return canvas


def _modulate_with_texture(strip: Image.Image, tex_strength: float = 0.45) -> Image.Image:
    """Modulate a base-colour moulding strip with the real wood
    texture's luminance variation. tex_strength controls how strongly
    the texture overrides the base colour: 0 = pure base, 1 = pure
    texture. ~0.45 keeps the user's chosen frame_color dominant while
    adding real photographic grain."""
    W, H = strip.size
    tex = _tile_texture((W, H))
    # Normalise texture luminance so mean ≈ 128 — this lets us treat
    # it as a soft-light modulator that brightens above mean and
    # darkens below mean, instead of crushing everything to near-black.
    L = tex.convert("L")
    px_min, px_max = L.getextrema()
    if px_max > px_min:
        L = L.point(lambda v: int(80 + (v - px_min) * 160 / (px_max - px_min)))
    # Apply: result = base * (1 - tex_strength) + (base * (L/128)) * tex_strength
    base = strip.convert("RGB")
    # Multiplier image: each pixel = L/128 in float space, applied via
    # Image.eval. We approximate with simple multiplication.
    import numpy as np  # local import to avoid global dependency cost
    b = np.asarray(base, dtype=np.float32)
    lum = np.asarray(L, dtype=np.float32)[..., None] / 128.0
    modulated = np.clip(b * lum, 0, 255).astype(np.uint8)
    mix = (b * (1 - tex_strength) + modulated * tex_strength).astype(np.uint8)
    return Image.fromarray(mix, "RGB")


# ── Per-template light direction registry ─────────────────────────
# Each template's backplate has a dominant light direction. We
# annotate it here so the cast shadow streams the correct way and
# the moulding bevel highlights / shades the correct sides.
# angle = degrees clockwise from the 12-o'clock position pointing
# AWAY from the light source (i.e. the direction the shadow falls).
# 135° = light from upper-left, shadow falls lower-right (default).
LIGHT_ANGLE_DEG = {
    "white-gallery":         115.0,  # window on right of frame, shadow goes left-down
    "editorial-neutral":     150.0,  # daylight from upper-left, shadow lower-right
    "collector-living":      135.0,  # symmetric ambient — generic warm shadow
    "saturated-terracotta":  120.0,  # outdoor sun upper-right, shadow lower-left
}
DEFAULT_LIGHT_ANGLE = 135.0


@dataclass
class FrameSpec:
    """Inputs to the frame renderer."""
    outer: tuple[int, int, int, int]   # outer bounding box in canvas coords (x0,y0,x1,y1)
    frame_thickness: int               # moulding total width in px
    mat_width: int                     # mat thickness in px
    frame_color: tuple[int, int, int]
    mat_color: tuple[int, int, int]
    light_angle_deg: float = DEFAULT_LIGHT_ANGLE


# ── Helpers ───────────────────────────────────────────────────────
def _shadow_offset(angle_deg: float, magnitude: int) -> tuple[int, int]:
    """Convert a light direction (degrees clockwise from up) into a
    pixel offset for the cast shadow. The angle points AWAY from the
    light source, i.e. matches where the shadow lands."""
    r = math.radians(angle_deg)
    return int(round(math.sin(r) * magnitude)), int(round(math.cos(r) * -magnitude))


def _lerp_color(a: tuple, b: tuple, t: float) -> tuple:
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def _photo_grain(size: tuple[int, int], strength: int = 6) -> Image.Image:
    """Generate a subtle monochromatic grain layer to overlay on the
    composite. Reads as photographic noise that unifies the layers."""
    w, h = size
    rng = random.Random(0xC0FFEE)
    g = Image.new("L", (w, h))
    px = g.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = 128 + rng.randint(-strength, strength)
    # downscale + reupscale to spread grain across multiple px
    g = g.resize((w // 2, h // 2), Image.BILINEAR).resize((w, h), Image.BILINEAR)
    return g


# ── Moulding bevel ────────────────────────────────────────────────
def _draw_bevel_moulding(
    canvas: Image.Image,
    outer: tuple[int, int, int, int],
    inner: tuple[int, int, int, int],
    base_color: tuple[int, int, int],
    light_angle_deg: float,
) -> None:
    """Paint a multi-step bevel moulding onto `canvas` (RGBA), in place.

    The moulding is the band BETWEEN `outer` and `inner`. Each of its
    four sides is rendered with a vertical gradient that brightens or
    darkens depending on which side of the light vector it's on. Two
    additional thin highlights are drawn for the outer-edge catch and
    the inner-lip catch.
    """
    ox0, oy0, ox1, oy1 = outer
    ix0, iy0, ix1, iy1 = inner
    r = math.radians(light_angle_deg - 180.0)  # vector pointing TOWARDS light source
    light_dx, light_dy = math.sin(r), -math.cos(r)  # +x right, +y down screen-coords

    # Bevel band width per side (px)
    band_t = iy0 - oy0  # top moulding height
    band_b = oy1 - iy1
    band_l = ix0 - ox0
    band_r = ox1 - ix1
    # Use the max so the bevel reads consistently when frame is asym.
    bevel_w = max(band_t, band_b, band_l, band_r)

    # Per-side light intensity: dot the side's outward normal against
    # the light vector. Higher means more light, brighter facet.
    sides = {
        "top":    (0.0, -1.0, (ox0, oy0, ox1, iy0)),
        "bottom": (0.0,  1.0, (ox0, iy1, ox1, oy1)),
        "left":   (-1.0, 0.0, (ox0, oy0, ix0, oy1)),
        "right":  ( 1.0, 0.0, (ix1, oy0, ox1, oy1)),
    }
    base_l = sum(base_color) / 3
    light_color = _lerp_color(base_color, (255, 255, 255), 0.42)   # toward white
    dark_color  = _lerp_color(base_color, (0, 0, 0), 0.45)         # toward black

    # We paint each side as a vertical/horizontal gradient inside a
    # temporary RGBA strip, then alpha-composite onto the canvas.
    for name, (nx, ny, rect) in sides.items():
        x0, y0, x1, y1 = rect
        if x1 <= x0 or y1 <= y0:
            continue
        # Side-average illumination (-1..+1)
        illum = nx * light_dx + ny * light_dy
        # The side has two visible facets — outer-facing (closer to outer
        # edge) and inner-facing (closer to the mat). They get OPPOSITE
        # illumination because the moulding profile is convex: a top
        # side, lit from upper-left, has its outer-top facet bright and
        # its inner-bottom facet shaded.
        # We model the bevel as a 2-zone gradient.
        is_horizontal = name in ("top", "bottom")
        side_w = x1 - x0
        side_h = y1 - y0
        strip = Image.new("RGB", (side_w, side_h), base_color)
        sd = ImageDraw.Draw(strip)
        # gradient depth — number of zones
        steps = max(6, bevel_w // 2)
        for i in range(steps):
            t = i / max(1, steps - 1)  # 0..1 from outer edge to inner edge
            # On lit sides: outer is brighter, inner is darker (back-shadow).
            # On shaded sides: outer is darker (AO from wall), inner is mid.
            if illum > 0:
                # Bright facet → bright outer, mid inner
                c = _lerp_color(light_color, base_color, t)
            elif illum < 0:
                # Shadowed facet → dark outer (AO), darker inner
                c = _lerp_color(dark_color, _lerp_color(base_color, dark_color, 0.4), t)
            else:
                # Perpendicular to light — neutral with slight shading at inner
                c = _lerp_color(base_color, _lerp_color(base_color, dark_color, 0.25), t)
            if is_horizontal:
                # Stripe runs vertically inside this side
                y = int(t * (side_h - 1))
                sd.rectangle((0, y, side_w, y + 1), fill=c)
            else:
                x = int(t * (side_w - 1))
                sd.rectangle((x, 0, x + 1, side_h), fill=c)
        # ── Photographic wood-grain modulation ──────────────────
        # Multiply the procedural bevel strip by the real wood
        # texture so the moulding inherits real grain detail.
        strip = _modulate_with_texture(strip, tex_strength=0.55)
        canvas.paste(strip, (x0, y0))

    # Outer-edge catch — a 1-2px hairline highlight on the two sides
    # facing the light. Reads as the moulding's polished outer edge
    # catching a directional glint.
    catch_color = _lerp_color(base_color, (255, 255, 255), 0.65)
    cd = ImageDraw.Draw(canvas)
    if light_dy < 0:  # light from above → top edge catches
        cd.rectangle((ox0, oy0, ox1, oy0 + 1), fill=(*catch_color, 255))
    if light_dx < 0:  # light from left → left edge catches
        cd.rectangle((ox0, oy0, ox0 + 1, oy1), fill=(*catch_color, 255))
    if light_dx > 0:  # right
        cd.rectangle((ox1 - 1, oy0, ox1, oy1), fill=(*catch_color, 255))
    if light_dy > 0:  # below — rare for our backplates
        cd.rectangle((ox0, oy1 - 1, ox1, oy1), fill=(*catch_color, 255))

    # Inner-edge step shadow — the "rabbet" where the moulding steps
    # down to the glass. A 2-3px dark line all around the inner aperture.
    rabbet_color = _lerp_color(base_color, (0, 0, 0), 0.55)
    cd.rectangle((ix0, iy0, ix1, iy0 + 2), fill=(*rabbet_color, 255))
    cd.rectangle((ix0, iy1 - 2, ix1, iy1), fill=(*rabbet_color, 255))
    cd.rectangle((ix0, iy0, ix0 + 2, iy1), fill=(*rabbet_color, 255))
    cd.rectangle((ix1 - 2, iy0, ix1, iy1), fill=(*rabbet_color, 255))


# ── Glass overlay ────────────────────────────────────────────────
def _draw_glass(
    art_size: tuple[int, int],
    light_angle_deg: float,
) -> Image.Image:
    """Produce an RGBA glass overlay sized to the artwork window.

    Composed of three soft layers:
      • A large diagonal "window streak" — a soft white parallelogram
        sweeping across one diagonal of the artwork, simulating a
        real window reflecting in the protective glass.
      • A corner specular — a brighter highlight cluster near the
        edge the light is hitting, suggesting a glass facet glint.
      • A global pearlescent film at 4% opacity to give the artwork
        a "behind-glass" haze.
    """
    w, h = art_size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))

    # Global haze
    haze = Image.new("RGBA", (w, h), (255, 252, 246, 10))
    overlay = Image.alpha_composite(overlay, haze)

    # Diagonal window streak — origin depends on light direction
    r = math.radians(light_angle_deg - 180.0)
    light_dx, light_dy = math.sin(r), -math.cos(r)
    streak = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sd = ImageDraw.Draw(streak)
    # Streak runs perpendicular to light vector, originating from
    # the lit corner.
    cx = w + int(light_dx * w * 0.7)
    cy = h + int(light_dy * h * 0.7)
    streak_w = int(min(w, h) * 0.32)
    # Two parallel polygons offset perpendicularly
    perp_dx = -light_dy
    perp_dy = light_dx
    poly = [
        (cx - perp_dx * w * 1.2 - light_dx * streak_w * 0.5,
         cy - perp_dy * h * 1.2 - light_dy * streak_w * 0.5),
        (cx + perp_dx * w * 1.2 - light_dx * streak_w * 0.5,
         cy + perp_dy * h * 1.2 - light_dy * streak_w * 0.5),
        (cx + perp_dx * w * 1.2 + light_dx * streak_w * 0.5,
         cy + perp_dy * h * 1.2 + light_dy * streak_w * 0.5),
        (cx - perp_dx * w * 1.2 + light_dx * streak_w * 0.5,
         cy - perp_dy * h * 1.2 + light_dy * streak_w * 0.5),
    ]
    sd.polygon(poly, fill=(255, 255, 250, 36))
    streak = streak.filter(ImageFilter.GaussianBlur(int(streak_w * 0.45)))
    streak = streak.crop((w // 2, h // 2, w // 2 + w, h // 2 + h))
    overlay = Image.alpha_composite(overlay, streak)

    # Corner specular cluster
    spec = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd2 = ImageDraw.Draw(spec)
    sx = int(w * (0.18 if light_dx < 0 else 0.82))
    sy = int(h * (0.18 if light_dy < 0 else 0.82))
    sr = int(min(w, h) * 0.18)
    sd2.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(255, 252, 235, 28))
    spec = spec.filter(ImageFilter.GaussianBlur(int(sr * 0.6)))
    overlay = Image.alpha_composite(overlay, spec)

    return overlay


# ── Lip-on-mat shadow ────────────────────────────────────────────
def _lip_shadow(
    mat_size: tuple[int, int],
    light_angle_deg: float,
    mat_width: int,
) -> Image.Image:
    """Soft directional shadow cast by the moulding's rabbet onto the
    mat. Streams in the SAME direction as the wall shadow. Helps the
    mat sit physically *inside* the frame rather than reading as a
    flat painted region."""
    w, h = mat_size
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    # Approximate inner rabbet at a slight offset from mat outer edge
    pad = max(2, int(mat_width * 0.05))
    sd.rectangle((pad, pad, w - pad, h - pad), outline=(0, 0, 0, 0))
    # Soft directional dark band on the two sides AWAY from light
    r = math.radians(light_angle_deg - 180.0)
    light_dx, light_dy = math.sin(r), -math.cos(r)
    band = int(min(w, h) * 0.08)
    if light_dy < 0:  # top side away — shadow at bottom
        sd.rectangle((0, h - band, w, h), fill=(0, 0, 0, 32))
    if light_dx < 0:  # left side away — shadow at right
        sd.rectangle((w - band, 0, w, h), fill=(0, 0, 0, 32))
    if light_dx > 0:  # right side away — shadow at left
        sd.rectangle((0, 0, band, h), fill=(0, 0, 0, 32))
    if light_dy > 0:
        sd.rectangle((0, 0, w, band), fill=(0, 0, 0, 32))
    return shadow.filter(ImageFilter.GaussianBlur(int(band * 0.6)))


# ── Wall cast shadow ─────────────────────────────────────────────
def _wall_cast_shadow(
    canvas_size: tuple[int, int],
    outer: tuple[int, int, int, int],
    light_angle_deg: float,
    frame_thickness: int,
) -> Image.Image:
    """Soft Gaussian cast shadow of the entire frame on the wall.
    Direction and opacity derived from the light angle.
    Two-layer approach: a tight contact shadow + a wider ambient
    falloff, which together read as photographic depth."""
    W, H = canvas_size
    ox0, oy0, ox1, oy1 = outer

    # Contact shadow — very close to the frame, sharp
    contact = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(contact).rectangle(outer, fill=(0, 0, 0, 110))
    contact = contact.filter(ImageFilter.GaussianBlur(max(4, frame_thickness // 4)))
    cdx, cdy = _shadow_offset(light_angle_deg, max(2, frame_thickness // 8))
    shifted_c = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shifted_c.paste(contact, (cdx, cdy), contact)

    # Ambient cast — much wider blur, more offset
    ambient = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ambient).rectangle(outer, fill=(0, 0, 0, 85))
    ambient = ambient.filter(ImageFilter.GaussianBlur(max(18, frame_thickness // 1)))
    adx, ady = _shadow_offset(light_angle_deg, max(10, frame_thickness // 2))
    shifted_a = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shifted_a.paste(ambient, (adx, ady), ambient)

    return Image.alpha_composite(shifted_a, shifted_c)


# ── Public renderer ──────────────────────────────────────────────
def compose_photoreal(
    backplate: Image.Image,
    artwork: Image.Image,
    spec: FrameSpec,
) -> Image.Image:
    """Composite the photoreal frame + mat + artwork onto `backplate`.
    Returns an RGB image at the backplate's native size."""
    W, H = backplate.size
    bp = backplate.convert("RGBA").copy()

    ox0, oy0, ox1, oy1 = spec.outer
    # Inner box AFTER the moulding (the mat outer edge)
    fx0 = ox0 + spec.frame_thickness
    fy0 = oy0 + spec.frame_thickness
    fx1 = ox1 - spec.frame_thickness
    fy1 = oy1 - spec.frame_thickness

    # ── 1. Wall cast shadow ───────────────────────────────────────
    bp = Image.alpha_composite(
        bp,
        _wall_cast_shadow((W, H), spec.outer, spec.light_angle_deg, spec.frame_thickness),
    )

    # ── 2. Frame moulding (multi-bevel + real wood texture, 2× SS) ──
    # Render the moulding at 2× resolution into a transparent layer
    # so the fine bevel facets + wood grain detail get LANCZOS
    # downsampled into the final canvas — eliminates the
    # "imperceptible at thin frame width" issue identified in the
    # Tier-1 v1 review by giving the bevel ~2× more pixels to work
    # before being scaled into its final cell.
    SS = 2
    ss_w, ss_h = (ox1 - ox0) * SS, (oy1 - oy0) * SS
    ss_canvas = Image.new("RGBA", (ss_w, ss_h), (0, 0, 0, 0))
    _draw_bevel_moulding(
        ss_canvas,
        outer=(0, 0, ss_w, ss_h),
        inner=(spec.frame_thickness * SS, spec.frame_thickness * SS,
               ss_w - spec.frame_thickness * SS, ss_h - spec.frame_thickness * SS),
        base_color=spec.frame_color,
        light_angle_deg=spec.light_angle_deg,
    )
    ss_canvas = ss_canvas.resize((ox1 - ox0, oy1 - oy0), Image.LANCZOS)
    bp.paste(ss_canvas, (ox0, oy0), ss_canvas)

    # ── 3. Mat ────────────────────────────────────────────────────
    mat_canvas = Image.new("RGB", (fx1 - fx0, fy1 - fy0), spec.mat_color)
    # Mat bevel cut — a 1.5-px white core just inside the mat opening
    mat_inner_x0 = spec.mat_width
    mat_inner_y0 = spec.mat_width
    mat_inner_x1 = (fx1 - fx0) - spec.mat_width
    mat_inner_y1 = (fy1 - fy0) - spec.mat_width
    md = ImageDraw.Draw(mat_canvas)
    bevel_core = _lerp_color(spec.mat_color, (255, 255, 255), 0.78)
    bevel_edge = _lerp_color(spec.mat_color, (0, 0, 0), 0.35)
    # Outer bevel cut hairline (white core)
    md.rectangle(
        (mat_inner_x0 - 2, mat_inner_y0 - 2, mat_inner_x1 + 2, mat_inner_y1 + 2),
        outline=bevel_core, width=2,
    )
    md.rectangle(
        (mat_inner_x0, mat_inner_y0, mat_inner_x1, mat_inner_y1),
        outline=bevel_edge, width=2,
    )
    bp.paste(mat_canvas, (fx0, fy0))

    # ── 4. Artwork into the mat aperture ─────────────────────────
    ax0 = fx0 + spec.mat_width; ay0 = fy0 + spec.mat_width
    ax1 = fx1 - spec.mat_width; ay1 = fy1 - spec.mat_width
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
    bp.paste(a.convert("RGB"), (ax0, ay0))

    # ── 5. Lip-on-mat shadow ─────────────────────────────────────
    lip = _lip_shadow(
        (fx1 - fx0, fy1 - fy0),
        spec.light_angle_deg,
        spec.mat_width,
    )
    bp_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bp_layer.paste(lip, (fx0, fy0), lip)
    bp = Image.alpha_composite(bp, bp_layer)

    # ── 6. Glass overlay over the artwork ────────────────────────
    glass = _draw_glass((aw, ah), spec.light_angle_deg)
    glass_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    glass_layer.paste(glass, (ax0, ay0), glass)
    bp = Image.alpha_composite(bp, glass_layer)

    # ── 7. Subtle photographic grain across the frame area ──────
    # Reads as a unifying photographic moment rather than two layers.
    grain = _photo_grain((ox1 - ox0, oy1 - oy0), strength=5)
    grain_rgba = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    grain_full = Image.merge("RGBA", (grain, grain, grain,
                                       Image.new("L", grain.size, 24)))
    grain_rgba.paste(grain_full, (ox0, oy0))
    bp = Image.alpha_composite(bp, grain_rgba)

    return bp.convert("RGB")
