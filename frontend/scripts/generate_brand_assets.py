#!/usr/bin/env python3
"""
FrameLab brand asset generator
==============================

Generates the FrameLab launch-ready brand identity assets:

  • icon.png         (1024×1024)  — App Store + iOS home screen icon
  • adaptive-icon.png(1024×1024)  — Android adaptive-icon foreground
  • splash-icon.png  ( 512× 512)  — expo-splash-screen plugin foreground
  • favicon.png      (  64×  64)  — Web favicon

Design language (typography-based, per user decision):

  • Pure black ground (#0A0A0A) — luxury gallery aesthetic
  • Champagne-gold accents (#C4A265) — brand accent, also used in app
  • Centered "F·L" monogram in classical serif (Liberation Serif Bold,
    which is metric-equivalent to Times New Roman)
  • Hairline gold rectangle frame around the monogram — references
    the product (framing) without being literal
  • Adaptive-icon variant keeps content well inside the 66% Android
    safe zone so the system mask never clips the monogram

All assets are generated procedurally; this file is the single
source of truth for the FrameLab brand mark and can be re-run to
swap in real brand assets later. Saves into
/app/frontend/assets/images/.
"""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

# Brand tokens
INK_BG = (10, 10, 10, 255)          # near-black
GOLD = (196, 162, 101, 255)         # FrameLab accent
GOLD_DIM = (196, 162, 101, 200)     # for hairlines

# Output dir
ASSETS = Path(__file__).resolve().parent.parent / "assets" / "images"
ASSETS.mkdir(parents=True, exist_ok=True)

# Font resolution — Liberation Serif ships in this container and is
# metric-equivalent to Times New Roman; FreeSerif is the fallback.
SERIF_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
]
SERIF_REG_CANDIDATES = [
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerif.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
]


def _resolve_font(candidates):
    for p in candidates:
        if Path(p).exists():
            return p
    raise SystemExit(f"No serif font found among {candidates}")


SERIF_BOLD = _resolve_font(SERIF_CANDIDATES)
SERIF_REG = _resolve_font(SERIF_REG_CANDIDATES)


def _draw_monogram_icon(size: int, *, safe_padding_ratio: float, with_frame: bool):
    """
    Render the FrameLab monogram icon.

    `safe_padding_ratio` — how much of the canvas to leave empty around
    the central content. 0.10 for full-bleed iOS icon (the OS adds its
    own corner mask); 0.18 for Android adaptive foreground where the
    system mask is more aggressive (~66% safe zone).

    `with_frame` — whether to draw the hairline gold rectangle around
    the monogram. The iOS icon gets it; the Android adaptive foreground
    omits it because the foreground layer is the only thing that
    rotates/translates under parallax — keeping it pure monogram
    avoids visual instability.
    """
    img = Image.new("RGBA", (size, size), INK_BG)
    draw = ImageDraw.Draw(img)

    pad = int(size * safe_padding_ratio)
    inner_w = size - 2 * pad
    inner_h = size - 2 * pad

    # Hairline frame (iOS icon only). Thin gold rectangle, generous
    # corner spacing — gives the impression of a picture frame without
    # being so literal it reads as a generic photo icon.
    if with_frame:
        frame_inset = int(size * 0.16)
        line_w = max(2, size // 256)  # ~4px @ 1024
        x0 = frame_inset
        y0 = frame_inset
        x1 = size - frame_inset
        y1 = size - frame_inset
        for i in range(line_w):
            draw.rectangle([x0 + i, y0 + i, x1 - i, y1 - i], outline=GOLD_DIM)

    # Monogram — "FL" with a centered mid-dot separator. Reads as
    # "FrameLab" at glanceable sizes; the dot evokes editorial
    # typography ("Brand · Studio") consistent with the home header.
    # Auto-size the type to fit the inner box.
    text = "FL"
    target_height = int(inner_h * 0.55)
    font = ImageFont.truetype(SERIF_BOLD, target_height)

    # Apply letter-spacing manually so we get gallery-style breathing
    # room between the F and L.
    tracking_em = 0.18  # 18% of font size between glyphs
    bbox_f = font.getbbox("F")
    bbox_l = font.getbbox("L")
    f_w = bbox_f[2] - bbox_f[0]
    l_w = bbox_l[2] - bbox_l[0]
    dot_size = int(target_height * 0.10)
    dot_gap = int(target_height * tracking_em)

    total_w = f_w + dot_gap + dot_size + dot_gap + l_w
    # Vertical metrics from the bigger of the two glyphs.
    glyph_h = max(bbox_f[3] - bbox_f[1], bbox_l[3] - bbox_l[1])

    cx = size // 2
    cy = size // 2
    start_x = cx - total_w // 2
    baseline_y = cy + glyph_h // 2

    # Draw F
    draw.text(
        (start_x - bbox_f[0], baseline_y - bbox_f[3]),
        "F",
        font=font,
        fill=GOLD,
    )
    # Mid dot
    dot_cx = start_x + f_w + dot_gap + dot_size // 2
    dot_cy = cy
    draw.ellipse(
        [
            dot_cx - dot_size // 2,
            dot_cy - dot_size // 2,
            dot_cx + dot_size // 2,
            dot_cy + dot_size // 2,
        ],
        fill=GOLD,
    )
    # Draw L
    l_x = start_x + f_w + dot_gap + dot_size + dot_gap
    draw.text(
        (l_x - bbox_l[0], baseline_y - bbox_l[3]),
        "L",
        font=font,
        fill=GOLD,
    )

    return img


def _draw_splash(size: int = 512):
    """
    Splash logo — a vertical stack: monogram (top) and FRAMELAB
    wordmark (bottom, letter-spaced). expo-splash-screen scales this
    to imageWidth=200 (per the plugin config), so we keep the
    composition compact and centered.
    """
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))  # transparent
    draw = ImageDraw.Draw(img)

    # Monogram cluster (top 60% of canvas)
    monogram = _draw_monogram_icon(
        size=int(size * 0.78),
        safe_padding_ratio=0.06,
        with_frame=True,
    )
    # Strip the black ground — splash background is set by the
    # plugin's backgroundColor, so the splash-icon needs alpha.
    monogram_no_bg = Image.new("RGBA", monogram.size, (0, 0, 0, 0))
    # Re-render onto transparent canvas
    inner_size = int(size * 0.78)
    transparent = Image.new("RGBA", (inner_size, inner_size), (0, 0, 0, 0))
    draw2 = ImageDraw.Draw(transparent)
    pad = int(inner_size * 0.08)
    # Frame
    line_w = max(2, inner_size // 256)
    frame_inset = int(inner_size * 0.14)
    x0, y0 = frame_inset, frame_inset
    x1, y1 = inner_size - frame_inset, inner_size - frame_inset
    for i in range(line_w):
        draw2.rectangle([x0 + i, y0 + i, x1 - i, y1 - i], outline=GOLD_DIM)
    # Monogram
    target_height = int(inner_size * 0.46)
    font = ImageFont.truetype(SERIF_BOLD, target_height)
    bbox_f = font.getbbox("F")
    bbox_l = font.getbbox("L")
    f_w = bbox_f[2] - bbox_f[0]
    l_w = bbox_l[2] - bbox_l[0]
    dot_size = int(target_height * 0.10)
    dot_gap = int(target_height * 0.18)
    total_w = f_w + dot_gap + dot_size + dot_gap + l_w
    glyph_h = max(bbox_f[3] - bbox_f[1], bbox_l[3] - bbox_l[1])
    cx = inner_size // 2
    cy = inner_size // 2
    start_x = cx - total_w // 2
    baseline_y = cy + glyph_h // 2
    draw2.text((start_x - bbox_f[0], baseline_y - bbox_f[3]), "F", font=font, fill=GOLD)
    dot_cx = start_x + f_w + dot_gap + dot_size // 2
    draw2.ellipse(
        [dot_cx - dot_size // 2, cy - dot_size // 2,
         dot_cx + dot_size // 2, cy + dot_size // 2],
        fill=GOLD,
    )
    l_x = start_x + f_w + dot_gap + dot_size + dot_gap
    draw2.text((l_x - bbox_l[0], baseline_y - bbox_l[3]), "L", font=font, fill=GOLD)
    # Composite into splash canvas (centered)
    img.paste(transparent, ((size - inner_size) // 2, (size - inner_size) // 2), transparent)

    return img


def _draw_wordmark_splash(size: int = 1024):
    """
    A larger, alternative splash composition (currently unused but
    saved as splash-image.png for future use): full FRAMELAB wordmark
    + ·STUDIO kicker. Provides a wider artwork if expo-splash-screen
    is ever configured to use a wider image.
    """
    img = Image.new("RGBA", (size, int(size * 0.62)), INK_BG)
    draw = ImageDraw.Draw(img)

    h = int(size * 0.62)
    # Wordmark
    wm_text = "FRAMELAB"
    wm_height = int(size * 0.085)
    wm_font = ImageFont.truetype(SERIF_BOLD, wm_height)
    # Letter-spacing
    tracking_px = int(wm_height * 0.32)
    glyph_widths = [wm_font.getbbox(ch) for ch in wm_text]
    chars_w = sum((b[2] - b[0]) for b in glyph_widths)
    total_w = chars_w + tracking_px * (len(wm_text) - 1)
    glyph_h = max(b[3] - b[1] for b in glyph_widths)
    cx = size // 2
    cy = int(h * 0.46)
    x = cx - total_w // 2
    baseline = cy + glyph_h // 2
    for ch, b in zip(wm_text, glyph_widths):
        w = b[2] - b[0]
        draw.text((x - b[0], baseline - b[3]), ch, font=wm_font, fill=GOLD)
        x += w + tracking_px

    # Kicker
    kicker = "STUDIO"
    k_height = int(size * 0.025)
    k_font = ImageFont.truetype(SERIF_REG, k_height)
    k_tracking_px = int(k_height * 0.62)
    k_widths = [k_font.getbbox(ch) for ch in kicker]
    k_chars_w = sum((b[2] - b[0]) for b in k_widths)
    k_total_w = k_chars_w + k_tracking_px * (len(kicker) - 1)
    kx = cx - k_total_w // 2
    ky = cy + int(wm_height * 0.65)
    k_glyph_h = max(b[3] - b[1] for b in k_widths)
    k_baseline = ky + k_glyph_h
    for ch, b in zip(kicker, k_widths):
        w = b[2] - b[0]
        draw.text((kx - b[0], k_baseline - b[3]), ch, font=k_font, fill=GOLD_DIM)
        kx += w + k_tracking_px

    # Thin gold rule under the wordmark
    rule_y = cy + int(wm_height * 0.42)
    rule_w = int(total_w * 0.42)
    draw.rectangle(
        [cx - rule_w // 2, rule_y, cx + rule_w // 2, rule_y + max(1, size // 1024)],
        fill=GOLD_DIM,
    )

    return img


def main():
    print(f"[brand] writing assets to {ASSETS}")

    # 1) iOS app icon — 1024×1024, full-bleed, monogram + hairline frame
    icon = _draw_monogram_icon(1024, safe_padding_ratio=0.08, with_frame=True)
    icon.save(ASSETS / "icon.png", "PNG", optimize=True)
    print(f"[brand] icon.png            {icon.size}")

    # 2) Android adaptive foreground — 1024×1024, monogram only,
    #    larger safe padding so the OS mask never clips
    adaptive = _draw_monogram_icon(1024, safe_padding_ratio=0.20, with_frame=False)
    adaptive.save(ASSETS / "adaptive-icon.png", "PNG", optimize=True)
    print(f"[brand] adaptive-icon.png   {adaptive.size}")

    # 3) Splash icon — 512×512, transparent ground (expo-splash-screen
    #    provides the backgroundColor)
    splash = _draw_splash(512)
    splash.save(ASSETS / "splash-icon.png", "PNG", optimize=True)
    print(f"[brand] splash-icon.png     {splash.size}")

    # 4) Web favicon — 64×64, downscaled from the icon
    favicon = icon.resize((64, 64), Image.LANCZOS)
    favicon.save(ASSETS / "favicon.png", "PNG", optimize=True)
    print(f"[brand] favicon.png         {favicon.size}")

    # 5) Replace splash-image.png with the wordmark composition (kept
    #    for marketing / future use; not currently referenced by the
    #    splash plugin which uses splash-icon.png).
    wordmark = _draw_wordmark_splash(1024)
    wordmark.save(ASSETS / "splash-image.png", "PNG", optimize=True)
    print(f"[brand] splash-image.png    {wordmark.size}")

    print("[brand] done.")


if __name__ == "__main__":
    main()
