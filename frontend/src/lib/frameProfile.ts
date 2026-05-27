/**
 * frameProfile — single source of truth for the physical-profile depth cues
 * used to render a frame as a dimensional object across every surface of the
 * app (catalogue thumbnails, editor preview, export output).
 *
 * The realism comes from FIVE restrained directional cues per material:
 *
 *   • topHighlight     — a directional light from above lands on the top
 *                        face of the moulding.
 *   • leftHighlight    — same key light grazes the left face (subtler).
 *   • sideWallShadow   — right & bottom faces fall into shadow, giving
 *                        the moulding visible thickness.
 *   • innerLipShadow   — the RECESS where the moulding steps down to the
 *                        mat. This is THE cue that makes a frame read as
 *                        a real physical object rather than a colored
 *                        border. Strongest on collector-grade mouldings.
 *   • mitreOpacity     — the 45° seam where two moulding sticks meet at
 *                        the corner. Almost subliminal — easy to miss
 *                        consciously, but hard to fake without it.
 *
 * Lighting direction is FIXED across all frames (key light from top-left,
 * gentle, restrained). This is what creates catalogue coherence — every
 * frame is photographed under the same gallery light.
 *
 * Alphas are tuned to stay subtle. Above ~0.35 it tips from "premium
 * physical object" into "game-engine bevel". Below ~0.06 it disappears.
 */

export type FrameMaterial =
  | "matte-aluminum"
  | "natural-oak"
  | "white-ash"
  | "dark-walnut"
  | "antique-bronze"
  | null
  | undefined;

export type ProfileDepth = "slim" | "medium" | "gallery" | undefined;

export type ProfileCue = {
  /** Top-face directional light alpha (0..1). */
  topHighlight: number;
  /** Left-face directional light alpha (0..1). */
  leftHighlight: number;
  /** Right + bottom face shadow alpha (0..1) — depth cue. */
  sideWallShadow: number;
  /** Inner-edge recess shadow alpha (0..1) — moulding steps down to mat. */
  innerLipShadow: number;
  /** 45° mitre seam shadow alpha (0..1) — corner craftsmanship cue. */
  mitreOpacity: number;
};

/**
 * Per-material calibrated cue alphas. Each material has been hand-tuned
 * against the catalogue under Soft Gallery Light so the SILHOUETTE of
 * the moulding is identifiable in <100ms at thumbnail scale.
 */
export function getProfileCue(material: FrameMaterial): ProfileCue {
  switch (material) {
    case "matte-aluminum":
      // Machined precision — restrained edge highlight, no specular,
      // no inner lip (single-piece extrusion meets the mat flush).
      // Lowered from 0.18 / 0.10 → 0.13 / 0.07 so the metal reads as
      // matte-anodised, not glossy. Side-wall stays modest at 0.10.
      return {
        topHighlight: 0.13,
        leftHighlight: 0.07,
        sideWallShadow: 0.10,
        innerLipShadow: 0,
        mitreOpacity: 0,
      };
    case "natural-oak":
      // Soft Nordic warmth — slightly softened from 0.11 / 0.07 / 0.16
      // → 0.09 / 0.06 / 0.14 to feel more diffuse, less directional.
      // Inner lip kept readable but eased from 0.18 → 0.16.
      return {
        topHighlight: 0.09,
        leftHighlight: 0.06,
        sideWallShadow: 0.14,
        innerLipShadow: 0.16,
        mitreOpacity: 0.08,
      };
    case "white-ash":
      // Airier, architectural floater — pulled top/left highlights
      // back (0.09 → 0.07, 0.05 → 0.04) and softened the side-wall
      // (0.10 → 0.08) so the pale wood reads as matte-absorbent, not
      // chalky. No inner lip — the float gap handles the recess role.
      return {
        topHighlight: 0.07,
        leftHighlight: 0.04,
        sideWallShadow: 0.08,
        innerLipShadow: 0,
        mitreOpacity: 0.05,
      };
    case "dark-walnut":
      // Collector-grade absorption — the biggest change in this pass.
      // Side-wall 0.30 → 0.22 and inner-lip 0.32 → 0.24 so the dark
      // wood absorbs light softly rather than crashing into hard
      // shadow pockets. Reads as quiet luxury, not heavy cinematic.
      return {
        topHighlight: 0.07,
        leftHighlight: 0.04,
        sideWallShadow: 0.22,
        innerLipShadow: 0.24,
        mitreOpacity: 0.12,
      };
    case "antique-bronze":
      // Museum heritage — restrained highlights (0.15 → 0.11, 0.09 →
      // 0.07) so the metal feels aged and matte, not casino-gold or
      // chrome. Inner-lip eased from 0.22 → 0.18, mitre 0.15 → 0.10.
      return {
        topHighlight: 0.11,
        leftHighlight: 0.07,
        sideWallShadow: 0.16,
        innerLipShadow: 0.18,
        mitreOpacity: 0.10,
      };
    default:
      // Generic conservative fallback (used for any frame without an
      // assigned material — keeps the silhouette readable).
      return {
        topHighlight: 0.10,
        leftHighlight: 0.06,
        sideWallShadow: 0.16,
        innerLipShadow: 0.16,
        mitreOpacity: 0.08,
      };
  }
}

/**
 * Depth-multiplier helpers. The moulding's "thickness" cue (how far the
 * side-wall shadow extends, how tall the inner-lip recess is) tracks the
 * physical-depth class of the frame, not just its visible thickness.
 *
 * slim     — minimal depth (aluminum, ash)
 * medium   — standard moulding depth (oak, walnut)
 * gallery  — pronounced collector depth (bronze)
 */
export function getSideWallDepthFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.40;
  if (depth === "gallery") return 0.55;
  return 0.48; // medium (default)
}

export function getInnerLipDepthFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.14;
  if (depth === "gallery") return 0.22;
  return 0.18; // medium (default)
}
