"""
extract_cm_frame.py — v2 with perspective correction.

Input  : cm_donor_raw.png  (1055×1491, lifestyle photo of frame above sofa)
Output : cm_frame_v1.png   (RGBA, axis-aligned thin black wooden frame +
                            faint natural shadow + transparent center)

Strategy:
  1. The donor frame is photographed in situ with ~1° tilt. We use a
     perspective warp to map the outer quad → a clean axis-aligned
     rectangle so the 9-slice math below works on a perfectly planar
     asset.
  2. After warping, the moulding sits at known rectangular coords.
     We synthesise a clean alpha channel:
        - Inside the moulding band → opaque
        - Inside the inner aperture → fully transparent (artwork hole)
        - Outside the moulding → mostly transparent, with a soft
          falloff on the lower-right edges to preserve the donor's
          natural cast shadow as a faint translucent halo
  3. Save as RGBA PNG with the moulding occupying ~93% of the bbox.

Pixel coords for the four outer corners + four inner corners are
hard-coded from the vision analyser's precision measurement of the
donor (verified at confidence 98).
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = "/app/backend/assets/signature_mockups/frames/cm_donor_raw.png"
OUT = "/app/backend/assets/signature_mockups/frames/cm_frame_v1.png"
PREVIEW = "/tmp/sig_matrix/_cm_frame_extracted.png"

# Outer corners (clockwise from top-left) in donor pixel space
OUTER_QUAD = [(114, 370), (889, 382), (886, 752), (111, 742)]
# Average outer width/height for the warped canvas
TARGET_W = 778
TARGET_H = 376
# Moulding width (uniform ~43 px in donor; we'll scale proportionally)
DONOR_MW = 43
SCALED_MW = int(round(DONOR_MW * TARGET_W / 775))  # ≈ 43 px in warped


def _coeffs(src_quad, dst_quad):
    """PIL perspective coefficients (8) given src→dst quad mapping."""
    A = []
    B = []
    for (sx, sy), (dx, dy) in zip(src_quad, dst_quad):
        A.append([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy])
        A.append([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy])
        B.extend([sx, sy])
    return np.linalg.solve(np.array(A), np.array(B)).tolist()


def main() -> None:
    im = Image.open(SRC).convert("RGB")
    print(f"donor: {im.size}")

    # 1. Perspective-warp outer quad → axis-aligned rect of size TARGET
    dst_quad = [(0, 0), (TARGET_W, 0), (TARGET_W, TARGET_H), (0, TARGET_H)]
    coeffs = _coeffs(OUTER_QUAD, dst_quad)
    warped = im.transform(
        (TARGET_W, TARGET_H),
        Image.PERSPECTIVE,
        coeffs,
        Image.BICUBIC,
    )
    print(f"warped: {warped.size}")

    # 2. Build alpha mask. The warped canvas is the OUTER rectangle of
    # the moulding. We want:
    #   - moulding band (between outer rect and inner aperture) → opaque
    #   - inner aperture → transparent
    #   - The 4-px border at the warped outer edge has some background
    #     bleed from the bilinear sampling; we'll feather a 2-px alpha
    #     ramp at the outer edge.
    rgba = warped.convert("RGBA")
    arr = np.asarray(rgba).copy()
    alpha = np.zeros((TARGET_H, TARGET_W), dtype=np.uint8)
    # Inside outer (moulding band)
    alpha[:, :] = 255
    # Punch inner aperture
    ax0 = SCALED_MW + 2
    ay0 = SCALED_MW + 2
    ax1 = TARGET_W - SCALED_MW - 2
    ay1 = TARGET_H - SCALED_MW - 2
    alpha[ay0:ay1, ax0:ax1] = 0
    # Soft feather at outermost 2 px to hide warp sampling artefacts
    alpha[0:2, :] = 0
    alpha[-2:, :] = 0
    alpha[:, 0:2] = 0
    alpha[:, -2:] = 0
    arr[..., 3] = alpha

    moulding_only = Image.fromarray(arr, "RGBA")

    # 3. Build a faint synthetic drop-shadow halo around the lower-right
    # of the moulding so that when the asset is pasted on a new wall
    # backplate, the frame still casts a shadow consistent with our
    # per-template light angles. This is independent of the donor's
    # original (mostly subtle) shadow which is lost in the warp.
    pad = 40
    canvas_w = TARGET_W + pad * 2
    canvas_h = TARGET_H + pad * 2
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    shadow_layer = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer)
    sd.rectangle(
        (pad, pad, pad + TARGET_W, pad + TARGET_H),
        fill=(0, 0, 0, 90),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(18))
    # Offset shadow down-right
    sx, sy = 12, 16
    offset = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    offset.paste(shadow_layer, (sx, sy), shadow_layer)
    canvas = Image.alpha_composite(canvas, offset)
    # Paste the warped moulding centred in the padded canvas
    canvas.paste(moulding_only, (pad, pad), moulding_only)
    canvas.save(OUT, "PNG", optimize=True)
    print(f"wrote {OUT}: {canvas.size}")

    # 4. Preview on checker so transparency is visible
    check = Image.new("RGB", canvas.size, (245, 240, 233))
    # Add subtle checker
    cd = ImageDraw.Draw(check)
    sq = 24
    for y in range(0, canvas.size[1], sq):
        for x in range(0, canvas.size[0], sq):
            if ((x // sq) + (y // sq)) % 2 == 0:
                cd.rectangle((x, y, x + sq, y + sq), fill=(228, 222, 210))
    check.paste(canvas, (0, 0), canvas)
    check.save(PREVIEW.replace(".png", ".jpg"), quality=92)
    print(f"preview: {PREVIEW.replace('.png', '.jpg')}")


if __name__ == "__main__":
    main()
