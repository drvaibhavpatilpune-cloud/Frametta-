/**
 * theme.ts — Central UI palette tokens.
 *
 * Sprint 2026-07-08: consolidated mat-board colour hex values that
 * were previously duplicated (and drifting) across `MatPanel`, the
 * `/dev/annotator` tool, and the backend AI recommendation payload.
 *
 * Rule: any UI component or dev tool that renders a mat swatch MUST
 * import from this module. Do NOT reintroduce inline hex triplets.
 *
 * Sibling file: `/app/backend/constants/mat_colors.py` mirrors the
 * exact same hex values so AI recommendations match the on-screen
 * swatches pixel-for-pixel.
 */
export const MAT_COLORS = {
  BRIGHT_WHITE: "#FFFFFF",
  /** Visually distinct, premium gallery cream — must not read as white. */
  WARM_CREAM: "#F5EFDC",
  GALLERY_GRAY: "#EAE8E4",
} as const;

export type MatColorToken = keyof typeof MAT_COLORS;
