/**
 * 4-point homography (perspective warp) utilities.
 *
 * Computes the 3×3 projective transform that maps four source
 * points to four destination points. We use this to warp the user's
 * rectangular artwork into the (possibly non-axis-aligned) frame
 * opening polygon defined on each template.
 *
 * Derivation: standard square-to-quadrilateral homography.
 * See: Heckbert, "Fundamentals of Texture Mapping and Image Warping"
 * (1989), §3.2 — the canonical reference for 2-D projective maps.
 *
 * The algorithm:
 *   1. Build H_unit: maps the unit square (0,0)-(1,0)-(1,1)-(0,1) to
 *      the destination quad (TL, TR, BR, BL).
 *   2. Build H_src: maps the source rectangle (0,0)-(w,0)-(w,h)-(0,h)
 *      onto the unit square via a simple scale.
 *   3. Compose: H = H_unit × H_src⁻¹ (we pre-divide by w,h instead).
 */

export type Point = readonly [number, number];
export type Matrix3x3 = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

/**
 * Build the 3×3 projective matrix that maps the unit square
 * (0,0)-(1,0)-(1,1)-(0,1) onto the four destination points
 * (TL, TR, BR, BL) supplied in clockwise order.
 */
function unitSquareToQuad(
  tl: Point,
  tr: Point,
  br: Point,
  bl: Point,
): Matrix3x3 {
  const [x0, y0] = tl;
  const [x1, y1] = tr;
  const [x2, y2] = br;
  const [x3, y3] = bl;

  const dx1 = x1 - x2;
  const dy1 = y1 - y2;
  const dx2 = x3 - x2;
  const dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;

  let g = 0;
  let h = 0;

  const EPS = 1e-9;
  // If the destination is a parallelogram, sx/sy are ~0 → use the
  // affine fallback so we don't divide by zero.
  if (Math.abs(sx) > EPS || Math.abs(sy) > EPS) {
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < EPS) {
      // Degenerate quad (3+ collinear points). Identity-like fallback.
      g = 0;
      h = 0;
    } else {
      g = (sx * dy2 - dx2 * sy) / det;
      h = (dx1 * sy - sx * dy1) / det;
    }
  }

  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;

  return [a, b, c, d, e, f, g, h, 1] as const;
}

/**
 * Compose a homography H such that points (u,v) inside the source
 * rectangle [0,srcW] × [0,srcH] are mapped onto the destination quad
 * (TL, TR, BR, BL) supplied in clockwise order.
 *
 * Returned in **row-major** order:
 *   [a, b, c, d, e, f, g, h, 1]
 * which represents the matrix
 *   | a b c |
 *   | d e f |
 *   | g h 1 |
 *
 * For Skia, convert to its column-major Matrix via {@link toSkiaMatrix}.
 */
export function quadToQuad(
  srcW: number,
  srcH: number,
  dest: { tl: Point; tr: Point; br: Point; bl: Point },
): Matrix3x3 {
  const [a, b, c, d, e, f, g, h] = unitSquareToQuad(
    dest.tl,
    dest.tr,
    dest.br,
    dest.bl,
  );
  // Pre-multiply by the scale 1/srcW, 1/srcH on the input.
  // That is, replace u→u/srcW, v→v/srcH inside the unit-square map.
  const sw = srcW || 1;
  const sh = srcH || 1;
  return [
    a / sw, b / sh, c,
    d / sw, e / sh, f,
    g / sw, h / sh, 1,
  ] as const;
}

/**
 * Convert our row-major 3×3 matrix to the flat array Skia expects.
 *
 * CanvasKit's `Matrix` API (which `Skia.Matrix(arr)` wraps) is
 * row-major — the same convention as SkMatrix in native Skia and the
 * mathematical [a b c; d e f; g h i] notation used throughout this
 * module. So this function is the identity: it exists as a single
 * documented boundary point so the call sites stay readable.
 *
 * Returned shape:
 *   [m00, m01, m02, m10, m11, m12, m20, m21, m22]
 */
export function toSkiaMatrix(m: Matrix3x3): number[] {
  return [m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]];
}

/** Apply the matrix (row-major) to a 2-D point. Used in unit tests. */
export function applyMatrix(m: Matrix3x3, p: Point): Point {
  const [a, b, c, d, e, f, g, h, i] = m;
  const [x, y] = p;
  const w = g * x + h * y + i;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w] as const;
}

/**
 * Expand a quadrilateral OUTWARD by `pixels` pt along each
 * corner's centroid-outward normal. Used by the Custom Studio
 * frame-moulding layer to derive the outer edge of the synthetic
 * frame surround from the user's tapped artwork opening.
 *
 * NOTE: this is the centroid-radial offset, not a true polygon
 * offset (Minkowski sum) — it's cheap, stable for the near-convex
 * quads our 4-point picker produces, and visually indistinguishable
 * from the geometrically-correct expansion for moulding widths
 * <= ~12 % of the opening size. If a user taps a wildly non-convex
 * shape we still get a plausible enclosing quad (no crashes).
 */
export function expandQuad(
  q: { tl: Point; tr: Point; br: Point; bl: Point },
  pixels: number,
): { tl: Point; tr: Point; br: Point; bl: Point } {
  const pts = [q.tl, q.tr, q.br, q.bl];
  const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
  const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
  const push = (p: Point): Point => {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    return [p[0] + (dx / len) * pixels, p[1] + (dy / len) * pixels] as const;
  };
  return {
    tl: push(q.tl),
    tr: push(q.tr),
    br: push(q.br),
    bl: push(q.bl),
  };
}
