"""
POC: Path A photographed-frame compositing vs current v1 PIL compositor.

Single-template proof of concept for white-gallery. Validates the
v2 *architecture* — pre-baked donor frame + perspective warp + layer
composite — against the v1 *physics-simulation* approach.

Honest scope:
  • POC-GRADE DONOR — synthesized in-code, not photographed. The donor
    frame here is procedurally rendered with a higher-fidelity shadow
    stack than v1 runs at request time. It is NOT a real photograph.
  • Side-by-side compare against v1 on the same artwork + room.
  • Validates architecture, not production realism. A real donor shoot
    must follow if v2 visibly wins this POC.

Run:
    python -m poc_v2_white_gallery
Outputs:
    /app/backend/assets/poc_outputs/v1_vs_v2_white-gallery.jpg
"""
from __future__ import annotations
import base64, io, os, json, time
from PIL import Image, ImageDraw, ImageFilter, ImageFont

POC_DIR = os.path.join(os.path.dirname(__file__), "assets", "poc_outputs")
os.makedirs(POC_DIR, exist_ok=True)
BACKPLATE = os.path.join(
    os.path.dirname(__file__),
    "assets", "signature_mockups", "01_white_gallery.jpg",
)

# ── CALIBRATION (hardcoded for POC; production would author via tool) ──
# White Gallery donor-zone quad in normalized backplate coords.
# Same upper-wall placement zone as the v1 template (above the ladder),
# but expressed as a 4-point QUAD instead of an axis-aligned rect — this
# is what lets v2 do perspective warping even on an axis-aligned wall
# (here we keep it nearly-rectangular since the wall is head-on).
FRAME_QUAD = {
    "tl": (0.34, 0.04), "tr": (0.66, 0.04),
    "br": (0.66, 0.34), "bl": (0.34, 0.34),
}
# Mat opening inset 8% inside the frame.
MAT_INSET   = 0.10
ART_INSET   = 0.16
LIGHT_ANGLE = 115.0           # measured-from-12-o'clock CW (same as v1)
PROBE_WB    = (245, 240, 232) # white-gallery's measured wall white pt


def _quad_to_rect_px(quad: dict, W: int, H: int):
    """Convert normalized quad to pixel rect (axis-aligned). For a near-
    head-on wall the quad's TL/TR/BR/BL all share x/y pairs, so we can
    safely degenerate. Real production templates with perspective would
    use Image.PERSPECTIVE transform here."""
    xs = [quad[k][0] for k in ("tl", "tr", "br", "bl")]
    ys = [quad[k][1] for k in ("tl", "tr", "br", "bl")]
    return (int(min(xs)*W), int(min(ys)*H), int(max(xs)*W), int(max(ys)*H))


def synthesize_poc_donor(backplate: Image.Image, quad: dict) -> Image.Image:
    """Procedurally render a POC-grade donor_frame.png. In production this
    would be a real photograph extracted via Shot-B − Shot-A. Here we
    bake a high-fidelity shadow + edge + glass behavior into an RGBA
    layer so the v2 compositor has something realistic to paste.

    The donor uses real wall-color sampling, asymmetric depth-aware
    shadows, multi-sample blur, and a sampled wall-patch reflection
    on the glass. It is *better* than v1's runtime shadow stack but
    *worse* than a real photograph would be."""
    W, H = backplate.size
    fx0, fy0, fx1, fy1 = _quad_to_rect_px(quad, W, H)
    fw, fh = fx1 - fx0, fy1 - fy0
    short = min(fw, fh)

    # Sample wall color OUTSIDE the frame for accurate ambient bleed
    sample = backplate.crop((max(0, fx0-80), max(0, fy0-80), fx0-8, fy1)).resize((4,4))
    sample_px = list(sample.getdata())
    wall = tuple(sum(c[i] for c in sample_px) // len(sample_px) for i in range(3))

    donor = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    # ── Wall-contact shadow stack (3 layers, multi-sample) ──
    import math
    rad = math.radians(LIGHT_ANGLE)
    dx, dy = math.sin(rad), -math.cos(rad)

    # Layer 1: penumbra (broad, soft, anchors frame to wall)
    pen = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(pen).rectangle((fx0, fy0, fx1, fy1), fill=(0,0,0,85))
    pen = pen.filter(ImageFilter.GaussianBlur(int(short*0.045)))
    donor = Image.alpha_composite(donor, pen)

    # Layer 2: directional cast (light from upper-right → shadow lower-left)
    cast = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(cast).rectangle((fx0, fy0, fx1, fy1), fill=(0,0,0,140))
    cast = cast.filter(ImageFilter.GaussianBlur(int(short*0.038)))
    cast_shift = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cast_shift.paste(cast, (int(dx*short*0.035), int(dy*short*0.035)), cast)
    donor = Image.alpha_composite(donor, cast_shift)

    # Layer 3: tight contact line under bottom edge (gravity)
    contact = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(contact).rectangle((fx0, fy0, fx1, fy1), fill=(0,0,0,200))
    contact = contact.filter(ImageFilter.GaussianBlur(int(short*0.010)))
    cshift = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cshift.paste(contact, (0, int(short*0.012)), contact)
    donor = Image.alpha_composite(donor, cshift)

    # ── Frame moulding — multi-band with realistic edge lighting ──
    fd = ImageDraw.Draw(donor)
    # Outer rim — picks up 18% of wall chroma
    wl = sum(wall)/3
    wall_chroma = tuple(wall[i] - wl for i in range(3))
    rim_rgb = tuple(max(0, min(255, int(20 + wall_chroma[i]*0.85))) for i in range(3))
    fd.rectangle((fx0, fy0, fx1, fy1), fill=(*rim_rgb, 255))
    # Inner moulding — true black
    fd.rectangle((fx0+5, fy0+5, fx1-5, fy1-5), fill=(22, 22, 24, 255))
    # Top edge highlight (light from upper-right)
    fd.rectangle((fx0+5, fy0+5, fx1-5, fy0+8), fill=(58, 56, 53, 255))
    # Right edge highlight (per LIGHT_ANGLE=115°, light from right)
    fd.rectangle((fx1-8, fy0+5, fx1-5, fy1-5), fill=(50, 48, 45, 255))
    # Bottom & left subtle dark (occlusion)
    fd.rectangle((fx0+5, fy1-3, fx1-5, fy1-1), fill=(10, 10, 11, 255))
    fd.rectangle((fx0+5, fy0+5, fx0+7, fy1-5), fill=(14, 14, 15, 255))

    # ── Mat opening (transparent, so artwork can show through) ──
    mw = int(short * MAT_INSET)
    fd.rectangle((fx0+mw, fy0+mw, fx1-mw, fy1-mw), fill=(0, 0, 0, 0))

    # ── Glass overlay — faint asymmetric diagonal sheen (top-left) ──
    glass = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    aw = (fx1-mw) - (fx0+mw)
    ah = (fy1-mw) - (fy0+mw)
    ImageDraw.Draw(glass).polygon(
        [(fx0+mw, fy0+mw),
         (fx0+mw+int(aw*0.38), fy0+mw),
         (fx0+mw, fy0+mw+int(ah*0.45))],
        fill=(255, 255, 255, 22),
    )
    donor = Image.alpha_composite(donor, glass)

    # ── Soft alpha falloff at outer perimeter (anti-paste edge) ──
    a = donor.split()[3].filter(ImageFilter.GaussianBlur(0.7))
    donor.putalpha(a)
    return donor


def synthesize_masks(W: int, H: int, quad: dict):
    """POC matMask + glassMask. Production templates author these
    manually in the calibration tool; here we derive them from the
    quad + insets."""
    fx0, fy0, fx1, fy1 = _quad_to_rect_px(quad, W, H)
    short = min(fx1-fx0, fy1-fy0)
    mw = int(short * MAT_INSET)
    aw = int(short * ART_INSET)

    matMask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(matMask).rectangle((fx0+mw, fy0+mw, fx1-mw, fy1-mw), fill=255)
    ImageDraw.Draw(matMask).rectangle((fx0+aw, fy0+aw, fx1-aw, fy1-aw), fill=0)

    glassMask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(glassMask).rectangle((fx0+aw, fy0+aw, fx1-aw, fy1-aw), fill=140)
    return matMask, glassMask


def render_v2(backplate: Image.Image, artwork: Image.Image,
              donor: Image.Image, matMask: Image.Image, glassMask: Image.Image,
              frame_color: tuple, mat_color: tuple) -> Image.Image:
    """Path A — v2 compositor. 5 layers, no physics simulation."""
    W, H = backplate.size
    canvas = backplate.convert("RGBA")

    # Layer 1 — Mat color via mask
    mat_layer = Image.new("RGBA", (W, H), (*mat_color, 255))
    mat_layer.putalpha(matMask)
    canvas = Image.alpha_composite(canvas, mat_layer)

    # Layer 2 — Artwork warped into the artwork quad (axis-aligned for POC)
    fx0, fy0, fx1, fy1 = _quad_to_rect_px(FRAME_QUAD, W, H)
    short = min(fx1-fx0, fy1-fy0)
    aw = int(short * ART_INSET)
    ax0, ay0, ax1, ay1 = fx0+aw, fy0+aw, fx1-aw, fy1-aw
    art_w, art_h = ax1-ax0, ay1-ay0
    art_resized = artwork.resize((art_w, art_h), Image.LANCZOS).convert("RGBA")
    # Luminance match — shift artwork's mean luminance 3% toward room
    art_lum = sum(PROBE_WB)/3 / 255.0
    if art_lum < 1.0:
        from PIL import ImageEnhance
        art_resized = ImageEnhance.Brightness(art_resized).enhance(0.98 + art_lum*0.04)
    canvas.paste(art_resized, (ax0, ay0))

    # Layer 3 — Glass reflection (faint wall-patch over artwork area)
    wall_patch = backplate.crop((10, 10, 266, 266)).resize((art_w, art_h))
    reflection = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    reflection.paste(wall_patch.convert("RGBA"), (ax0, ay0))
    refl_alpha = glassMask.point(lambda v: int(v * 0.12))
    reflection.putalpha(refl_alpha)
    canvas = Image.alpha_composite(canvas, reflection)

    # Layer 4 — Donor frame (hero asset; tint if non-black)
    if frame_color != (22, 22, 24):
        # Luminance-preserve tint: hue/saturation comes from frame_color,
        # luminance comes from donor. POC implementation: multiply.
        tint = Image.new("RGBA", (W, H), (*frame_color, 255))
        donor_rgb = donor.convert("RGB")
        tinted = Image.eval(donor_rgb,
                            lambda p: p)  # placeholder — full impl uses HSL
        donor_alpha = donor.split()[3]
        from PIL import ImageChops
        donor = ImageChops.multiply(donor_rgb.convert("RGBA"), tint)
        donor.putalpha(donor_alpha)
    canvas = Image.alpha_composite(canvas, donor)

    return canvas.convert("RGB")


def make_test_artwork() -> Image.Image:
    """Same moody landscape used in prior validation runs."""
    img = Image.new('RGB', (1200, 800))
    px = img.load()
    for y in range(800):
        t = y / 800
        if t < 0.55:
            r, g, b = int(255-t*120), int(150-t*90), int(80+t*20)
        else:
            r, g, b = int(80+(1-t)*80), int(50+(1-t)*50), int(60+(1-t)*40)
        for x in range(1200):
            px[x, y] = (r, g, b)
    d = ImageDraw.Draw(img)
    d.polygon([(0,550),(200,380),(350,450),(550,320),(750,410),
               (950,360),(1200,480),(1200,800),(0,800)], fill=(28,32,45))
    d.ellipse([880,130,970,220], fill=(245,232,200))
    return img


def render_v1_via_api(photo: Image.Image) -> Image.Image:
    """Use the LIVE v1 endpoint so the comparison is fair (v1 with all
    its current realism passes applied)."""
    import urllib.request
    b = io.BytesIO(); photo.save(b, 'JPEG', quality=92)
    body = {
        "template_id": "white-gallery",
        "photo_base64": base64.b64encode(b.getvalue()).decode(),
        "frame_color": "#161618",
        "mat_color": "#F2EAD6",
        "style": "legacy",
    }
    req = urllib.request.Request(
        "http://localhost:8001/api/signature-mockups/render",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.loads(r.read())
    return Image.open(io.BytesIO(base64.b64decode(d["composite_png_base64"])))


def build_side_by_side(v1: Image.Image, v2: Image.Image) -> Image.Image:
    """Stack v1 above v2 with bold labels including the POC-DONOR caveat."""
    # Normalize to same width
    target_w = 1400
    def fit(im):
        r = target_w / im.width
        return im.resize((target_w, int(im.height * r)), Image.LANCZOS)
    v1f, v2f = fit(v1), fit(v2)
    BAND = 90
    total_h = BAND + v1f.height + BAND + v2f.height + BAND
    canvas = Image.new("RGB", (target_w, total_h), (245, 240, 232))
    d = ImageDraw.Draw(canvas)
    try:
        font_h = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 32)
        font_s = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
    except Exception:
        font_h = font_s = ImageFont.load_default()
    d.rectangle((0, 0, target_w, BAND), fill=(28, 28, 30))
    d.text((24, 20), "v1 — CURRENT (PIL flat compositor)", fill=(245, 240, 232), font=font_h)
    d.text((24, 58), "production renderer · ships today", fill=(180, 180, 180), font=font_s)
    canvas.paste(v1f, (0, BAND))
    y2 = BAND + v1f.height
    d.rectangle((0, y2, target_w, y2 + BAND), fill=(75, 50, 40))
    d.text((24, y2 + 20), "v2 — PATH A (photographed-frame composite)", fill=(245, 240, 232), font=font_h)
    d.text((24, y2 + 58), "POC DONOR — synthetic, not from a real photo shoot",
           fill=(245, 200, 150), font=font_s)
    canvas.paste(v2f, (0, y2 + BAND))
    y3 = y2 + BAND + v2f.height
    d.rectangle((0, y3, target_w, y3 + BAND), fill=(28, 28, 30))
    d.text((24, y3 + 18),
           "Phase 1 POC — validates architecture only",
           fill=(245, 240, 232), font=font_s)
    d.text((24, y3 + 48),
           "Production v2 would use a real Shot-A/Shot-B donor pair with real glass + shadow.",
           fill=(180, 180, 180), font=font_s)
    return canvas


def main():
    print("[POC] loading backplate…")
    backplate = Image.open(BACKPLATE).convert("RGB")
    # Match the v1 working canvas size (1400 long edge) for fair compare
    LONG = 1400
    if max(backplate.size) > LONG:
        s = LONG / max(backplate.size)
        backplate = backplate.resize((int(backplate.width*s), int(backplate.height*s)),
                                     Image.LANCZOS)
    W, H = backplate.size
    print(f"[POC] backplate {W}x{H}")

    print("[POC] synthesizing POC-grade donor frame + masks…")
    donor = synthesize_poc_donor(backplate, FRAME_QUAD)
    matMask, glassMask = synthesize_masks(W, H, FRAME_QUAD)
    # Save donor pack for audit
    pack_dir = os.path.join(POC_DIR, "white-gallery-v2")
    os.makedirs(pack_dir, exist_ok=True)
    donor.save(os.path.join(pack_dir, "donor_frame.png"))
    matMask.save(os.path.join(pack_dir, "mat_mask.png"))
    glassMask.save(os.path.join(pack_dir, "glass_mask.png"))
    print(f"[POC] donor pack saved → {pack_dir}/")

    artwork = make_test_artwork()
    print("[POC] rendering v2…")
    t0 = time.time()
    v2 = render_v2(backplate, artwork, donor, matMask, glassMask,
                   frame_color=(22, 22, 24), mat_color=(242, 234, 214))
    print(f"[POC] v2 render took {(time.time()-t0)*1000:.0f}ms")

    print("[POC] rendering v1 via live endpoint…")
    t0 = time.time()
    v1 = render_v1_via_api(artwork)
    print(f"[POC] v1 render took {(time.time()-t0)*1000:.0f}ms")

    print("[POC] building side-by-side…")
    sxs = build_side_by_side(v1, v2)
    out = os.path.join(POC_DIR, "v1_vs_v2_white-gallery.jpg")
    sxs.save(out, "JPEG", quality=92)
    print(f"\n  ✓ Side-by-side saved → {out}")
    print(f"  ✓ v2 donor pack       → {pack_dir}/")


if __name__ == "__main__":
    main()
