/**
 * diptychLayout.ts — pure layout math for the Diptych Presentation
 * Format (Phase I-1 Diptych Foundation).
 *
 * Given the artwork box (already sized by getExportComposition for the
 * single-piece path), compute the per-piece bounding boxes for a
 * mirrored two-piece exhibition pairing.
 *
 * DESIGN PHILOSOPHY — EXHIBITION PAIRING, NOT COLLAGE
 *   • Orientation choice tracks the artwork's natural orientation:
 *     - Portrait / square art → SIDE-BY-SIDE pair (row).  Two tall
 *       pieces in a museum-wall diptych. Most common gallery format.
 *     - Landscape art        → STACKED pair (column). Two wide pieces
 *       stacked vertically read as an exhibition lineup, not a
 *       horizontally-cramped row.
 *   • Generous inter-piece gap — 4% of the artwork-box's smaller
 *     dimension, clamped [16, 60] px. Reads as calm breathing room,
 *     never as a tight gutter. Architectural, not Pinterest-grid.
 *   • Each piece's outer is bounded by BOTH (boxW − gap) / 2 AND boxH.
 *     The smaller of the two wins so the pair never overflows.
 *   • The pair is centered inside the artwork box — surrounding
 *     atmosphere (canvas tone, vignette) absorbs any leftover
 *     padding equally on all four sides.
 *
 * ARTWORK-AS-HERO PRESERVED
 *   Each piece is rendered via FramedPhoto's exportFillMode = true.
 *   The 28%-per-side frame+mat cap still applies to each piece's outer
 *   box, so a diptych pair NEVER produces visually frame-dominant
 *   pieces. The artwork remains the visual hero in every piece.
 */
export type PresentationFormat = "single" | "diptych";

export const DEFAULT_PRESENTATION_FORMAT: PresentationFormat = "single";

/** A single piece within a diptych composition. */
export type DiptychPiece = {
  /** Top-left x within the artwork box (px). */
  x: number;
  /** Top-left y within the artwork box (px). */
  y: number;
  /** Outer width of this piece's framed composition (px). */
  w: number;
  /** Outer height of this piece's framed composition (px). */
  h: number;
};

export type DiptychLayout = {
  /** Two pieces, ordered left-to-right (row) or top-to-bottom (column). */
  pieces: [DiptychPiece, DiptychPiece];
  /** Layout orientation chosen by the algorithm. "row" = side-by-side,
   *  "column" = stacked. */
  orientation: "row" | "column";
  /** Inter-piece gap in px (informational — already baked into pieces). */
  gap: number;
};

/**
 * Compute the diptych layout for an artwork box.
 *
 * @param boxW       artwork-box width (px) — from getExportComposition.
 * @param boxH       artwork-box height (px) — from getExportComposition.
 * @param photoAspect width / height of the source artwork. > 1.0 = landscape.
 */
export function computeDiptychLayout(
  boxW: number,
  boxH: number,
  photoAspect: number,
): DiptychLayout {
  // Inter-piece gap — 4% of the smaller dimension, clamped so very
  // small canvases still get a readable gap and very large canvases
  // don't open up a chasm between pieces.
  const gap = Math.min(60, Math.max(16, Math.min(boxW, boxH) * 0.04));

  // Orientation: landscape art → stack vertically (calmer reading),
  // portrait/square art → side-by-side (gallery diptych convention).
  const orientation: "row" | "column" = photoAspect > 1.05 ? "column" : "row";

  if (orientation === "row") {
    // Two pieces SIDE-BY-SIDE. Per-piece bound by (boxW − gap) / 2.
    let pieceW = (boxW - gap) / 2;
    // Drive height from aspect; for portrait art height > width.
    let pieceH = pieceW / photoAspect;
    // If that exceeds the box's vertical budget, become height-bound.
    if (pieceH > boxH) {
      pieceH = boxH;
      pieceW = boxH * photoAspect;
    }
    // Center the pair inside boxW × boxH.
    const totalRowW = pieceW * 2 + gap;
    const xStart = (boxW - totalRowW) / 2;
    const yCenter = (boxH - pieceH) / 2;
    return {
      orientation,
      gap,
      pieces: [
        { x: xStart, y: yCenter, w: pieceW, h: pieceH },
        { x: xStart + pieceW + gap, y: yCenter, w: pieceW, h: pieceH },
      ],
    };
  }

  // STACKED column — landscape art. Per-piece bound by (boxH − gap)/2.
  let pieceH = (boxH - gap) / 2;
  let pieceW = pieceH * photoAspect;
  if (pieceW > boxW) {
    pieceW = boxW;
    pieceH = boxW / photoAspect;
  }
  const totalColH = pieceH * 2 + gap;
  const yStart = (boxH - totalColH) / 2;
  const xCenter = (boxW - pieceW) / 2;
  return {
    orientation,
    gap,
    pieces: [
      { x: xCenter, y: yStart, w: pieceW, h: pieceH },
      { x: xCenter, y: yStart + pieceH + gap, w: pieceW, h: pieceH },
    ],
  };
}
