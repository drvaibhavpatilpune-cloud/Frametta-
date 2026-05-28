/**
 * framedPhotoLayout.ts — pure layout math for FramedPhoto.
 *
 * Extracted from /app/frontend/src/components/FramedPhoto.tsx during
 * the FramedPhoto.tsx modular cleanup. Pure architecture move — the
 * output values are byte-identical to the previous inline useMemo.
 *
 * The layout pipeline has THREE distinct modes (exclusive):
 *
 *   1. EXPORT FILL MODE (`exportFillMode: true`)
 *      The framed art's OUTER bounds EXACTLY equal
 *      (containerWidth, containerHeight). Frame + mat thicknesses are
 *      computed INWARD from there. Used by the export pipeline so the
 *      framed art completely fills the artwork box inside the social-
 *      grade ExportCanvas with no internal whitespace.
 *
 *   2. PHOTO-LOCKED LAYOUT (`photoLockedLayout: true`)
 *      The photo window is sized FIRST from (containerWidth, aspect),
 *      then the frame + mat are added OUTSIDE. The total composition
 *      is uniformly scaled down to fit (containerWidth,
 *      containerHeight). Switching frame style / mat width therefore
 *      CANNOT change what's visible inside the photo — the artwork is
 *      locked.
 *
 *   3. OUTER-LOCKED LAYOUT (default — tiny swatches / cards)
 *      Outer = containerWidth × (containerWidth/aspect). Frame + mat
 *      eat inward. Used by archetype cards and other compact preview
 *      surfaces.
 *
 * All three modes also feed through:
 *   • `computeSizeScale(longestInches)` — perceptual scale curve so
 *     24×36 prints visibly read as bigger than 5×7. Returns
 *     {sizeScale, frameMul, matMul} where the multipliers are
 *     intentionally restrained (15% range across the size band) so
 *     mouldings stay stable in feel while the artwork commands
 *     attention.
 *   • `computeEffectiveMat()` — restrained mat intelligence that
 *     shrinks the mat on portraits + caps it at 28% of the inside
 *     width so it can never overpower the artwork.
 */
import type { FrameOption } from "@/src/lib/api";

/** Reference outer width used to convert frame/mat unit-thicknesses
 *  into px. Calibrated against the 320-px archetype-card canvas. */
export const BASE_REF = 320;

/** Longest dimension (inches) of the LARGEST print preset we expose
 *  (24×36). The renderer fits this size's composition into the
 *  canvas, then scales every other size proportionally to this
 *  reference — so smaller prints visibly read as smaller artwork. */
export const REF_LONGEST_INCHES = 36;

/**
 * Convert a print's longest dimension (inches) into a perceptual scale factor.
 *
 * Curve: sizeScale = (longest / 36)^0.35
 *   5×7   → 0.56     8×10  → 0.62     11×14 → 0.70
 *   16×20 → 0.80     24×36 → 1.00
 *
 * Linear ratio 5×7 → 24×36 ≈ 1.8× — clearly perceptible but calm,
 * gallery-believable, never dramatic. Frame & mat multipliers track a
 * much gentler curve so mouldings stay stable in feel across sizes (a
 * single physical "Museum Heritage" moulding shouldn't visibly double
 * in thickness when you move from 8×10 to 24×36 — only the artwork
 * should command attention).
 */
export function computeSizeScale(longestInches: number) {
  const norm = Math.min(1, Math.max(0.1, longestInches) / REF_LONGEST_INCHES);
  const sizeScale = Math.pow(norm, 0.35);
  const frameMul = 0.70 + 0.30 * sizeScale; // 0.70 → 1.00 — restrained
  const matMul = 0.75 + 0.25 * sizeScale;   // 0.75 → 1.00 — restrained
  return { sizeScale, frameMul, matMul };
}

/**
 * Restrained mat intelligence: shrink the mat when the photo is
 * portrait or the frame uses a flat-edge profile so the mat never
 * overpowers the artwork. Also caps the mat at 28% of the inside
 * width so a thick mat preset can't crush a small artwork.
 */
export function computeEffectiveMat(
  baseMat: number,
  containerWidth: number,
  frameWidthPx: number,
  photoAspect: number | undefined,
): number {
  if (!baseMat) return 0;
  let mw = baseMat;
  if (photoAspect && photoAspect > 0) {
    if (photoAspect < 0.75) mw = baseMat * 0.65;       // tall portrait
    else if (photoAspect < 1.0) mw = baseMat * 0.8;    // portrait
  }
  // Cap mat so it can never consume more than a quarter of the inside area.
  const maxAllowed = Math.max(0, (containerWidth - 2 * frameWidthPx) * 0.28);
  return Math.min(mw, maxAllowed);
}

/**
 * Result shape — the dimensions consumed by the FramedPhoto renderer.
 *
 *   • outerW / outerH — outermost bounding box (frame OD).
 *   • photoW / photoH — photo window (frame ID minus mat).
 *   • fw — frame-side thickness in px (uniform on all 4 sides).
 *   • mwH / mwV — mat thickness in px (horizontal vs vertical — they
 *     can differ in legacy paths, but in current curated catalogue
 *     they're always equal).
 *   • resolvedMatColor — final mat hex (override > frame default).
 */
export type FramedLayout = {
  outerW: number;
  outerH: number;
  photoW: number;
  photoH: number;
  fw: number;
  mwH: number;
  mwV: number;
  resolvedMatColor: string;
};

export type FramedLayoutInput = {
  containerWidth: number;
  containerHeight?: number;
  aspect: number;
  frame: FrameOption;
  matWidth?: number;
  matColor?: string;
  frameWidth?: number;
  photoAspect?: number;
  photoLockedLayout?: boolean;
  exportFillMode?: boolean;
  printDimensions?: { width: number; height: number };
};

/**
 * Compute the final layout for a FramedPhoto instance. Dispatches
 * between the 3 modes (exportFill, photoLocked, outerLocked) based on
 * the flags in `input`. All math is byte-identical to the previous
 * inline useMemo — this is a pure extraction.
 */
export function computeFramedLayout(input: FramedLayoutInput): FramedLayout {
  const {
    containerWidth,
    containerHeight,
    aspect,
    frame,
    matWidth,
    matColor,
    frameWidth,
    photoAspect,
    photoLockedLayout = false,
    exportFillMode = false,
    printDimensions,
  } = input;

  const resolvedMatColor = matColor ?? frame.matColor;
  const resolvedMatWidthUnits = matWidth ?? frame.matWidth;

  // ─── EXPORT FILL LAYOUT ──────────────────────────────────────
  // Outer EXACTLY = (containerWidth, containerHeight). Frame + mat
  // thicknesses are computed INWARD. Used by the export pipeline so
  // the framed art completely fills the wrapper with NO internal
  // whitespace.
  //
  // CRITICAL (post-F3 P0-2 fix): we do NOT multiply baseScale by
  // sizeScale here. The F3 audit found that compounding sizeScale
  // into BOTH baseScale AND the frameMul/matMul curves caused a ~2×
  // swing in moulding pixel-thickness across the size range
  // (5×7 → 24×36), shrinking the photo aperture as the user picked
  // a "larger" print — counter-intuitive UX. sizeScale now
  // influences moulding ONLY through the gentle frameMul / matMul
  // curves.
  // ─────────────────────────────────────────────────────────
  if (exportFillMode) {
    const outerW = containerWidth;
    const outerH = containerHeight ?? containerWidth / aspect;

    const longest = printDimensions
      ? Math.max(printDimensions.width, printDimensions.height)
      : 20;
    const { frameMul, matMul } = computeSizeScale(longest);
    const baseScale = Math.min(outerW, outerH) / BASE_REF;
    let rawFw = Math.max(
      1.6,
      (frameWidth ?? frame.defaultWidth) * baseScale * frameMul,
    );
    let baseMat = (resolvedMatWidthUnits || 0) * baseScale * matMul;

    // SAFE-AREA CAP — frame + mat together must NEVER exceed 28% of
    // the smaller outer dimension on EACH SIDE so the photo stays
    // dominant (TIER 1 in the safe-area priority order).
    const maxPerSide = Math.min(outerW, outerH) * 0.28;
    const totalPerSide = rawFw + baseMat;
    if (totalPerSide > maxPerSide && totalPerSide > 0) {
      const cap = maxPerSide / totalPerSide;
      rawFw *= cap;
      baseMat *= cap;
    }

    const photoW = Math.max(20, outerW - 2 * (rawFw + baseMat));
    const photoH = Math.max(20, outerH - 2 * (rawFw + baseMat));

    return {
      outerW,
      outerH,
      photoW,
      photoH,
      fw: rawFw,
      mwH: baseMat,
      mwV: baseMat,
      resolvedMatColor,
    };
  }

  // ─── PHOTO-LOCKED / SIZE-DRIVEN LAYOUT ──────────────────────────────
  // The renderer sizes the LARGEST possible composition (24×36 + max
  // mouldings) to fit ~78% of the canvas, then scales every smaller
  // print DOWN from that reference using a √ curve. This guarantees
  // a perceptible, intentional size difference between e.g. 5×7 and
  // 16×20 — the user sees their print choice on the wall, not just
  // a label.
  // ─────────────────────────────────────────────────────────
  if (photoLockedLayout) {
    const longest = printDimensions
      ? Math.max(printDimensions.width, printDimensions.height)
      : 20;
    const { sizeScale, frameMul, matMul } = computeSizeScale(longest);

    const renderAspect = photoAspect && photoAspect > 0 ? photoAspect : aspect;
    const canvasW = containerWidth;
    const canvasH = containerHeight ?? canvasW * 1.4;

    // At sizeScale = 1 (24×36), the longest edge of the PHOTO window
    // occupies ~78% of the smaller canvas dimension. The remaining
    // 22% headroom absorbs the thickest possible mat + frame stack.
    const refLongestPx = Math.min(canvasW, canvasH) * 0.78;
    const photoLongestPx = refLongestPx * sizeScale;

    let photoBaseW: number;
    let photoBaseH: number;
    if (renderAspect >= 1) {
      photoBaseW = photoLongestPx;
      photoBaseH = photoLongestPx / renderAspect;
    } else {
      photoBaseH = photoLongestPx;
      photoBaseW = photoLongestPx * renderAspect;
    }

    const baseScale = photoBaseW / BASE_REF;
    // Floor frame thickness at 1.6 px so the bevel + hairline still
    // render on tiny prints (gallery-minimal on 4×6 would otherwise
    // be sub-pixel).
    const rawFw = Math.max(
      1.6,
      (frameWidth ?? frame.defaultWidth) * baseScale * frameMul,
    );
    const baseMat = (resolvedMatWidthUnits || 0) * baseScale * matMul;
    const mw = computeEffectiveMat(baseMat, photoBaseW, rawFw, photoAspect);

    const outerWNatural = photoBaseW + 2 * (rawFw + mw);
    const outerHNatural = photoBaseH + 2 * (rawFw + mw);

    // Safety net — at sizeScale ≤ 1 the composition is engineered to
    // fit so this clamp is effectively identity for in-spec sizes.
    const overflowScale = Math.min(
      1,
      canvasW / outerWNatural,
      canvasH / outerHNatural,
    );
    const photoW = photoBaseW * overflowScale;
    const photoH = photoBaseH * overflowScale;
    const fw = rawFw * overflowScale;
    const mwScaled = mw * overflowScale;
    return {
      outerW: photoW + 2 * (fw + mwScaled),
      outerH: photoH + 2 * (fw + mwScaled),
      photoW,
      photoH,
      fw,
      mwH: mwScaled,
      mwV: mwScaled,
      resolvedMatColor,
    };
  }

  // ─── OUTER-LOCKED LAYOUT (small swatches / cards) — uniform mat. ───
  const w = containerWidth;
  const h = w / aspect;
  const scale = w / BASE_REF;
  const rawFw = (frameWidth ?? frame.defaultWidth) * scale;
  const baseMat = (resolvedMatWidthUnits || 0) * scale;
  const rawMw = computeEffectiveMat(baseMat, w, rawFw, photoAspect);
  const fw = rawFw;
  const photoW = Math.max(1, w - 2 * (fw + rawMw));
  const photoH = Math.max(1, h - 2 * (fw + rawMw));
  return {
    outerW: w,
    outerH: h,
    photoW,
    photoH,
    fw,
    mwH: rawMw,
    mwV: rawMw,
    resolvedMatColor,
  };
}
