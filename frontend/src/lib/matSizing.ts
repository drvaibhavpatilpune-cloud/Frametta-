/**
 * matSizing — dynamic mat-board width presets.
 * ─────────────────────────────────────────────────────────────────
 * Sprint slice 2026-06-15-h. Lets artists swap mat thickness on
 * the fly to mirror standard physical mat sizes (Thin 1" border,
 * Standard 2" border, Museum 4" border).
 *
 * The same preset choice maps to TWO different unit systems
 * depending on which surface is rendering it:
 *
 *   • Curated Template Canvas → FRACTIONAL inset (proportional to
 *     each room's wall opening, so the mat scales with depth/
 *     perspective and stays consistent across templates).
 *
 *   • Custom Studio Free-Floating Overlay → ABSOLUTE pixel padding
 *     (frame composite has a fixed display size, so a literal
 *     12 / 24 / 48 px pad reads as 1" / 2" / 4" on screen).
 *
 * `None` is intentionally separate from the "No Mat" color chip
 * (which produces an edge-to-edge composite). Selecting `None`
 * here is equivalent to picking "No Mat" — the host UI typically
 * surfaces the No-Mat affordance through the mat-color selector
 * and disables the size selector when no-mat is active.
 */

export type MatSizePreset = "None" | "Thin" | "Standard" | "Museum";

/** Human-readable labels — kept consistent with the spec
 *  (parenthetical real-world inch value reinforces the artist's
 *  mental model when standing at a gallery wall). */
export const MAT_SIZE_LABELS: Record<MatSizePreset, string> = {
  None: "None",
  Thin: 'Thin · 1"',
  Standard: 'Standard · 2"',
  Museum: 'Museum · 4"',
};

/** Short labels for tight chip footprints. */
export const MAT_SIZE_SHORT: Record<MatSizePreset, string> = {
  None: "0",
  Thin: '1"',
  Standard: '2"',
  Museum: '4"',
};

/** ── Curated Template Canvas (fractional inset, per side) ───────
 *
 * The `Standard` value matches the legacy `MIN_MAT_INSET_FRAC = 0.06`
 * that the canvas was using before mat sizing was made dynamic, so
 * existing screenshots / saved compositions render unchanged.
 *
 * Values are PER-SIDE — the combined horizontal/vertical inset is
 * 2× this (e.g. Museum = 0.12 per side → 24% of the opening).
 */
export const MAT_SIZE_INSET_FRACTION: Record<MatSizePreset, number> = {
  None: 0,
  Thin: 0.03,
  Standard: 0.06,
  Museum: 0.12,
};

/** ── Custom Studio free-floating overlay (absolute display px) ──
 *
 * Calibrated so the visual border weight on the default Custom
 * Studio frame size (~ 0.55 × canvas-min-dim ≈ 180–260 px wide)
 * reads as the labelled physical inch value. Anchor: 24 px ≈ 2"
 * on the typical default frame.
 */
export const MAT_SIZE_PX: Record<MatSizePreset, number> = {
  None: 0,
  Thin: 12,
  Standard: 24,
  Museum: 48,
};

/** Default preset on first mount. Standard 2" — matches what the
 *  curated canvas was hardcoded to before this slice. */
export const DEFAULT_MAT_SIZE: MatSizePreset = "Standard";

/** Iteration order for chip UIs. Excludes "None" because the
 *  edge-to-edge case is owned by the "No Mat" color chip — keeping
 *  the size selector strictly about WIDTH means the two pickers
 *  read as orthogonal axes instead of overlapping options. */
export const MAT_SIZE_PRESETS_VISIBLE: readonly MatSizePreset[] = [
  "Thin",
  "Standard",
  "Museum",
] as const;
