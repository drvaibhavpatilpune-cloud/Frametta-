"""
frame_sticker.py — 9-slice composition of a real photographed frame
PNG onto a wall backplate, with mat + artwork pasted into the
transparent inner aperture.

The donor asset (cm_frame_v1.png) is a perspective-corrected,
axis-aligned dark-wood moulding with a faint synthetic drop shadow,
all on a transparent background. Critical metadata (set once at
extraction time) is hard-coded so callers don't have to think about
slicing geometry.
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

ASSETS_DIR = os.path.join(os.path.dirname(__file__), "assets", "signature_mockups")
FRAME_ASSET = os.path.join(ASSETS_DIR, "frames", "cm_frame_v1.png")

# Cached frame asset (loaded once)
_frame_cache: Image.Image | None = None

# Geometry of the donor asset (set at extraction):
#   Total canvas: 858 × 456
#   Moulding outer: padded by 40 on each side (set at extract time)
#   Moulding axis-aligned dims: 778 × 376
#   Moulding width: ≈ 43 px
DONOR_TOTAL_W, DONOR_TOTAL_H = 858, 456
DONOR_PAD = 40                       # canvas pad around the warped moulding
DONOR_MOULDING_W = 778
DONOR_MOULDING_H = 376
DONOR_MOULDING_THICK = 43            # px
# Pad-relative inner aperture (where the user's artwork goes inside
# the donor asset, in canvas coords):
DONOR_INNER = (
    DONOR_PAD + DONOR_MOULDING_THICK + 2,
    DONOR_PAD + DONOR_MOULDING_THICK + 2,
    DONOR_PAD + DONOR_MOULDING_W - DONOR_MOULDING_THICK - 2,
    DONOR_PAD + DONOR_MOULDING_H - DONOR_MOULDING_THICK - 2,
)


def _load_frame() -> Image.Image:
    global _frame_cache
    if _frame_cache is None:
        _frame_cache = Image.open(FRAME_ASSET).convert("RGBA")
    return _frame_cache


def render_frame_sticker(outer_w: int, outer_h: int, moulding_w: int) -> Image.Image:
    """Build a frame sticker sized to `outer_w × outer_h` (the size the
    frame should occupy on the wall), with the moulding scaled to
    `moulding_w` pixels wide. The full sticker canvas extends beyond
    the moulding to include the drop shadow halo.

    Returns an RGBA image at (outer_w + 2*pad) × (outer_h + 2*pad)
    where `pad` = scaled shadow halo padding.
    """
    src = _load_frame()
    # Source moulding rect inside src
    sx0 = DONOR_PAD
    sy0 = DONOR_PAD
    sx1 = DONOR_PAD + DONOR_MOULDING_W
    sy1 = DONOR_PAD + DONOR_MOULDING_H
    smw = DONOR_MOULDING_THICK

    # Destination scaling
    # We're scaling the WHOLE source canvas, but enforcing that the
    # moulding band width = `moulding_w` on the output. This means
    # the *corners* keep their material thickness while the *edges*
    # stretch only along their parallel direction (9-slice principle).
    #
    # Implementation:
    #   1. Build a destination canvas with shadow pad scaled
    #      proportionally to moulding_w / smw
    #   2. Cut source into 9 slices (4 corners, 4 edges, 1 centre).
    #      Corners are pasted at fixed moulding_w × moulding_w.
    #      Edges are stretched in their parallel direction.
    #      Centre is dropped (already transparent in the donor).
    scale = moulding_w / smw
    pad = int(round(DONOR_PAD * scale))
    canvas_w = outer_w + pad * 2
    canvas_h = outer_h + pad * 2

    # Output the SHADOW first by scaling the entire source shadow band
    # (everything outside the moulding rect in the donor) into a
    # proportionally larger output box, then we overlay the 9-sliced
    # moulding on top.
    out = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))

    # Shadow layer: cheap approach — take the source's outer band
    # (everything outside the moulding rect but inside the donor's
    # full pad area), resize to fit the output's outer band, paste.
    # In practice this is the donor's pad region, which we resize
    # using nearest-neighbour-ish bilinear so the shadow is smooth.
    # Top band of shadow
    top_shadow = src.crop((0, 0, src.width, sy0)).resize(
        (canvas_w, pad), Image.LANCZOS
    )
    bot_shadow = src.crop((0, sy1, src.width, src.height)).resize(
        (canvas_w, canvas_h - (pad + outer_h)), Image.LANCZOS
    )
    left_shadow = src.crop((0, sy0, sx0, sy1)).resize(
        (pad, outer_h), Image.LANCZOS
    )
    right_shadow = src.crop((sx1, sy0, src.width, sy1)).resize(
        (canvas_w - (pad + outer_w), outer_h), Image.LANCZOS
    )
    out.paste(top_shadow, (0, 0), top_shadow)
    out.paste(bot_shadow, (0, pad + outer_h), bot_shadow)
    out.paste(left_shadow, (0, pad), left_shadow)
    out.paste(right_shadow, (pad + outer_w, pad), right_shadow)

    # Moulding 9-slice (corners + edges; centre stays transparent)
    cw = moulding_w  # corner width = moulding width
    inner_w = max(1, outer_w - 2 * cw)
    inner_h = max(1, outer_h - 2 * cw)

    # Corners
    tl = src.crop((sx0, sy0, sx0 + smw, sy0 + smw)).resize((cw, cw), Image.LANCZOS)
    tr = src.crop((sx1 - smw, sy0, sx1, sy0 + smw)).resize((cw, cw), Image.LANCZOS)
    bl = src.crop((sx0, sy1 - smw, sx0 + smw, sy1)).resize((cw, cw), Image.LANCZOS)
    br = src.crop((sx1 - smw, sy1 - smw, sx1, sy1)).resize((cw, cw), Image.LANCZOS)

    # Edges (sampled from a small representative strip in the source)
    top_edge = src.crop((sx0 + smw, sy0, sx1 - smw, sy0 + smw)).resize(
        (inner_w, cw), Image.LANCZOS
    )
    bot_edge = src.crop((sx0 + smw, sy1 - smw, sx1 - smw, sy1)).resize(
        (inner_w, cw), Image.LANCZOS
    )
    left_edge = src.crop((sx0, sy0 + smw, sx0 + smw, sy1 - smw)).resize(
        (cw, inner_h), Image.LANCZOS
    )
    right_edge = src.crop((sx1 - smw, sy0 + smw, sx1, sy1 - smw)).resize(
        (cw, inner_h), Image.LANCZOS
    )

    # Paste into the output canvas at pad-offset
    px = pad; py = pad
    out.paste(tl, (px, py), tl)
    out.paste(tr, (px + outer_w - cw, py), tr)
    out.paste(bl, (px, py + outer_h - cw), bl)
    out.paste(br, (px + outer_w - cw, py + outer_h - cw), br)
    out.paste(top_edge, (px + cw, py), top_edge)
    out.paste(bot_edge, (px + cw, py + outer_h - cw), bot_edge)
    out.paste(left_edge, (px, py + cw), left_edge)
    out.paste(right_edge, (px + outer_w - cw, py + cw), right_edge)

    return out


def compose_cm_photoreal(
    backplate: Image.Image,
    artwork: Image.Image,
    outer: tuple[int, int, int, int],
    moulding_w: int,
    mat_w: int,
    mat_color: tuple[int, int, int],
) -> Image.Image:
    """Composite a Creative Market frame + mat + artwork onto the
    backplate. `outer` is the target outer-edge bbox of the moulding
    on the backplate."""
    W, H = backplate.size
    bp = backplate.convert("RGBA").copy()
    ox0, oy0, ox1, oy1 = outer
    ow, oh = ox1 - ox0, oy1 - oy0

    # Build frame sticker at target outer size
    sticker = render_frame_sticker(ow, oh, moulding_w)
    sx, sy = sticker.size

    # Compute paste position so the moulding inner edge sits at `outer`
    pad_x = (sx - ow) // 2
    pad_y = (sy - oh) // 2
    sticker_paste_x = ox0 - pad_x
    sticker_paste_y = oy0 - pad_y

    # --- 1. Build mat + artwork that will sit INSIDE the frame ---
    # The frame's transparent inner aperture is at (moulding_w, moulding_w)
    # → (ow - moulding_w, oh - moulding_w) inside the OUTER box.
    inner_w = ow - 2 * moulding_w
    inner_h = oh - 2 * moulding_w
    mat = Image.new("RGB", (inner_w, inner_h), mat_color)
    # Artwork goes inside the mat, with `mat_w` of mat showing on each side
    art_x0 = mat_w
    art_y0 = mat_w
    art_x1 = inner_w - mat_w
    art_y1 = inner_h - mat_w
    aw, ah = art_x1 - art_x0, art_y1 - art_y0
    if aw < 4 or ah < 4:
        # Degenerate — skip mat
        art = artwork.resize((inner_w, inner_h), Image.LANCZOS)
        mat.paste(art, (0, 0))
    else:
        # Centre-crop artwork to inner aspect
        target_aspect = aw / ah
        src_aspect = artwork.width / artwork.height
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
        # Mat bevel cut — 2px white core just inside the aperture
        md = ImageDraw.Draw(mat)
        bevel_core = tuple(min(255, int(mat_color[i] + (255 - mat_color[i]) * 0.78)) for i in range(3))
        md.rectangle(
            (art_x0 - 2, art_y0 - 2, art_x1 + 2, art_y1 + 2),
            outline=bevel_core, width=2,
        )
        mat.paste(a.convert("RGB"), (art_x0, art_y0))

    # --- 2. Paste mat into backplate at the inner aperture's wall coords ---
    mat_x = ox0 + moulding_w
    mat_y = oy0 + moulding_w
    bp.paste(mat, (mat_x, mat_y))

    # --- 3. Paste the photographed frame sticker on top ---
    bp = bp.convert("RGBA")
    # Compute crop bounds for the sticker if it extends beyond bp
    sxs = max(0, -sticker_paste_x)
    sys = max(0, -sticker_paste_y)
    sxe = min(sx, W - sticker_paste_x)
    sye = min(sy, H - sticker_paste_y)
    sticker_crop = sticker.crop((sxs, sys, sxe, sye))
    paste_xy = (sticker_paste_x + sxs, sticker_paste_y + sys)
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    overlay.paste(sticker_crop, paste_xy, sticker_crop)
    bp = Image.alpha_composite(bp, overlay)

    return bp.convert("RGB")
